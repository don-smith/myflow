/**
 * Which MyFlow is running.
 *
 * `resolveVersion()` answers from the first source that applies:
 *
 * 1. `release`: `<skills root>/myflow/release.json`, the manifest that
 *    `myflow release` writes into a skill set folder. The files are compared
 *    with the manifest to report edits made since the release.
 * 2. `package`: `<skills root>/../package.json` when it names `myflow` (a
 *    clone or an npm package), with `git rev-parse HEAD` when that folder is
 *    the top of a Git work tree.
 * 3. `unknown`.
 *
 * The release manifest (`skills/myflow/release.json`, schema
 * `myflow-release/v1`) is:
 *
 *   {
 *     "schemaVersion": "myflow-release/v1",
 *     "version": "<package.json version at the release commit>",
 *     "commit": "<40-character commit the release was made from>",
 *     "releasedAt": "<ISO 8601 UTC time>",
 *     "files": { "<path>": "<sha256 of the file's bytes, lowercase hex>" }
 *   }
 *
 * `files` lists every released file. Each path is relative to the release
 * root (the skill set folder, the parent of `skills/`), uses `/`, and is
 * either `README.md` or under `skills/`. The manifest itself, `skillset.json`
 * and anything else outside `skills/` and `README.md` are not listed.
 * `releaseFileDigests()` gives the same listing for a folder as it is now,
 * and `compareReleaseFiles()` the difference, so `release`, `intake`,
 * `doctor` and `skillset status` all judge edits the same way.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const RELEASE_SCHEMA_VERSION = "myflow-release/v1";
/** The manifest's path, relative to the release root. */
export const RELEASE_MANIFEST_PATH = "skills/myflow/release.json";

// Files an operating system leaves in folders. They are never released, and
// their presence is not an edit.
export const IGNORED_NAMES = new Set([".DS_Store", "Thumbs.db"]);

const defaultSkillsRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function walk(root, relative, into) {
  const folder = join(root, relative);
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (IGNORED_NAMES.has(entry.name)) continue;
    const path = `${relative}/${entry.name}`;
    if (entry.isDirectory()) walk(root, path, into);
    else if (path !== RELEASE_MANIFEST_PATH) into[path] = sha256(join(root, path));
  }
  return into;
}

/**
 * The digest of every file a release covers in `releaseRoot`, as they are now:
 * `README.md` and everything under `skills/`, except the manifest.
 */
export function releaseFileDigests(releaseRoot) {
  const files = {};
  if (existsSync(join(releaseRoot, "README.md"))) files["README.md"] = sha256(join(releaseRoot, "README.md"));
  if (existsSync(join(releaseRoot, "skills"))) walk(releaseRoot, "skills", files);
  return files;
}

/** Files that differ between a manifest's `files` and current digests, sorted by path. */
export function compareReleaseFiles(released, current) {
  const changes = [];
  for (const path of new Set([...Object.keys(released), ...Object.keys(current)])) {
    if (!(path in current)) changes.push({ path, change: "removed" });
    else if (!(path in released)) changes.push({ path, change: "added" });
    else if (released[path] !== current[path]) changes.push({ path, change: "changed" });
  }
  return changes.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

function isManifest(value) {
  return Boolean(value) && typeof value.version === "string" && typeof value.commit === "string" &&
    typeof value.files === "object" && value.files !== null && !Array.isArray(value.files);
}

/** The release manifest in `releaseRoot`, or undefined when it is missing, unreadable or incomplete. */
export function readReleaseManifest(releaseRoot) {
  const manifest = readJson(join(releaseRoot, RELEASE_MANIFEST_PATH));
  return isManifest(manifest) ? manifest : undefined;
}

function gitCommit(root) {
  try {
    const [top, head] = execFileSync("git", ["rev-parse", "--show-toplevel", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim().split("\n");
    // A package installed inside some other repository has no commit of its own.
    return realpathSync(top) === realpathSync(root) ? head : null;
  } catch {
    return null;
  }
}

/**
 * Returns `{ version, commit, source, edited, editedFiles }`, plus `releasedAt`
 * for a release. `source` is `release`, `package` or `unknown`; `commit` is null
 * when it cannot be known; `editedFiles` holds `{ path, change }` entries, where
 * `change` is `changed`, `added` or `removed`.
 */
export function resolveVersion({ skillsRoot = defaultSkillsRoot } = {}) {
  const releaseRoot = dirname(resolve(skillsRoot));
  const manifest = readReleaseManifest(releaseRoot);
  if (manifest) {
    const editedFiles = compareReleaseFiles(manifest.files, releaseFileDigests(releaseRoot));
    return {
      version: manifest.version,
      commit: manifest.commit,
      source: "release",
      ...(typeof manifest.releasedAt === "string" ? { releasedAt: manifest.releasedAt } : {}),
      edited: editedFiles.length > 0,
      editedFiles,
    };
  }

  const packageJson = readJson(join(releaseRoot, "package.json"));
  if (packageJson?.name === "myflow" && typeof packageJson.version === "string") {
    return { version: packageJson.version, commit: gitCommit(releaseRoot), source: "package", edited: false, editedFiles: [] };
  }

  return { version: "unknown", commit: null, source: "unknown", edited: false, editedFiles: [] };
}
