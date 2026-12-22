/**
 * `myflow release`, `myflow intake` and `myflow skillset status`: carry MyFlow
 * between a repository clone and a skill set folder.
 *
 * The clone is the Git work tree that holds the current working folder (or
 * `--cwd`); it must be a MyFlow clone (`package.json` named `myflow`, with
 * `skills/myflow/`). It is not the folder this file runs from, so a `myflow`
 * command on the PATH that runs the skill set's own copy still releases from
 * the clone the maintainer is in.
 *
 * What a release carries: every tracked file under `skills/` except tests
 * (`*.test.*`, as `npm pack` leaves them out), the manifest itself and the
 * files an operating system leaves; and `skillset/README.md`, which becomes
 * the skill set's `README.md`. The manifest is `skills/myflow/release.json`
 * (see `version.mjs` for its shape). Nothing else in the skill set folder,
 * such as `skillset.json`, is read as an edit, written or deleted.
 *
 * A release never overwrites an edit that intake has not taken in. It goes
 * ahead only when the skill set's released files are, by digest, exactly one of:
 *
 * - the files its manifest lists (no edits since the last release);
 * - nothing at all (a new, empty skill set);
 * - what this release would write (only when it has no manifest);
 * - the files the last `myflow intake` in this clone read from it, when that
 *   intake ran at this commit or an ancestor of it. Intake records them in the
 *   clone's Git folder (`myflow-intake.json`); the maintainer then committed,
 *   changed or declined what intake brought in, and the clean tree is the
 *   decision.
 *
 * Otherwise it refuses, lists the files and names the `intake` command to run.
 * The last rule is also how a skill set made before releases existed (no
 * manifest) gets its first release: `intake --base <commit>`, then `release`.
 *
 * A release writes and deletes only inside the skill set folder:
 *
 * - It deletes only files that the accepted listing (the manifest, or the
 *   intake record) holds. Tests are never in it, so a teammate's test file
 *   stays.
 * - It refuses (`NOT_REGULAR`) when the skill set holds a link or another
 *   entry that is not a regular file or folder, such as `skills` itself as a
 *   link, because writing there could reach outside the folder. Intake does
 *   not read through such an entry either; it lists it as conflicted.
 * - It writes each file to a temporary name and renames it into place.
 *
 * In the clone, release and intake read and write only regular files. A
 * tracked link or submodule among the released paths (`skills`, `skillset`,
 * `skillset/README.md` or anything under `skills/` a release carries) makes
 * both refuse with `NOT_REGULAR`, because a release would copy whatever it
 * points at and intake would write through it. Intake writes a path the
 * clone does not track only when nothing is there and the folder above it is
 * inside the clone; otherwise, as with an ignored link, it lists the path as
 * conflicted and leaves it alone.
 *
 * When the skill set was released from a commit that is not an ancestor of
 * this clone's `HEAD`, the release still goes ahead and warns in `warnings`:
 * the clone may be behind, and the release may roll changes back.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";

import { temporaryName } from "./file-writes.mjs";
import { myflowConfigPath, myflowHome, readMyflowConfig } from "./myflow-home.mjs";
import {
  RELEASE_MANIFEST_PATH,
  RELEASE_SCHEMA_VERSION,
  compareReleaseFiles,
  isUnreleasedName,
  readReleaseManifest,
  releaseFileDigests,
  scanReleaseRoot,
} from "./version.mjs";

/** The repository source of the skill set's `README.md`. */
export const SKILL_SET_README_SOURCE = "skillset/README.md";
/** The record intake leaves in the clone's Git folder. */
export const INTAKE_RECORD = "myflow-intake.json";
export const PUBLISH_REMINDER =
  "Publishing is your decision: review this change on the Skill Sets page, and publish a revision when you are ready.";

function failure(code, message, details = {}) {
  const error = new Error(message);
  error.code = code;
  error.details = details;
  return error;
}

function git(root, args, options = {}) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024, ...options });
}

const zeroSeparated = (text) => text.split("\0").filter(Boolean);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const byPath = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

/**
 * The skill set path a repository path is released as, or null when a
 * release never carries it.
 */
export function releasedPath(repositoryPath) {
  if (repositoryPath === SKILL_SET_README_SOURCE) return "README.md";
  if (!repositoryPath.startsWith("skills/") || repositoryPath === RELEASE_MANIFEST_PATH) return null;
  return isUnreleasedName(basename(repositoryPath)) ? null : repositoryPath;
}

/** The repository path a skill set path comes from. */
export function repositoryPath(skillSetPath) {
  return skillSetPath === "README.md" ? SKILL_SET_README_SOURCE : skillSetPath;
}

/** The MyFlow clone that holds `cwd`: its Git top level. */
export function cloneRoot(cwd) {
  let root;
  try {
    root = realpathSync(git(cwd, ["rev-parse", "--show-toplevel"]).trim());
  } catch {
    throw failure("NOT_A_CLONE", `${cwd} is not in a Git repository. Run this in a MyFlow clone, or pass --cwd <clone>.`);
  }
  let name;
  try {
    name = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).name;
  } catch {
    name = undefined;
  }
  if (name !== "myflow" || !existsSync(join(root, "skills", "myflow"))) {
    throw failure("NOT_A_CLONE", `${root} is not a MyFlow clone (no package.json named myflow with skills/myflow/). Run this in a MyFlow clone, or pass --cwd <clone>.`);
  }
  return root;
}

function requireCleanTree(root, command) {
  const changes = zeroSeparated(git(root, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]));
  if (changes.length > 0) {
    throw failure("DIRTY_TREE",
      `${command} needs a clean working tree in ${root}; commit, stash or remove these first: ${changes.slice(0, 10).map((line) => line.slice(3)).join(", ")}${changes.length > 10 ? ", …" : ""}.`);
  }
}

function headCommit(root) {
  return git(root, ["rev-parse", "HEAD"]).trim();
}

function skillSetFolder(path, flag) {
  const folder = resolve(path);
  let stats;
  try {
    stats = statSync(folder);
  } catch {
    throw failure("NO_SKILL_SET", `${folder} does not exist. Pass ${flag} <the skill set folder Cloudless maps>.`);
  }
  if (!stats.isDirectory()) throw failure("NO_SKILL_SET", `${folder} is not a folder.`);
  return { folder, real: realpathSync(folder) };
}

// Git index modes for a link and a submodule.
const LINK_MODES = new Map([["120000", "link"], ["160000", "submodule"]]);

/**
 * `{ <skill set path>: <repository path> }` for every file the clone releases.
 * Throws `NOT_REGULAR` when a released path, or a folder that holds one, is
 * tracked as a link or submodule, or is not a regular file on disk.
 */
function releaseSources(root) {
  const sources = {};
  const special = [];
  const entries = zeroSeparated(git(root, ["ls-files", "-s", "-z", "--", "skills", "skillset"]));
  for (const entry of entries) {
    const tab = entry.indexOf("\t");
    const mode = entry.slice(0, entry.indexOf(" "));
    const path = entry.slice(tab + 1);
    const target = releasedPath(path);
    const covers = path === "skills" || path === "skillset" || path === SKILL_SET_README_SOURCE;
    if (!target && !covers) continue;
    if (LINK_MODES.has(mode)) {
      special.push({ path, kind: LINK_MODES.get(mode) });
      continue;
    }
    if (!target) continue;
    let stats;
    try {
      stats = lstatSync(join(root, path));
    } catch {
      continue;
    }
    if (stats.isFile()) sources[target] = path;
    else special.push({ path, kind: stats.isSymbolicLink() ? "link" : "special file" });
  }
  if (special.length > 0) {
    throw failure("NOT_REGULAR",
      `The clone at ${root} tracks released paths that are not regular files: ${describeSpecial(special)}. Release and intake would read or write through them, so nothing was written. Replace each with a regular file, commit, then run the command again.`,
      { special });
  }
  return sources;
}

function intakeRecordPath(root) {
  return resolve(root, git(root, ["rev-parse", "--git-path", INTAKE_RECORD]).trim());
}

function readIntakeRecord(root) {
  try {
    const record = JSON.parse(readFileSync(intakeRecordPath(root), "utf8"));
    return record && typeof record.files === "object" && record.files !== null ? record : undefined;
  } catch {
    return undefined;
  }
}

function isAncestor(root, ancestor, commit) {
  if (typeof ancestor !== "string") return false;
  return spawnSync("git", ["merge-base", "--is-ancestor", ancestor, commit], { cwd: root, stdio: "ignore" }).status === 0;
}

function writeAtomically(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = temporaryName(path);
  writeFileSync(temporary, text);
  renameSync(temporary, path);
}

/** Copies `source` to a temporary name beside `destination`, then renames it over whatever is there. */
function copyAtomically(source, destination) {
  mkdirSync(dirname(destination), { recursive: true });
  const temporary = temporaryName(destination);
  copyFileSync(source, temporary);
  renameSync(temporary, destination);
}

function describeSpecial(special) {
  return special.map(({ path, kind }) => `${path} (${kind})`).join(", ");
}

/** Removes the now-empty folders above a deleted file, stopping at `stop`. */
function removeEmptyParents(path, stop) {
  for (let folder = dirname(path); folder !== stop && folder.startsWith(`${stop}${sep}`); folder = dirname(folder)) {
    if (readdirSync(folder).length > 0) return;
    rmdirSync(folder);
  }
}

/**
 * Why intake must not write `path`, which the clone does not track: an entry
 * the clone ignores is already there, or the nearest existing folder above it
 * leads outside the clone. Null when the write stays inside the clone.
 */
function untrackedWriteProblem(root, path) {
  const target = join(root, path);
  try {
    const entry = lstatSync(target);
    const kind = entry.isSymbolicLink() ? "a link" : entry.isDirectory() ? "a folder" : "a file";
    return `${kind} the clone does not track is already at this path`;
  } catch (error) {
    if (error.code !== "ENOENT") return `the path could not be checked (${error.code})`;
  }
  let folder = dirname(target);
  while (folder !== root) {
    try {
      lstatSync(folder);
      break;
    } catch (error) {
      if (error.code !== "ENOENT") return `${folder} could not be checked (${error.code})`;
      folder = dirname(folder);
    }
  }
  let real;
  try {
    real = realpathSync(folder);
  } catch {
    return `${folder} is a link that does not resolve`;
  }
  if (real !== root && !real.startsWith(`${root}${sep}`)) return `${folder} leads outside the clone, to ${real}`;
  if (!lstatSync(real).isDirectory()) return `${folder} is not a folder`;
  return null;
}

/**
 * Releases the clone that holds `cwd` into the skill set folder `to`.
 * Returns the result; throws an error with `code` (and `details.edits` when
 * the skill set holds edits) when it refuses.
 */
export function release({ cwd = process.cwd(), to, now = new Date() }) {
  const root = cloneRoot(cwd);
  requireCleanTree(root, "release");
  const target = skillSetFolder(to, "--to");
  if (target.real === root || target.real.startsWith(`${root}${sep}`) || root.startsWith(`${target.real}${sep}`)) {
    throw failure("BAD_TARGET", `${target.folder} is this clone, or inside it; release into the skill set folder.`);
  }

  const sources = releaseSources(root);
  const digests = Object.fromEntries(Object.entries(sources).map(([path, source]) => [path, sha256(readFileSync(join(root, source)))]));
  const scan = scanReleaseRoot(target.folder);
  const current = scan.files;
  const manifest = readReleaseManifest(target.folder);
  const head = headCommit(root);
  if (scan.special.length > 0) {
    throw failure("NOT_REGULAR",
      `The skill set at ${target.folder} holds entries that are not regular files or folders: ${describeSpecial(scan.special)}. A release could write or delete outside the skill set through them, so nothing was written. Replace each with a regular file or folder, or remove it, then release again.`,
      { special: scan.special });
  }

  let basis;
  let edits;
  let listed;
  if (manifest) {
    edits = compareReleaseFiles(manifest.files, current);
    if (edits.length === 0) [basis, listed] = ["manifest", manifest.files];
  } else if (Object.keys(current).length === 0) {
    [basis, listed] = ["empty", {}];
  } else {
    edits = compareReleaseFiles(digests, current);
    if (edits.length === 0) [basis, listed] = ["matches-release", digests];
  }
  const record = readIntakeRecord(root);
  if (!basis && record?.from === target.real && compareReleaseFiles(record.files, current).length === 0 && isAncestor(root, record.head, head)) {
    [basis, listed] = ["intake", record.files];
  }
  if (!basis) {
    const count = `${edits.length} ${edits.length === 1 ? "file" : "files"}`;
    throw failure("PENDING_EDITS", manifest
      ? `The skill set at ${target.folder} has edits since release ${manifest.commit.slice(0, 12)} that are not in this clone (${count}). Nothing was written. To bring them in, run \`myflow intake --from ${target.folder}\` first, review and commit the result, then release again.`
      : `The skill set at ${target.folder} has no release manifest and differs from this release (${count}). Nothing was written. To bring its edits in, run \`myflow intake --from ${target.folder} --base <commit>\` first, with the commit the skill set was made from; review and commit the result, then release again.`,
    { edits });
  }

  const warnings = [];
  if (manifest && !isAncestor(root, manifest.commit, head)) {
    warnings.push(`The skill set was released from ${manifest.commit.slice(0, 12)}, which is not an ancestor of this clone's HEAD ${head.slice(0, 12)}. This release goes ahead, and may roll back changes made since that release; check that this clone is up to date.`);
  }

  for (const [path, source] of Object.entries(sources)) copyAtomically(join(root, source), join(target.folder, path));
  // Only files the accepted listing holds are deleted; tests and anything else never released stay.
  const deleted = Object.keys(current).filter((path) => !(path in sources) && path in listed).sort(byPath);
  for (const path of deleted) {
    unlinkSync(join(target.folder, path));
    removeEmptyParents(join(target.folder, path), target.folder);
  }

  const packageJson = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const written = {
    schemaVersion: RELEASE_SCHEMA_VERSION,
    version: typeof packageJson.version === "string" ? packageJson.version : "unknown",
    commit: head,
    releasedAt: now.toISOString(),
    files: Object.fromEntries(Object.keys(digests).sort(byPath).map((path) => [path, digests[path]])),
  };
  const manifestPath = join(target.folder, RELEASE_MANIFEST_PATH);
  writeAtomically(manifestPath, `${JSON.stringify(written, null, 2)}\n`);
  if (record?.from === target.real) rmSync(intakeRecordPath(root), { force: true });

  return {
    ok: true,
    clone: root,
    to: target.folder,
    version: written.version,
    commit: head,
    releasedAt: written.releasedAt,
    basis,
    changed: compareReleaseFiles(current, digests).filter(({ change }) => change !== "removed"),
    deleted,
    files: Object.keys(digests).length,
    manifest: manifestPath,
    warnings,
    next: PUBLISH_REMINDER,
  };
}

function resolveCommit(root, commit) {
  try {
    return git(root, ["rev-parse", "--verify", "--quiet", `${commit}^{commit}`]).trim();
  } catch {
    return null;
  }
}

function sameBytes(left, right) {
  if (left === null || right === null) return left === right;
  return left.equals(right);
}

/**
 * Brings the edits made in the skill set folder `from` since its release into
 * the clone that holds `cwd`, as uncommitted changes. Returns the result.
 */
export function intake({ cwd = process.cwd(), from, base, now = new Date() }) {
  const root = cloneRoot(cwd);
  requireCleanTree(root, "intake");
  const source = skillSetFolder(from, "--from");
  const manifest = readReleaseManifest(source.folder);

  let baseCommit;
  let baseSource;
  if (manifest) {
    baseCommit = resolveCommit(root, manifest.commit);
    baseSource = "manifest";
    if (!baseCommit) {
      throw failure("UNKNOWN_BASE", `The skill set was released from ${manifest.commit}, which is not in this clone. Fetch it, then run intake again.`);
    }
    if (base !== undefined && resolveCommit(root, base) !== baseCommit) {
      throw failure("USAGE", `The skill set's manifest records release ${manifest.commit}; --base ${base} disagrees. Leave out --base: it is only for a skill set with no manifest.`);
    }
  } else if (base !== undefined) {
    baseCommit = resolveCommit(root, base);
    baseSource = "--base";
    if (!baseCommit) throw failure("UNKNOWN_BASE", `--base ${base} is not a commit in this clone.`);
  } else {
    throw failure("NO_BASE",
      `The skill set at ${source.folder} has no release manifest, so intake has no base to merge against. Pass --base <commit>: the commit the skill set was made from.`);
  }

  const baseFiles = new Set(zeroSeparated(git(root, ["ls-tree", "-r", "-z", "--name-only", baseCommit, "--", "skills", SKILL_SET_README_SOURCE]))
    .filter((path) => releasedPath(path) !== null));
  const cloneFiles = new Set(Object.values(releaseSources(root)));
  const scan = scanReleaseRoot(source.folder);
  const skillSetDigests = scan.files;
  const specialPaths = scan.special.map(({ path }) => repositoryPath(path));
  const underSpecial = (path) => specialPaths.some((special) => path === special || path.startsWith(`${special}/`));
  const skillSetFiles = new Map();
  const ignored = [...scan.unreleased];
  for (const path of Object.keys(skillSetDigests)) {
    const repository = repositoryPath(path);
    if (underSpecial(repository)) continue;
    if (releasedPath(repository) === null) ignored.push(path);
    else skillSetFiles.set(repository, path);
  }

  const taken = [];
  const merged = [];
  // A link or special file in the skill set is never read; every path it covers is left as it is.
  const conflicted = scan.special.map(({ path, kind }) => ({
    path: repositoryPath(path),
    reason: `a ${kind} in the skill set, not a regular file; it was not read, and release refuses until it is replaced or removed`,
  }));
  let skipped = 0;
  const scratch = mkdtempSync(join(tmpdir(), "myflow-intake-"));
  try {
    const paths = [...new Set([...baseFiles, ...cloneFiles, ...skillSetFiles.keys()])].filter((path) => !underSpecial(path)).sort(byPath);
    for (const path of paths) {
      const baseBytes = baseFiles.has(path) ? execFileSync("git", ["cat-file", "blob", `${baseCommit}:${path}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 }) : null;
      const clonePath = join(root, path);
      const cloneBytes = cloneFiles.has(path) ? readFileSync(clonePath) : null;
      const skillSetPath = skillSetFiles.has(path) ? join(source.folder, skillSetFiles.get(path)) : null;
      const skillSetBytes = skillSetPath ? readFileSync(skillSetPath) : null;

      if (sameBytes(skillSetBytes, baseBytes) || sameBytes(cloneBytes, skillSetBytes)) {
        skipped += 1;
      } else if (sameBytes(cloneBytes, baseBytes)) {
        if (skillSetBytes === null) {
          unlinkSync(clonePath);
          removeEmptyParents(clonePath, root);
          taken.push({ path, change: "removed" });
        } else {
          const change = baseBytes === null ? "added" : "changed";
          const problem = cloneBytes === null ? untrackedWriteProblem(root, path) : null;
          if (problem) {
            conflicted.push({ path, reason: `${change} in the skill set, but ${problem}; the skill set's version was not written` });
          } else {
            mkdirSync(dirname(clonePath), { recursive: true });
            if (cloneBytes === null) copyFileSync(skillSetPath, clonePath);
            else writeFileSync(clonePath, skillSetBytes);
            taken.push({ path, change });
          }
        }
      } else if (skillSetBytes === null) {
        conflicted.push({ path, reason: "deleted in the skill set and changed in the clone; the clone's version was kept" });
      } else if (cloneBytes === null) {
        const problem = untrackedWriteProblem(root, path);
        if (problem) {
          conflicted.push({ path, reason: `deleted in the clone and changed in the skill set, but ${problem}; the skill set's version was not written` });
        } else {
          mkdirSync(dirname(clonePath), { recursive: true });
          copyFileSync(skillSetPath, clonePath);
          conflicted.push({ path, reason: "deleted in the clone and changed in the skill set; the skill set's version was written" });
        }
      } else {
        const basePath = join(scratch, "base");
        const otherPath = join(scratch, "skill-set");
        writeFileSync(basePath, baseBytes ?? Buffer.alloc(0));
        writeFileSync(otherPath, skillSetBytes);
        const result = spawnSync("git", ["merge-file", "-L", "clone", "-L", "base", "-L", "skill set", clonePath, basePath, otherPath], {
          cwd: root,
          encoding: "utf8",
        });
        if (result.status === 0) merged.push(path);
        else if (result.status > 0 && result.status < 128) {
          conflicted.push({ path, reason: "changed on both sides; conflict markers were written" });
        } else {
          throw failure("MERGE_FAILED", `git merge-file could not merge ${path}: ${(result.stderr || result.error?.message || "").trim()}`);
        }
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  // What this intake read. A release into this skill set accepts it while it
  // is unchanged, because the maintainer has now seen every edit in it.
  writeAtomically(intakeRecordPath(root), `${JSON.stringify({
    from: source.real,
    base: baseCommit,
    head: headCommit(root),
    intakeAt: now.toISOString(),
    files: skillSetDigests,
  }, null, 2)}\n`);

  return {
    ok: true,
    clone: root,
    from: source.folder,
    base: baseCommit,
    baseSource,
    taken,
    merged,
    conflicted,
    skipped,
    ignored: ignored.sort(byPath),
    next: `Nothing was committed. Review the changes with \`git diff\`, resolve any conflicts, run the tests and commit; restore anything you decline. Then run \`myflow release --to ${source.folder}\`.`,
  };
}

/**
 * The edits in a skill set folder since its release, from the files alone:
 * no Git needed. `from` defaults to `skillSet.folder` in the MyFlow configuration.
 */
export function skillSetStatus({ from, env = process.env }) {
  let folder = from;
  if (folder === undefined) {
    const home = myflowHome(env);
    let config;
    try {
      config = readMyflowConfig(home);
    } catch (error) {
      throw failure("NO_SKILL_SET", `${error.message}. Pass --from <skill set folder>.`);
    }
    folder = config?.skillSet?.folder;
    if (typeof folder !== "string" || folder === "") {
      throw failure("NO_SKILL_SET",
        `${myflowConfigPath(home)} records no skill set folder. Pass --from <skill set folder>, or run \`myflow setup\` from the skill set.`);
    }
  }
  const source = skillSetFolder(folder, "--from");
  const manifest = readReleaseManifest(source.folder);
  if (!manifest) {
    throw failure("NO_MANIFEST",
      `${source.folder} has no release manifest, so its edits cannot be listed. A maintainer runs \`myflow intake --from ${source.folder} --base <commit>\` and then \`myflow release\` in a MyFlow clone.`);
  }
  const edits = compareReleaseFiles(manifest.files, releaseFileDigests(source.folder));
  return {
    ok: true,
    from: source.folder,
    version: manifest.version,
    commit: manifest.commit,
    ...(typeof manifest.releasedAt === "string" ? { releasedAt: manifest.releasedAt } : {}),
    edited: edits.length > 0,
    edits,
    ...(edits.length > 0 ? { fix: `A maintainer runs \`myflow intake --from ${source.folder}\` in a MyFlow clone, reviews and commits the result, then releases again.` } : {}),
  };
}
