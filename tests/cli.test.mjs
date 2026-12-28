import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { run } from "../skills/myflow/scripts/cli.mjs";
import { nodeVersionProblem } from "../skills/myflow/scripts/lib/runtime.mjs";
import { resolveVersion } from "../skills/myflow/scripts/lib/version.mjs";

// `cli.mjs` is the one entry point for MyFlow's shared scripts. Each command
// group must give exactly what the script it routes to gives for the same
// arguments: the same stdout, stderr and exit code.

const scripts = new URL("../skills/myflow/scripts/", import.meta.url).pathname;
const cli = join(scripts, "cli.mjs");
const direct = {
  map: join(scripts, "resolve-repository-map.mjs"),
  stage: join(scripts, "stage-boundary.mjs"),
  journal: join(scripts, "lifecycle-journal.mjs"),
};

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "myflow-cli-")));
after(() => rmSync(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

// No run may read or write the developer's real `~/.myflow`, Git identity or
// agent session.
const home = join(scratch, "home");
mkdirSync(home);
writeFileSync(join(scratch, "gitconfig"), "[gc]\n\tauto = 0\n");
const environment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) =>
    !name.startsWith("MYFLOW_") && !name.startsWith("GIT_") && !name.startsWith("CLAUDE") && !name.startsWith("CODEX")),
);
Object.assign(environment, {
  HOME: home,
  USERPROFILE: home,
  CODEX_HOME: join(home, ".codex"),
  MYFLOW_HOME: join(home, ".myflow"),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: join(scratch, "gitconfig"),
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
});

const repo = join(scratch, "project");
mkdirSync(repo);
const git = (...args) => execFileSync("git", args, { cwd: repo, env: environment, stdio: "ignore" });
git("init", "--quiet", "-b", "main");
git("remote", "add", "origin", "https://github.com/acme/widgets.git");
writeFileSync(join(repo, "README.md"), "product\n");
git("add", "README.md");
git("commit", "--quiet", "-m", "initial");

function node(script, args, cwd = repo) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, env: environment, encoding: "utf8", timeout: 60_000 });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function sameAsDirect(group, args) {
  const routed = node(cli, [group, ...args]);
  const expected = node(direct[group], args);
  assert.deepEqual(routed, expected, `myflow ${group} ${args.join(" ")}`);
  return routed;
}

test("map discover and map target match the resolver", () => {
  const discover = sameAsDirect("map", ["discover", "--cwd", repo]);
  assert.equal(discover.status, 0);
  assert.equal(JSON.parse(discover.stdout).storeMode, "home");
  assert.equal(sameAsDirect("map", ["target", "--cwd", repo]).status, 0);
  assert.equal(sameAsDirect("map", ["bogus"]).status, 2);
  assert.equal(sameAsDirect("map", []).status, 2);
});

test("journal matches lifecycle-journal for validation and usage errors", () => {
  const journal = join(scratch, "journal", "events.jsonl");
  mkdirSync(join(scratch, "journal"));
  writeFileSync(journal, "");
  assert.equal(sameAsDirect("journal", []).status, 2);
  const validated = sameAsDirect("journal", ["validate", "--journal", journal]);
  assert.equal(JSON.parse(validated.stdout).valid, true);
  // Found through the store, which follows the path the command started from.
  sameAsDirect("journal", ["validate", "--workstream-id", "cli-journal", "--repository-root", repo]);
  assert.equal(sameAsDirect("journal", ["validate"]).status, 2);
  assert.equal(sameAsDirect("journal", ["no-such-event", "--workstream-id", "x"]).status, 2);
});

test("stage matches stage-boundary for usage errors and for a recorded stage entry", () => {
  assert.equal(sameAsDirect("stage", []).status, 2);
  assert.equal(sameAsDirect("stage", ["enter", "--bogus", "x"]).status, 2);

  // Two identical projects, one entered through each command. The receipts
  // match once each project's own folder is written as <root>.
  const enter = (root, script, prefix) => {
    const project = join(root, "project");
    const userHome = join(root, "home");
    mkdirSync(project, { recursive: true });
    const env = { ...environment, HOME: userHome, USERPROFILE: userHome, MYFLOW_HOME: join(userHome, ".myflow") };
    const inProject = (...args) => execFileSync("git", args, { cwd: project, env, stdio: "ignore" });
    inProject("init", "--quiet", "-b", "main");
    inProject("remote", "add", "origin", "https://github.com/acme/widgets.git");
    const workstream = join(userHome, ".myflow", "repositories", "github.com", "acme", "widgets", "workstreams", "cli-demo");
    mkdirSync(workstream, { recursive: true });
    writeFileSync(join(workstream, "workstream.md"), "# CLI demo\n");
    const result = spawnSync(process.execPath, [script, ...prefix, "enter", "--stage", "Scope", "--activity", "scope",
      "--workstream", "cli-demo", "--repository-root", project], { cwd: project, env, encoding: "utf8", timeout: 60_000 });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout.replaceAll(root, "<root>"));
  };
  const viaCli = enter(join(scratch, "stage-cli"), cli, ["stage"]);
  const viaScript = enter(join(scratch, "stage-direct"), direct.stage, []);
  assert.ok(viaCli.events.length > 0);
  assert.ok(!("sync" in viaCli), "a stage receipt carries no sync");
  assert.deepEqual(viaCli, viaScript);
});

test("artifacts keeps init, import and status, and its usage", () => {
  const status = node(cli, ["artifacts", "status", "--cwd", repo]);
  assert.equal(status.status, 0, status.stderr);
  assert.equal(JSON.parse(status.stdout).ok, true);
  const usage = node(cli, ["artifacts", "bogus"]);
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /^usage: myflow artifacts <command>/);
  assert.match(usage.stderr, /init \[--location home\|checkout\]\n/);
  assert.doesNotMatch(usage.stderr, /sync|pull|remote/);
  assert.match(node(cli, []).stderr, /artifacts <init\|import\|status>/);
});

test("artifacts sync, pull, --remote and --no-remote exit 2 and say sync was removed", () => {
  for (const args of [
    ["sync", "--workstream", "alpha"],
    ["sync", "--all"],
    ["pull"],
    ["init", "--remote", "git@example.com:me/artifacts.git"],
    ["init", "--location", "home", "--no-remote"],
  ]) {
    const result = node(cli, ["artifacts", ...args, "--cwd", repo]);
    assert.equal(result.status, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "artifact sync was removed from MyFlow; sync the MyFlow home with your own tool\n");
  }
});

test("artifacts and stage run no Git against the MyFlow home and reach no remote", () => {
  // A `git` first on the PATH records each call, then runs the real Git. The
  // repository's identity still needs Git; nothing else may call it.
  const root = join(scratch, "no-git");
  const tools = join(root, "tools");
  const log = join(root, "git-calls.log");
  const userHome = join(root, "home");
  const myflowHome = join(userHome, ".myflow");
  const project = join(root, "project");
  mkdirSync(tools, { recursive: true });
  mkdirSync(project);
  const realGit = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
  writeFileSync(join(tools, "git"), `#!/bin/sh\nprintf '%s\\t%s\\n' "$(pwd -P)" "$*" >> '${log}'\nexec '${realGit}' "$@"\n`, { mode: 0o755 });
  const env = { ...environment, HOME: userHome, USERPROFILE: userHome, MYFLOW_HOME: myflowHome };
  const inProject = (...args) => execFileSync(realGit, args, { cwd: project, env, stdio: "ignore" });
  inProject("init", "--quiet", "-b", "main");
  inProject("remote", "add", "origin", "https://github.com/acme/widgets.git");
  const checkoutWorkstream = join(project, ".myflow", "workstreams", "moved");
  mkdirSync(checkoutWorkstream, { recursive: true });
  writeFileSync(join(checkoutWorkstream, "workstream.md"), "# Moved\n");
  writeFileSync(log, "");

  const recorded = { ...env, PATH: `${tools}:${env.PATH}` };
  const myflow = (...args) => {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd: project, env: recorded, encoding: "utf8", timeout: 60_000 });
    assert.equal(result.status, 0, `myflow ${args.join(" ")}: ${result.stdout}${result.stderr}`);
    return JSON.parse(result.stdout);
  };
  myflow("artifacts", "init", "--location", "home", "--cwd", project);
  assert.equal(myflow("artifacts", "import", "--cwd", project).results[0].status, "imported");
  assert.equal(myflow("artifacts", "status", "--cwd", project).storeMode, "home");
  const workstream = join(myflowHome, "repositories", "github.com", "acme", "widgets", "workstreams", "moved");
  mkdirSync(join(workstream, "scope"), { recursive: true });
  writeFileSync(join(workstream, "scope", "alignment.md"), "# Alignment\n");
  const boundary = ["--stage", "Scope", "--activity", "scope", "--workstream", "moved", "--repository-root", project];
  for (const receipt of [
    myflow("stage", "enter", ...boundary),
    myflow("stage", "accept", ...boundary, "--artifact", "scope/alignment.md"),
    myflow("stage", "exit", ...boundary),
  ]) assert.ok(!("sync" in receipt), "a stage receipt carries no sync");

  const calls = readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => {
    const [cwd, args] = line.split("\t");
    return { cwd, args };
  });
  assert.ok(calls.length > 0, "the recording git was on the PATH");
  for (const call of calls) {
    assert.ok(!call.cwd.startsWith(myflowHome) && !call.args.includes(myflowHome), `Git ran against the MyFlow home: ${JSON.stringify(call)}`);
    assert.match(call.args, /^(rev-parse|config --get remote\.origin\.url)\b/, `only repository identity may call Git: ${JSON.stringify(call)}`);
  }
  assert.equal(existsSync(join(myflowHome, ".git")), false);
});

test("version prints what lib/version.mjs resolves", () => {
  const version = node(cli, ["version"]);
  assert.equal(version.status, 0, version.stderr);
  assert.deepEqual(JSON.parse(version.stdout), resolveVersion());
  assert.equal(node(cli, ["version", "extra"]).status, 2);
});

test("a copy of the scripts inside a repository still selects the checkout store", () => {
  // Store mode follows the path `cli.mjs` was started from, as each script's does.
  const installed = join(repo, ".agents", "skills", "myflow", "scripts");
  cpSync(scripts, installed, { recursive: true });
  const routed = node(join(installed, "cli.mjs"), ["map", "discover", "--cwd", repo]);
  const expected = node(join(installed, "resolve-repository-map.mjs"), ["discover", "--cwd", repo]);
  assert.deepEqual(routed, expected);
  assert.equal(JSON.parse(routed.stdout).storeMode, "checkout");
  rmSync(join(repo, ".agents"), { recursive: true, force: true });
});

test("an unknown command, or none, prints usage naming every group and exits 2", () => {
  for (const args of [["bogus"], []]) {
    const result = node(cli, args);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    for (const group of ["map", "stage", "journal", "artifacts", "version", "setup", "doctor"]) {
      assert.match(result.stderr, new RegExp(`^  ${group}\\b`, "m"), `usage lists ${group}`);
    }
  }
  const help = node(cli, ["--help"]);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^usage: myflow <command>/);
});

test("the Node check accepts 24 and later and refuses anything older", () => {
  assert.equal(nodeVersionProblem("24.0.0"), null);
  assert.equal(nodeVersionProblem("v25.2.1"), null);
  assert.equal(nodeVersionProblem(process.versions.node), null);
  for (const old of ["22.12.0", "v23.11.1", "18.0.0", "nonsense"]) {
    assert.match(nodeVersionProblem(old), /Node\.js 24 or later/);
  }
  assert.match(nodeVersionProblem("22.12.0"), /22\.12\.0/);
});

test("below Node 24 the CLI prints the problem, runs nothing and exits 1", async () => {
  let stdout = "";
  let stderr = "";
  const io = { stdout: { write: (text) => { stdout += text; } }, stderr: { write: (text) => { stderr += text; } } };
  assert.equal(await run(["version"], { nodeVersion: "22.12.0", ...io }), 1);
  assert.equal(stdout, "");
  assert.match(stderr, /Node\.js 24 or later.*22\.12\.0/s);

  stderr = "";
  assert.equal(await run(["version"], { nodeVersion: "24.1.0", ...io }), 0);
  assert.equal(stderr, "");
  assert.deepEqual(JSON.parse(stdout), resolveVersion());
});
