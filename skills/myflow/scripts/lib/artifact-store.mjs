import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmdirSync, writeFileSync } from "node:fs";
import { cp, mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  myflowHome,
  readArtifactConfig,
  repositoryStoreDirectory,
  writeArtifactConfig,
} from "./myflow-home.mjs";
import { resolveRepositoryContext } from "./repository-context.mjs";

/**
 * The artifact store keeps workstream artifacts either in the developer's
 * MyFlow home (`home`) or in the current checkout (`checkout`, self-ignored).
 * MyFlow never runs Git against the store and never reaches a remote: sharing
 * the MyFlow home across devices is the developer's own tool's job.
 */

export const STORE_GITIGNORE = `# MyFlow artifact store: ignore everything, then allow only paths shared across devices.
*
!*/
!/.gitignore
!/README.md
!/repositories/*/*/*/repository-map.md
!/repositories/*/*/*/onboarding/**
!/repositories/*/*/*/workstreams/**
!/repositories/*/*/*/legacy-artifacts/**
!/repositories/*/*/*/story/**
!/repositories/index.html
!/repositories/local/*/repository-map.md
!/repositories/local/*/onboarding/**
!/repositories/local/*/workstreams/**
!/repositories/local/*/legacy-artifacts/**
!/repositories/local/*/story/**
/config/
/repositories/**/observations/
*.lock
*.tmp
`;

const CHECKOUT_GITIGNORE = "*\n";
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const modulePath = fileURLToPath(import.meta.url);

function storeError(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

// ---------------------------------------------------------------------------
// Workstream root resolution

function isInsideRepository(context, invokedPath) {
  const roots = new Set([context.root]);
  if (basename(context.commonGitDirectory) === ".git") roots.add(dirname(context.commonGitDirectory));
  // Judge the invoked path lexically, before resolving symlinks: a global
  // install symlinked into the repository counts as inside, and a repository
  // copy symlinked into a global skills folder counts as outside.
  let current = resolve(invokedPath ?? modulePath);
  while (true) {
    try {
      if (roots.has(realpathSync(current))) return true;
    } catch {
      // Missing ancestors cannot match a root.
    }
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

function isWritableDirectory(path) {
  let current = path;
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
  try {
    const probe = mkdtempSync(join(current, ".myflow-write-probe-"));
    rmdirSync(probe);
    return true;
  } catch {
    return false;
  }
}

function ensureCheckoutIgnore(checkoutRoot) {
  try {
    mkdirSync(checkoutRoot, { recursive: true });
    writeFileSync(join(checkoutRoot, ".gitignore"), CHECKOUT_GITIGNORE, { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") return false;
  }
  return true;
}

/**
 * Resolve where the current repository's workstreams live.
 *
 * Configuration wins. Without it, scripts invoked from inside the current
 * repository select `checkout` and scripts installed elsewhere select `home`.
 * An unwritable home falls back to `checkout` with `storeFallback: true`.
 */
export function resolveWorkstreamRoot(cwd, { env = process.env, invokedPath } = {}) {
  const context = resolveRepositoryContext(cwd);
  const home = myflowHome(env);
  const config = readArtifactConfig(home);
  const location = config?.location ?? (isInsideRepository(context, invokedPath) ? "checkout" : "home");
  const checkoutRoot = join(context.root, ".myflow", "workstreams");
  const homeRoot = join(repositoryStoreDirectory(context.identity, home), "workstreams");

  let storeMode = location;
  let storeFallback = false;
  if (location === "home" && !isWritableDirectory(homeRoot)) {
    storeMode = "checkout";
    storeFallback = true;
  }
  if (storeMode === "checkout") ensureCheckoutIgnore(checkoutRoot);

  return {
    repositoryRoot: context.root,
    identity: context.identity,
    myflowHome: home,
    configured: config !== undefined,
    location,
    storeMode,
    storeFallback,
    workstreamRoot: storeMode === "home" ? homeRoot : checkoutRoot,
    checkoutRoot,
  };
}

async function listDirectories(path) {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith(".")).map((entry) => entry.name).sort();
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
    throw error;
  }
}

function assertSafeWorkstream(id) {
  if (typeof id !== "string" || !SAFE_ID.test(id)) throw storeError("workstream must be a filesystem-safe ID", "USAGE");
}

// ---------------------------------------------------------------------------
// Commands

/**
 * Write `artifacts.location` and, for `home`, create the MyFlow home and its
 * `.gitignore` when absent. Any other configuration, a stored
 * `artifacts.remote` included, is left as it is.
 */
export async function init({ env = process.env, location } = {}) {
  const home = myflowHome(env);
  const selectedLocation = location ?? readArtifactConfig(home)?.location ?? "home";
  writeArtifactConfig(home, { location: selectedLocation });
  let wroteGitignore = false;
  if (selectedLocation === "home") {
    await mkdir(home, { recursive: true });
    try {
      await writeFile(join(home, ".gitignore"), STORE_GITIGNORE, { flag: "wx" });
      wroteGitignore = true;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }
  return { ok: true, location: selectedLocation, myflowHome: home, wroteGitignore };
}

/**
 * Move checkout workstreams into the home store: copy each one into a
 * uniquely named staging folder in the workstream root, rename the staging
 * folder into place, then remove the checkout copy. A workstream already in the
 * store is refused and left where it is, including one that another import
 * renames into place first. A failed copy removes only its own staging folder
 * and reports `failed`; a checkout copy that cannot be removed is reported
 * `imported` with a `warning`. Results are reported per workstream, not thrown.
 */
export async function importWorkstreams({ cwd = process.cwd(), env = process.env, invokedPath, workstream } = {}) {
  const resolved = resolveWorkstreamRoot(cwd, { env, invokedPath });
  if (resolved.storeMode !== "home") {
    throw storeError(
      resolved.storeFallback
        ? "the home artifact store is not writable here; run import where it is writable"
        : "import needs artifacts.location home; run `myflow artifacts init --location home`",
      "IMPORT_UNAVAILABLE",
    );
  }
  if (workstream !== undefined) assertSafeWorkstream(workstream);
  const ids = workstream !== undefined ? [workstream] : await listDirectories(resolved.checkoutRoot);
  const results = [];
  for (const id of ids) {
    const source = join(resolved.checkoutRoot, id);
    const destination = join(resolved.workstreamRoot, id);
    const refused = { workstream: id, status: "refused", error: `${destination} already exists; merge it by hand, then remove ${source}` };
    if (!existsSync(source)) {
      results.push({ workstream: id, status: "failed", error: `no checkout workstream at ${source}` });
      continue;
    }
    if (existsSync(destination)) {
      results.push(refused);
      continue;
    }
    // Stage under a dot-prefixed name, which workstream listings skip, so a
    // failure never removes anything but this import's own copy.
    let staging;
    try {
      await mkdir(resolved.workstreamRoot, { recursive: true });
      staging = await mkdtemp(join(resolved.workstreamRoot, `.import-${id}-`));
      await cp(source, join(staging, id), { recursive: true, force: false, errorOnExist: true, preserveTimestamps: true, verbatimSymlinks: true });
    } catch (error) {
      if (staging !== undefined) await rm(staging, { recursive: true, force: true }).catch(() => {});
      results.push({ workstream: id, status: "failed", error: error.message });
      continue;
    }
    try {
      if (existsSync(destination)) throw Object.assign(new Error("destination exists"), { code: "EEXIST" });
      await rename(join(staging, id), destination);
    } catch (error) {
      await rm(staging, { recursive: true, force: true }).catch(() => {});
      results.push(["EEXIST", "ENOTEMPTY"].includes(error.code) ? refused : { workstream: id, status: "failed", error: error.message });
      continue;
    }
    await rm(staging, { recursive: true, force: true }).catch(() => {});
    try {
      await rm(source, { recursive: true, force: true });
      results.push({ workstream: id, status: "imported", path: destination });
    } catch (error) {
      results.push({
        workstream: id,
        status: "imported",
        path: destination,
        warning: `could not remove the checkout copy ${source}: ${error.message}; remove it by hand`,
      });
    }
  }
  return { ok: results.every(({ status: result }) => result === "imported"), storeMode: "home", results };
}

/** Report the store mode and the checkout workstreams awaiting import. */
export async function status({ cwd = process.cwd(), env = process.env, invokedPath } = {}) {
  const resolved = resolveWorkstreamRoot(cwd, { env, invokedPath });
  return {
    ok: true,
    storeMode: resolved.storeMode,
    storeFallback: resolved.storeFallback,
    configured: resolved.configured,
    myflowHome: resolved.myflowHome,
    workstreamRoot: resolved.workstreamRoot,
    needsImport: resolved.location === "home" ? await listDirectories(resolved.checkoutRoot) : [],
  };
}
