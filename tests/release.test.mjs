import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

// `myflow release`, `myflow intake` and `myflow skillset status` carry MyFlow
// between a repository clone and a skill set folder. Each test builds a small
// MyFlow clone in a temporary Git repository and a temporary skill set folder,
// with a temporary home, MyFlow home and Git configuration.

const cli = new URL("../skills/myflow/scripts/cli.mjs", import.meta.url).pathname;
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "myflow-release-")));
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

const home = join(scratch, "home");
mkdirSync(home);
writeFileSync(join(scratch, "gitconfig"), "[gc]\n\tauto = 0\n");
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("MYFLOW_") && !name.startsWith("GIT_"))),
  HOME: home,
  USERPROFILE: home,
  MYFLOW_HOME: join(home, ".myflow"),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: join(scratch, "gitconfig"),
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

const SCRIPT = ["one", "two", "three", "four", "five", "six", "seven", "eight"].map((word) => `export const ${word} = 1;`).join("\n") + "\n";

const CLONE_FILES = {
  "package.json": `${JSON.stringify({ name: "myflow", version: "9.1.0" })}\n`,
  "README.md": "# MyFlow repository\n",
  "skillset/README.md": "# MyFlow skill set\n",
  "skills/myflow/SKILL.md": "---\nname: myflow\n---\nRoute.\n",
  "skills/myflow/scripts/cli.mjs": "export {};\n",
  "skills/scope/SKILL.md": "---\nname: scope\n---\nScope.\n",
  "skills/scope/scripts/work.mjs": SCRIPT,
  "skills/scope/scripts/work.test.mjs": "// a test; never released\n",
  "skills/scope/old/notes.md": "old notes\n",
  "tests/clone-only.test.mjs": "// repository test\n",
};

const RELEASED_PATHS = [
  "README.md",
  "skills/myflow/SKILL.md",
  "skills/myflow/scripts/cli.mjs",
  "skills/scope/SKILL.md",
  "skills/scope/old/notes.md",
  "skills/scope/scripts/work.mjs",
];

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

const read = (root, path) => readFileSync(join(root, path), "utf8");

function git(root, ...args) {
  return execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/** A MyFlow clone: a Git repository with one commit holding `CLONE_FILES`. */
function clone() {
  const root = folder("clone");
  git(root, "init", "--quiet", "-b", "main");
  for (const [path, content] of Object.entries(CLONE_FILES)) write(root, path, content);
  write(root, ".gitignore", "skills/myflow/release.json\n");
  git(root, "add", "-A");
  git(root, "commit", "--quiet", "-m", "initial");
  return root;
}

function commit(root, message = "change") {
  git(root, "add", "-A");
  git(root, "commit", "--quiet", "-m", message);
  return git(root, "rev-parse", "HEAD");
}

/** A skill set folder, with the Skill Sets Package's own file in it. */
function skillSet() {
  const root = folder("skill-set");
  write(root, "skillset.json", "{\"name\":\"myflow\"}\n");
  return root;
}

function myflow(args, { cwd = scratch, extraEnv = {} } = {}) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd, env: { ...env, ...extraEnv }, encoding: "utf8", timeout: 60_000 });
  let json;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = undefined;
  }
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, json };
}

/** Every file under `root`, with its digest, so a test can show nothing changed. */
function snapshot(root) {
  const files = {};
  const walk = (relative) => {
    for (const entry of readdirSync(join(root, relative), { withFileTypes: true })) {
      const path = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path);
      else files[path] = createHash("sha256").update(readFileSync(join(root, path))).digest("hex");
    }
  };
  walk("");
  return files;
}

const manifest = (target) => JSON.parse(read(target, "skills/myflow/release.json"));

function released(source, target) {
  const result = myflow(["release", "--to", target], { cwd: source });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result;
}

test("a first release copies the skills and README, without tests, and writes the manifest", () => {
  const source = clone();
  const target = skillSet();
  const result = released(source, target);

  assert.equal(read(target, "README.md"), CLONE_FILES["skillset/README.md"]);
  assert.equal(read(target, "skills/scope/scripts/work.mjs"), SCRIPT);
  assert.equal(existsSync(join(target, "skills/scope/scripts/work.test.mjs")), false);
  assert.equal(existsSync(join(target, "tests")), false);
  assert.equal(existsSync(join(target, "package.json")), false);
  assert.equal(read(target, "skillset.json"), "{\"name\":\"myflow\"}\n");

  const written = manifest(target);
  assert.equal(written.schemaVersion, "myflow-release/v1");
  assert.equal(written.version, "9.1.0");
  assert.equal(written.commit, git(source, "rev-parse", "HEAD"));
  assert.ok(!Number.isNaN(Date.parse(written.releasedAt)));
  assert.deepEqual(Object.keys(written.files).sort(), RELEASED_PATHS);
  for (const path of RELEASED_PATHS) {
    assert.equal(written.files[path], createHash("sha256").update(readFileSync(join(target, path))).digest("hex"), path);
  }

  assert.equal(result.json.ok, true);
  assert.match(`${result.json.next}\n${result.stderr}`, /Skill Sets page/);
  assert.match(result.json.next, /your decision/);
});

test("a second release deletes a file the repository removed", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);

  git(source, "rm", "--quiet", "-r", "skills/scope/old");
  commit(source, "remove old notes");
  const result = released(source, target);

  assert.equal(existsSync(join(target, "skills/scope/old")), false);
  assert.ok(!("skills/scope/old/notes.md" in manifest(target).files));
  assert.deepEqual(result.json.deleted, ["skills/scope/old/notes.md"]);
  assert.equal(manifest(target).commit, git(source, "rev-parse", "HEAD"));
  assert.equal(read(target, "skillset.json"), "{\"name\":\"myflow\"}\n");
});

test("an edited skill set makes release refuse, lists the edits, and changes nothing", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);

  write(target, "skills/scope/SKILL.md", "---\nname: scope\n---\nScope, edited by the team.\n");
  write(target, "skills/scope/extra.md", "added by the team\n");
  unlinkSync(join(target, "skills/scope/old/notes.md"));
  write(source, "skills/scope/SKILL.md", "---\nname: scope\n---\nScope, changed in the repository.\n");
  commit(source);
  const before = snapshot(target);

  const result = myflow(["release", "--to", target], { cwd: source });
  assert.equal(result.status, 1);
  assert.equal(result.json.ok, false);
  assert.deepEqual(result.json.edits, [
    { path: "skills/scope/SKILL.md", change: "changed" },
    { path: "skills/scope/extra.md", change: "added" },
    { path: "skills/scope/old/notes.md", change: "removed" },
  ]);
  assert.match(result.json.error.message, /run `myflow intake/);
  assert.deepEqual(snapshot(target), before);
});

test("skillset status lists the edits, from --from or from the configured skill set", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);

  const clean = myflow(["skillset", "status", "--from", target]);
  assert.equal(clean.status, 0);
  assert.equal(clean.json.edited, false);
  assert.deepEqual(clean.json.edits, []);
  assert.equal(clean.json.commit, git(source, "rev-parse", "HEAD"));

  write(target, "README.md", "# MyFlow skill set, edited\n");
  write(target, "skills/scope/new.md", "new\n");
  // Files the operating system leaves are not edits.
  write(target, "skills/scope/.DS_Store", "junk");
  const edited = myflow(["skillset", "status", "--from", target], { extraEnv: { PATH: dirname(process.execPath) } });
  assert.equal(edited.status, 0);
  assert.equal(edited.json.edited, true);
  assert.deepEqual(edited.json.edits, [
    { path: "README.md", change: "changed" },
    { path: "skills/scope/new.md", change: "added" },
  ]);

  const myflowHome = folder("myflow-home");
  write(myflowHome, "config/myflow.json", `${JSON.stringify({ skillSet: { folder: target } })}\n`);
  const configured = myflow(["skillset", "status"], { extraEnv: { MYFLOW_HOME: myflowHome } });
  assert.equal(configured.status, 0);
  assert.equal(configured.json.from, target);
  assert.equal(configured.json.edits.length, 2);

  const unconfigured = myflow(["skillset", "status"], { extraEnv: { MYFLOW_HOME: folder("empty-home") } });
  assert.equal(unconfigured.status, 1);
  assert.match(unconfigured.json.error.message, /--from/);
});

test("intake takes a change made only in the skill set and does not commit", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);
  const head = git(source, "rev-parse", "HEAD");

  write(target, "skills/scope/SKILL.md", "---\nname: scope\n---\nScope, edited by the team.\n");
  write(target, "README.md", "# MyFlow skill set, edited by the team\n");
  const before = snapshot(target);
  const result = myflow(["intake", "--from", target], { cwd: source });

  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.json.base, head);
  assert.equal(result.json.baseSource, "manifest");
  assert.deepEqual(result.json.taken, [
    { path: "skills/scope/SKILL.md", change: "changed" },
    { path: "skillset/README.md", change: "changed" },
  ]);
  assert.deepEqual(result.json.merged, []);
  assert.deepEqual(result.json.conflicted, []);
  assert.ok(result.json.skipped > 0);
  assert.equal(read(source, "skills/scope/SKILL.md"), read(target, "skills/scope/SKILL.md"));
  assert.equal(read(source, "skillset/README.md"), read(target, "README.md"));
  assert.equal(git(source, "rev-parse", "HEAD"), head);
  assert.match(git(source, "status", "--short"), /M skills\/scope\/SKILL\.md/);
  assert.deepEqual(snapshot(target), before);
});

test("intake merges changes on both sides that do not overlap", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);

  write(source, "skills/scope/scripts/work.mjs", SCRIPT.replace("one = 1", "one = 100"));
  commit(source);
  write(target, "skills/scope/scripts/work.mjs", SCRIPT.replace("eight = 1", "eight = 800"));
  const result = myflow(["intake", "--from", target], { cwd: source });

  assert.equal(result.status, 0);
  assert.deepEqual(result.json.merged, ["skills/scope/scripts/work.mjs"]);
  assert.deepEqual(result.json.conflicted, []);
  assert.equal(read(source, "skills/scope/scripts/work.mjs"), SCRIPT.replace("one = 1", "one = 100").replace("eight = 1", "eight = 800"));
});

test("intake writes conflict markers for changes that overlap", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);

  write(source, "skills/scope/scripts/work.mjs", SCRIPT.replace("four = 1", "four = 4"));
  commit(source);
  write(target, "skills/scope/scripts/work.mjs", SCRIPT.replace("four = 1", "four = 44"));
  const result = myflow(["intake", "--from", target], { cwd: source });

  assert.equal(result.status, 0);
  assert.deepEqual(result.json.merged, []);
  assert.deepEqual(result.json.conflicted.map(({ path }) => path), ["skills/scope/scripts/work.mjs"]);
  const merged = read(source, "skills/scope/scripts/work.mjs");
  assert.match(merged, /^<<<<<<< clone$/m);
  assert.match(merged, /four = 4;/);
  assert.match(merged, /four = 44;/);
  assert.match(merged, /^>>>>>>> skill set$/m);
});

test("intake takes additions and deletions, and ignores files a release never carries", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);

  write(target, "skills/scope/references/new.md", "added by the team\n");
  unlinkSync(join(target, "skills/scope/old/notes.md"));
  write(target, "skills/scope/scripts/team.test.mjs", "// a test someone put in the skill set\n");
  write(target, "skillset.json", "{\"name\":\"myflow\",\"changed\":true}\n");
  const result = myflow(["intake", "--from", target], { cwd: source });

  assert.equal(result.status, 0);
  assert.deepEqual(result.json.taken, [
    { path: "skills/scope/old/notes.md", change: "removed" },
    { path: "skills/scope/references/new.md", change: "added" },
  ]);
  assert.deepEqual(result.json.ignored, ["skills/scope/scripts/team.test.mjs"]);
  assert.equal(read(source, "skills/scope/references/new.md"), "added by the team\n");
  assert.equal(existsSync(join(source, "skills/scope/old/notes.md")), false);
  assert.equal(existsSync(join(source, "skills/scope/scripts/team.test.mjs")), false);
  assert.equal(existsSync(join(source, "skillset.json")), false);
});

test("after the maintainer commits the intake, release succeeds and the skill set is clean", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);

  write(target, "skills/scope/SKILL.md", "---\nname: scope\n---\nScope, edited by the team.\n");
  write(target, "skills/scope/references/new.md", "added by the team\n");
  write(target, "skills/scope/scripts/team.test.mjs", "// a test someone put in the skill set\n");
  write(source, "skills/scope/scripts/work.mjs", SCRIPT.replace("one = 1", "one = 100"));
  commit(source);
  write(target, "skills/scope/scripts/work.mjs", SCRIPT.replace("eight = 1", "eight = 800"));

  // Before intake the edits are pending.
  assert.equal(myflow(["release", "--to", target], { cwd: source }).status, 1);
  assert.equal(myflow(["intake", "--from", target], { cwd: source }).status, 0);
  // Intake does not commit, so the tree is dirty until the maintainer does.
  assert.equal(myflow(["release", "--to", target], { cwd: source }).status, 1);
  const head = commit(source, "take in skill set edits");

  const result = released(source, target);
  assert.equal(manifest(target).commit, head);
  assert.equal(read(target, "skills/scope/scripts/work.mjs"), SCRIPT.replace("one = 1", "one = 100").replace("eight = 1", "eight = 800"));
  assert.equal(read(target, "skills/scope/references/new.md"), "added by the team\n");
  // Intake listed the teammate's test file as ignored: a release never carries
  // tests, so it is neither an edit nor deleted.
  assert.equal(read(target, "skills/scope/scripts/team.test.mjs"), "// a test someone put in the skill set\n");
  assert.deepEqual(result.json.deleted, []);
  const status = myflow(["skillset", "status", "--from", target]);
  assert.equal(status.json.edited, false);
  // The next release goes ahead on the manifest and still keeps it.
  write(source, "skills/scope/SKILL.md", "---\nname: scope\n---\nScope, changed again.\n");
  commit(source);
  assert.equal(released(source, target).json.basis, "manifest");
  assert.ok(existsSync(join(target, "skills/scope/scripts/team.test.mjs")));
});

test("a maintainer may decline an edit that intake brought in; release then replaces it", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);

  write(target, "skills/scope/SKILL.md", "---\nname: scope\n---\nAn edit the maintainer declines.\n");
  assert.equal(myflow(["intake", "--from", target], { cwd: source }).status, 0);
  git(source, "restore", "skills/scope/SKILL.md");

  released(source, target);
  assert.equal(read(target, "skills/scope/SKILL.md"), CLONE_FILES["skills/scope/SKILL.md"]);

  // An intake counts only for the skill set as it was then.
  write(target, "skills/scope/SKILL.md", "---\nname: scope\n---\nAnother edit.\n");
  assert.equal(myflow(["intake", "--from", target], { cwd: source }).status, 0);
  git(source, "restore", "skills/scope/SKILL.md");
  write(target, "skills/scope/SKILL.md", "---\nname: scope\n---\nAnother edit, changed again after intake.\n");
  const refused = myflow(["release", "--to", target], { cwd: source });
  assert.equal(refused.status, 1);
  assert.deepEqual(refused.json.edits, [{ path: "skills/scope/SKILL.md", change: "changed" }]);
});

test("--base bootstraps a skill set that has no manifest", () => {
  const source = clone();
  const base = git(source, "rev-parse", "HEAD");
  // A skill set made by hand from the base commit, before release existed:
  // no manifest, a test file, and one team edit.
  const target = skillSet();
  cpSync(join(source, "skills"), join(target, "skills"), { recursive: true });
  cpSync(join(source, "skillset/README.md"), join(target, "README.md"));
  write(target, "skills/scope/SKILL.md", "---\nname: scope\n---\nScope, edited by the team.\n");
  write(source, "skills/myflow/SKILL.md", "---\nname: myflow\n---\nRoute, changed in the repository.\n");
  commit(source);

  // Without a manifest, and a skill set that differs from the release, both refuse.
  const before = snapshot(target);
  const release = myflow(["release", "--to", target], { cwd: source });
  assert.equal(release.status, 1);
  assert.match(release.json.error.message, /no release manifest/);
  assert.match(release.json.error.message, /myflow intake --from .* --base <commit>/);
  const intake = myflow(["intake", "--from", target], { cwd: source });
  assert.equal(intake.status, 1);
  assert.match(intake.json.error.message, /--base/);
  assert.deepEqual(snapshot(target), before);

  const bootstrap = myflow(["intake", "--from", target, "--base", base], { cwd: source });
  assert.equal(bootstrap.status, 0, bootstrap.stdout + bootstrap.stderr);
  assert.equal(bootstrap.json.baseSource, "--base");
  assert.deepEqual(bootstrap.json.taken, [{ path: "skills/scope/SKILL.md", change: "changed" }]);
  assert.deepEqual(bootstrap.json.ignored, ["skills/scope/scripts/work.test.mjs"]);
  commit(source, "take in skill set edits");

  const result = released(source, target);
  assert.equal(read(target, "skills/scope/SKILL.md"), "---\nname: scope\n---\nScope, edited by the team.\n");
  assert.equal(read(target, "skills/myflow/SKILL.md"), "---\nname: myflow\n---\nRoute, changed in the repository.\n");
  // The hand-copied test file is not released and not deleted.
  assert.ok(existsSync(join(target, "skills/scope/scripts/work.test.mjs")));
  assert.deepEqual(result.json.deleted, []);
  assert.deepEqual(Object.keys(manifest(target).files).sort(), RELEASED_PATHS);
  assert.equal(read(target, "skillset.json"), "{\"name\":\"myflow\"}\n");

  // With a manifest, --base must agree with it.
  const disagree = myflow(["intake", "--from", target, "--base", base], { cwd: source });
  assert.equal(disagree.status, 2);
});

test("a skill set with no manifest that already matches the release may be released into", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);
  unlinkSync(join(target, "skills/myflow/release.json"));
  released(source, target);
  assert.equal(manifest(target).commit, git(source, "rev-parse", "HEAD"));
});

test("a dirty tree makes release and intake refuse", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);
  write(target, "skills/scope/SKILL.md", "---\nname: scope\n---\nScope, edited by the team.\n");
  const before = snapshot(target);

  write(source, "skills/scope/SKILL.md", "uncommitted\n");
  for (const command of [["release", "--to", target], ["intake", "--from", target]]) {
    const result = myflow(command, { cwd: source });
    assert.equal(result.status, 1, command[0]);
    assert.match(result.json.error.message, /clean/, command[0]);
  }
  assert.equal(read(source, "skills/scope/SKILL.md"), "uncommitted\n");

  git(source, "checkout", "--", "skills/scope/SKILL.md");
  write(source, "skills/scope/untracked.md", "new\n");
  assert.equal(myflow(["release", "--to", target], { cwd: source }).status, 1);
  assert.equal(myflow(["intake", "--from", target], { cwd: source }).status, 1);
  assert.deepEqual(snapshot(target), before);
});

test("release refuses a folder that is not a MyFlow clone, and usage errors exit 2", () => {
  const other = folder("other");
  git(other, "init", "--quiet", "-b", "main");
  write(other, "README.md", "x\n");
  commit(other);
  const target = skillSet();
  const result = myflow(["release", "--to", target], { cwd: other });
  assert.equal(result.status, 1);
  assert.match(result.json.error.message, /MyFlow clone/);

  assert.equal(myflow(["release"]).status, 2);
  assert.equal(myflow(["intake"]).status, 2);
  assert.equal(myflow(["skillset"]).status, 2);
  assert.equal(myflow(["skillset", "status", "--bogus"]).status, 2);
  const usage = myflow(["bogus"]);
  for (const group of ["release", "intake", "skillset"]) assert.match(usage.stderr, new RegExp(`^  ${group}\\b`, "m"));
});

// CR-001: a release writes and deletes only inside the skill set. Links in the
// skill set are reported as edits and never read, written or deleted through.

/** A folder outside the skill set that a link points at, with a snapshot to compare. */
function victim() {
  const root = folder("victim");
  write(root, "precious.txt", "precious\n");
  write(root, "SKILL.md", "not a skill; someone's file\n");
  return root;
}

test("a file link in the skill set is never written through", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);
  const outside = victim();
  const before = snapshot(outside);
  unlinkSync(join(target, "skills/scope/SKILL.md"));
  symlinkSync(join(outside, "SKILL.md"), join(target, "skills/scope/SKILL.md"));

  // The link is an edit, and intake does not read through it.
  const status = myflow(["skillset", "status", "--from", target]);
  assert.equal(status.status, 0, status.stdout + status.stderr);
  assert.deepEqual(status.json.edits, [{ path: "skills/scope/SKILL.md", change: "changed" }]);
  const intake = myflow(["intake", "--from", target], { cwd: source });
  assert.equal(intake.status, 0, intake.stdout + intake.stderr);
  assert.equal(read(source, "skills/scope/SKILL.md"), CLONE_FILES["skills/scope/SKILL.md"]);
  assert.deepEqual(intake.json.conflicted.map(({ path }) => path), ["skills/scope/SKILL.md"]);
  assert.equal(git(source, "status", "--short"), "");

  const result = myflow(["release", "--to", target], { cwd: source });
  assert.equal(result.status, 1, result.stdout);
  assert.equal(result.json.error.code, "NOT_REGULAR");
  assert.deepEqual(snapshot(outside), before);
  assert.equal(readFileSync(join(outside, "SKILL.md"), "utf8"), "not a skill; someone's file\n");
});

test("a skills folder link in the skill set is never written or deleted through", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);
  const outside = victim();
  cpSync(join(target, "skills"), outside, { recursive: true });
  rmSync(join(target, "skills"), { recursive: true });
  symlinkSync(outside, join(target, "skills"));
  const before = snapshot(outside);

  const intake = myflow(["intake", "--from", target], { cwd: source });
  assert.equal(intake.status, 0, intake.stdout + intake.stderr);
  assert.equal(git(source, "status", "--short"), "");
  write(source, "skills/scope/SKILL.md", "---\nname: scope\n---\nChanged.\n");
  git(source, "rm", "--quiet", "-r", "skills/scope/old");
  commit(source);
  const result = myflow(["release", "--to", target], { cwd: source });
  assert.equal(result.status, 1, result.stdout);
  assert.equal(result.json.error.code, "NOT_REGULAR");
  assert.deepEqual(snapshot(outside), before);
  assert.ok(existsSync(join(outside, "precious.txt")));
});

test("a nested folder link in the skill set is reported, not followed", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);
  const outside = victim();
  rmSync(join(target, "skills/scope/old"), { recursive: true });
  symlinkSync(outside, join(target, "skills/scope/old"));
  const before = snapshot(outside);

  const status = myflow(["skillset", "status", "--from", target]);
  assert.equal(status.status, 0, status.stdout + status.stderr);
  assert.deepEqual(status.json.edits, [
    { path: "skills/scope/old", change: "added" },
    { path: "skills/scope/old/notes.md", change: "removed" },
  ]);
  const intake = myflow(["intake", "--from", target], { cwd: source });
  assert.equal(intake.status, 0, intake.stdout + intake.stderr);
  assert.equal(git(source, "status", "--short"), "");
  const result = myflow(["release", "--to", target], { cwd: source });
  assert.equal(result.status, 1, result.stdout);
  assert.equal(result.json.error.code, "NOT_REGULAR");
  assert.deepEqual(snapshot(outside), before);
});

test("a release from a clone behind the skill set's release warns and goes ahead", () => {
  const source = clone();
  const first = git(source, "rev-parse", "HEAD");
  write(source, "skills/scope/SKILL.md", "---\nname: scope\n---\nNewer.\n");
  commit(source);
  const target = skillSet();
  released(source, target);

  git(source, "checkout", "--quiet", "-b", "stale", first);
  const result = released(source, target);
  assert.equal(result.json.basis, "manifest");
  assert.equal(result.json.warnings.length, 1);
  assert.match(result.json.warnings[0], /is not an ancestor of this clone's HEAD/);
  assert.match(result.stderr, /warning: /);
  assert.equal(manifest(target).commit, first);
});

test("a tracked link in the clone is never released, and intake never writes through it", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);
  const outside = victim();
  const outsideBefore = snapshot(outside);
  // A reviewed commit replaces a skill file in the clone with a link to a file elsewhere.
  unlinkSync(join(source, "skills/scope/SKILL.md"));
  symlinkSync(join(outside, "SKILL.md"), join(source, "skills/scope/SKILL.md"));
  commit(source, "link a skill file");

  const targetBefore = snapshot(target);
  const result = myflow(["release", "--to", target], { cwd: source });
  assert.equal(result.status, 1, result.stdout);
  assert.equal(result.json.error.code, "NOT_REGULAR");
  assert.match(result.json.error.message, /skills\/scope\/SKILL\.md/);
  assert.deepEqual(snapshot(target), targetBefore);

  write(target, "skills/scope/SKILL.md", "---\nname: scope\n---\nEdited in the skill set.\n");
  const intake = myflow(["intake", "--from", target], { cwd: source });
  assert.equal(intake.status, 1, intake.stdout);
  assert.equal(intake.json.error.code, "NOT_REGULAR");
  assert.deepEqual(snapshot(outside), outsideBefore);
  assert.equal(git(source, "status", "--short"), "");
});

// P3-01: intake writes a path the clone does not track only when nothing is
// already there and its folder is inside the clone. Anything else is reported
// as `conflicted` for that path, and the rest of the intake goes ahead.

test("intake never writes a file the skill set added through an ignored link in the clone", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);
  const outside = victim();
  const outsideBefore = snapshot(outside);
  // The maintainer keeps two ignored links in the clone: a folder link and a file link.
  write(source, ".gitignore", "skills/myflow/release.json\nskills/scope/references\nskills/scope/linked.md\n");
  commit(source, "ignore local links");
  symlinkSync(outside, join(source, "skills/scope/references"));
  symlinkSync(join(outside, "SKILL.md"), join(source, "skills/scope/linked.md"));
  assert.equal(git(source, "status", "--short"), "");

  write(target, "skills/scope/references/new.md", "added by the team\n");
  write(target, "skills/scope/linked.md", "added by the team\n");
  write(target, "skills/scope/SKILL.md", "---\nname: scope\n---\nScope, edited by the team.\n");
  const result = myflow(["intake", "--from", target], { cwd: source });

  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(result.json.conflicted.map(({ path }) => path), ["skills/scope/linked.md", "skills/scope/references/new.md"]);
  assert.deepEqual(result.json.taken, [{ path: "skills/scope/SKILL.md", change: "changed" }]);
  assert.deepEqual(snapshot(outside), outsideBefore);
  assert.equal(existsSync(join(outside, "new.md")), false);
  assert.equal(read(source, "skills/scope/SKILL.md"), read(target, "skills/scope/SKILL.md"));
});

test("intake never writes a file deleted in the clone and changed in the skill set through an ignored link", () => {
  const source = clone();
  const target = skillSet();
  released(source, target);
  const outside = victim();
  const outsideBefore = snapshot(outside);
  git(source, "rm", "--quiet", "-r", "skills/scope/old", "skills/scope/scripts/work.mjs");
  write(source, ".gitignore", "skills/myflow/release.json\nskills/scope/old\nskills/scope/scripts/work.mjs\n");
  commit(source, "drop old notes, ignore local links");
  symlinkSync(outside, join(source, "skills/scope/old"));
  write(source, "skills/scope/scripts/work.mjs", "// the maintainer's own ignored copy\n");
  assert.equal(git(source, "status", "--short"), "");

  write(target, "skills/scope/old/notes.md", "notes, edited by the team\n");
  write(target, "skills/scope/scripts/work.mjs", SCRIPT.replace("one = 1", "one = 100"));
  const result = myflow(["intake", "--from", target], { cwd: source });

  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(result.json.conflicted.map(({ path }) => path), ["skills/scope/old/notes.md", "skills/scope/scripts/work.mjs"]);
  for (const { reason } of result.json.conflicted) assert.match(reason, /not written/);
  assert.deepEqual(snapshot(outside), outsideBefore);
  assert.equal(existsSync(join(outside, "notes.md")), false);
  assert.equal(read(source, "skills/scope/scripts/work.mjs"), "// the maintainer's own ignored copy\n");
});
