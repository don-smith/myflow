import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

import { resolveVersion } from "../skills/myflow/scripts/lib/version.mjs";

// `lib/version.mjs` names the MyFlow that is running: a released skill set
// (`skills/myflow/release.json`), a repository clone or package
// (`package.json` and Git), or neither.

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "myflow-version-")));
after(() => rmSync(scratch, { recursive: true, force: true }));

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const gitEnvironment = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))),
  HOME: join(scratch, "home"),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: join(scratch, "gitconfig"),
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};
writeFileSync(gitEnvironment.GIT_CONFIG_GLOBAL, "");

let counter = 0;
function folder(name) {
  counter += 1;
  const path = join(scratch, `${counter}-${name}`);
  mkdirSync(path, { recursive: true });
  return path;
}

function write(root, path, content) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

const sha256 = (root, path) => createHash("sha256").update(readFileSync(join(root, path))).digest("hex");

const RELEASED = {
  "README.md": "# MyFlow skill set\n",
  "skills/myflow/SKILL.md": "---\nname: myflow\n---\n",
  "skills/myflow/scripts/cli.mjs": "export {};\n",
  "skills/scope/SKILL.md": "---\nname: scope\n---\n",
};

/** A skill set folder as `release` leaves it: the released files and their manifest. */
function releasedSkillSet() {
  const root = folder("skill-set");
  for (const [path, content] of Object.entries(RELEASED)) write(root, path, content);
  // The Skill Sets Package keeps its own file beside the skills; it is not released.
  write(root, "skillset.json", "{}\n");
  const files = Object.fromEntries(Object.keys(RELEASED).map((path) => [path, sha256(root, path)]));
  write(root, "skills/myflow/release.json", `${JSON.stringify({
    schemaVersion: "myflow-release/v1",
    version: "4.1.0",
    commit: COMMIT,
    releasedAt: "2026-12-22T06:00:00.000Z",
    files,
  }, null, 2)}\n`);
  return root;
}

test("a release manifest names the release, unedited", () => {
  const root = releasedSkillSet();
  assert.deepEqual(resolveVersion({ skillsRoot: join(root, "skills") }), {
    version: "4.1.0",
    commit: COMMIT,
    source: "release",
    releasedAt: "2026-12-22T06:00:00.000Z",
    edited: false,
    editedFiles: [],
  });
});

test("an edited release lists changed, added and removed files", () => {
  const root = releasedSkillSet();
  write(root, "skills/scope/SKILL.md", "---\nname: scope\n---\nA team edit.\n");
  write(root, "skills/scope/references/new.md", "added\n");
  rmSync(join(root, "skills/myflow/scripts/cli.mjs"));
  // Operating-system clutter is not an edit.
  write(root, "skills/scope/.DS_Store", "clutter");

  const version = resolveVersion({ skillsRoot: join(root, "skills") });
  assert.equal(version.source, "release");
  assert.equal(version.version, "4.1.0");
  assert.equal(version.commit, COMMIT);
  assert.equal(version.edited, true);
  assert.deepEqual(version.editedFiles, [
    { path: "skills/myflow/scripts/cli.mjs", change: "removed" },
    { path: "skills/scope/SKILL.md", change: "changed" },
    { path: "skills/scope/references/new.md", change: "added" },
  ]);
});

test("links in a release are edits and are never followed, even when dangling or to a folder", () => {
  const root = releasedSkillSet();
  const outside = folder("outside");
  write(outside, "SKILL.md", "outside\n");
  rmSync(join(root, "skills/scope/SKILL.md"));
  symlinkSync(join(outside, "SKILL.md"), join(root, "skills/scope/SKILL.md"));
  symlinkSync(join(outside, "missing"), join(root, "skills/scope/dangling.md"));
  symlinkSync(outside, join(root, "skills/scope/folder"));
  write(root, "skills/scope/scope.test.mjs", "// tests are never released, so never edits\n");

  const version = resolveVersion({ skillsRoot: join(root, "skills") });
  assert.equal(version.edited, true);
  assert.deepEqual(version.editedFiles, [
    { path: "skills/scope/SKILL.md", change: "changed" },
    { path: "skills/scope/dangling.md", change: "added" },
    { path: "skills/scope/folder", change: "added" },
  ]);
});

test("an edited skill set README counts as an edit", () => {
  const root = releasedSkillSet();
  write(root, "README.md", "# Edited\n");
  const version = resolveVersion({ skillsRoot: join(root, "skills") });
  assert.deepEqual(version.editedFiles, [{ path: "README.md", change: "changed" }]);
});

test("without a manifest, a MyFlow clone reports package.json and its Git commit", () => {
  const root = folder("clone");
  write(root, "package.json", JSON.stringify({ name: "myflow", version: "9.8.7" }));
  write(root, "skills/myflow/SKILL.md", "---\nname: myflow\n---\n");
  execFileSync("git", ["init", "--quiet", "-b", "main"], { cwd: root, env: gitEnvironment });
  execFileSync("git", ["add", "."], { cwd: root, env: gitEnvironment });
  execFileSync("git", ["commit", "--quiet", "-m", "initial"], { cwd: root, env: gitEnvironment });
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, env: gitEnvironment, encoding: "utf8" }).trim();

  assert.deepEqual(resolveVersion({ skillsRoot: join(root, "skills") }), {
    version: "9.8.7",
    commit: head,
    source: "package",
    edited: false,
    editedFiles: [],
  });
});

test("a package without Git metadata reports its version and no commit", () => {
  const root = folder("package");
  write(root, "package.json", JSON.stringify({ name: "myflow", version: "9.8.7" }));
  write(root, "skills/myflow/SKILL.md", "x\n");
  const version = resolveVersion({ skillsRoot: join(root, "skills") });
  assert.equal(version.source, "package");
  assert.equal(version.version, "9.8.7");
  assert.equal(version.commit, null);
});

test("with neither a manifest nor a MyFlow package.json, the version is unknown", () => {
  const bare = folder("bare");
  write(bare, "skills/myflow/SKILL.md", "x\n");
  const unknown = { version: "unknown", commit: null, source: "unknown", edited: false, editedFiles: [] };
  assert.deepEqual(resolveVersion({ skillsRoot: join(bare, "skills") }), unknown);

  // Another project's package.json does not name MyFlow.
  const foreign = folder("foreign");
  write(foreign, "package.json", JSON.stringify({ name: "something-else", version: "1.0.0" }));
  write(foreign, "skills/myflow/SKILL.md", "x\n");
  assert.deepEqual(resolveVersion({ skillsRoot: join(foreign, "skills") }), unknown);
});

test("this repository reports its own package version by default", () => {
  const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
  const version = resolveVersion();
  assert.equal(version.source, "package");
  assert.equal(version.version, packageJson.version);
  assert.match(version.commit, /^[a-f0-9]{40}$/);
});
