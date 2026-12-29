import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";

import { doctor } from "../skills/myflow/scripts/lib/doctor.mjs";
import { RELEASE_MANIFEST_PATH, releaseFileDigests } from "../skills/myflow/scripts/lib/version.mjs";
import { createMachine } from "./support/machine-fixture.mjs";

// `myflow doctor` prints one report of checks, each with an id, a status, a
// detail and a fix, and exits 1 when any check fails. Every case runs against
// a temporary home folder and a PATH that holds only `node` and `git`.

const STATUSES = new Set(["ok", "warn", "fail", "unknown"]);
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

const machines = [];
after(() => machines.forEach((machine) => machine.remove()));

/**
 * A machine that is ready: setup has run, the bin folder is on the PATH,
 * Claude Code may reach the MyFlow home, the skill set carries a release
 * manifest, and the repository has a map.
 */
function readyMachine() {
  const m = createMachine("myflow-doctor-");
  machines.push(m);
  const setup = m.myflow(["setup"]);
  assert.equal(setup.status, 0, setup.stdout + setup.stderr);
  m.bin = join(m.home, ".local", "bin");
  m.env.PATH = `${m.bin}:${m.tools}`;
  writeFileSync(join(m.home, ".claude", "settings.json"), JSON.stringify({
    permissions: { additionalDirectories: ["~/.myflow"] },
  }));
  writeFileSync(join(m.skillSet, RELEASE_MANIFEST_PATH), JSON.stringify({
    schemaVersion: "myflow-release/v1",
    version: "4.0.1",
    commit: COMMIT,
    releasedAt: "2026-12-22T00:00:00Z",
    files: releaseFileDigests(m.skillSet),
  }));
  m.project = m.repository();
  const mapFolder = join(m.home, ".myflow", "repositories", "github.com", "acme", "project");
  mkdirSync(mapFolder, { recursive: true });
  writeFileSync(join(mapFolder, "repository-map.md"), "# map\n");
  return m;
}

function check(m, id, options = {}) {
  return run(m, options).then((report) => {
    const found = report.checks.find((entry) => entry.id === id);
    assert.ok(found, `doctor reports ${id}: ${JSON.stringify(report.checks.map((entry) => entry.id))}`);
    return found;
  });
}

function run(m, { nodeVersion, cwd = m.project, root = m.skillSet } = {}) {
  return doctor({ root, cwd, env: m.env, ...(nodeVersion ? { nodeVersion } : {}) });
}

function assertProblem(found, status, detail) {
  assert.equal(found.status, status, JSON.stringify(found));
  assert.ok(typeof found.fix === "string" && found.fix.length > 0, `${found.id} gives a fix`);
  if (detail) assert.match(found.detail, detail);
}

test("a ready machine passes every check and doctor exits 0", async () => {
  const m = readyMachine();
  const report = await run(m);
  for (const entry of report.checks) {
    assert.deepEqual(Object.keys(entry).sort(), ["detail", "fix", "id", "status"]);
    assert.ok(STATUSES.has(entry.status), entry.status);
    assert.ok(entry.detail.length > 0, `${entry.id} explains itself`);
    assert.ok(["ok", "unknown"].includes(entry.status), JSON.stringify(entry));
  }
  assert.equal(report.ok, true);

  // Through the wrapper on the PATH, as a person runs it.
  const result = spawnSync("myflow", ["doctor", "--cwd", m.project], { cwd: m.scratch, env: m.env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const printed = JSON.parse(result.stdout);
  assert.equal(printed.ok, true);
  assert.deepEqual(printed.checks.map(({ id }) => id), report.checks.map(({ id }) => id));
});

test("an old Node fails the runtime check", async () => {
  const m = readyMachine();
  const report = await run(m, { nodeVersion: "22.12.0" });
  assertProblem(report.checks.find(({ id }) => id === "runtime.node"), "fail", /22\.12\.0/);
  assert.equal(report.ok, false);
});

test("a missing link fails the links check for that agent folder", async () => {
  const m = readyMachine();
  rmSync(join(m.home, ".claude", "skills", "scope"));
  assertProblem(await check(m, "links.claude"), "fail", /scope/);
});

test("a foreign link fails the links check", async () => {
  const m = readyMachine();
  const link = join(m.home, ".agents", "skills", "plan");
  rmSync(link);
  const elsewhere = join(m.scratch, "elsewhere", "plan");
  mkdirSync(elsewhere, { recursive: true });
  symlinkSync(elsewhere, link);
  assertProblem(await check(m, "links.agents"), "fail", /plan/);
});

test("a stale link warns", async () => {
  const m = readyMachine();
  symlinkSync(join(m.skillSet, "skills", "retired"), join(m.home, ".agents", "skills", "retired"));
  assertProblem(await check(m, "links.agents"), "warn", /retired/);
});

test("a missing wrapper fails the wrapper check", async () => {
  const m = readyMachine();
  rmSync(join(m.bin, "myflow"));
  const report = await run(m);
  const wrapper = report.checks.find(({ id }) => id === "command.wrapper");
  assertProblem(wrapper, "fail");
  assert.match(wrapper.fix, /setup/);
  assert.equal(report.ok, false);
});

test("a wrapper for another skill set fails the wrapper check", async () => {
  const m = readyMachine();
  writeFileSync(join(m.bin, "myflow"),
    "#!/bin/sh\n# myflow-setup-wrapper\nexec node \"/old/skills/myflow/scripts/cli.mjs\" \"$@\"\n", { mode: 0o755 });
  assertProblem(await check(m, "command.wrapper"), "fail", /\/old\/skills/);
});

test("a bin folder that is not on the PATH fails the PATH check with the profile line", async () => {
  const m = readyMachine();
  m.env.PATH = m.tools;
  const found = await check(m, "command.path");
  assertProblem(found, "fail");
  assert.match(found.fix, /export PATH="\$HOME\/\.local\/bin:\$PATH"/);
  assert.match(found.fix, /\.bashrc/);
});

test("a Claude Code plugin install and a Pi package are reported as duplicates", async () => {
  const m = readyMachine();
  mkdirSync(join(m.home, ".claude", "plugins"), { recursive: true });
  writeFileSync(join(m.home, ".claude", "plugins", "installed_plugins.json"), JSON.stringify({
    version: 2,
    plugins: { "myflow@myflow": [{ scope: "user", version: "4.0.1" }], "other@market": [] },
  }));
  mkdirSync(join(m.home, ".pi", "agent"), { recursive: true });
  writeFileSync(join(m.home, ".pi", "agent", "settings.json"), JSON.stringify({
    packages: ["npm:pi-vim@0.16.0", "git:github.com/acme/myflow@20880e4"],
  }));
  const report = await run(m);
  assertProblem(report.checks.find(({ id }) => id === "installs.claude"), "warn", /myflow@myflow/);
  assertProblem(report.checks.find(({ id }) => id === "installs.pi"), "warn", /acme\/myflow/);
});

test("a missing configuration fails the configuration check", async () => {
  const m = readyMachine();
  rmSync(join(m.home, ".myflow", "config", "myflow.json"));
  assertProblem(await check(m, "config.file"), "fail");
});

test("a stored artifacts.remote warns under config.file and doctor still runs", async () => {
  const m = readyMachine();
  const configPath = join(m.home, ".myflow", "config", "myflow.json");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  config.artifacts = { location: "home", remote: "git@example.com:me/artifacts.git" };
  writeFileSync(configPath, JSON.stringify(config));

  const report = await run(m);
  assert.equal(report.ok, true, JSON.stringify(report.checks.filter(({ status }) => status === "fail")));
  const found = report.checks.find(({ id }) => id === "config.file");
  assertProblem(found, "warn", /artifacts\.remote .* is no longer used; MyFlow does not sync/);
  assert.match(found.fix, /Remove artifacts\.remote/);
  assert.equal(report.checks.find(({ id }) => id === "store.writable").status, "ok");

  const result = spawnSync("myflow", ["doctor", "--cwd", m.project], { cwd: m.scratch, env: m.env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stdout + result.stderr);

  config.artifacts.remote = "none";
  writeFileSync(configPath, JSON.stringify(config));
  assert.equal((await check(m, "config.file")).status, "ok", "the old \"none\" value is not a remote");
});

test("missing Claude Code access to the MyFlow home warns", async () => {
  const m = readyMachine();
  rmSync(join(m.home, ".claude", "settings.json"));
  const found = await check(m, "access.claude");
  assertProblem(found, "warn");
  assert.match(found.fix, /additionalDirectories/);
});

test("Codex access is read from CODEX_HOME/config.toml", async () => {
  const m = readyMachine();
  const codex = join(m.scratch, "codex-home");
  mkdirSync(codex);
  m.env.CODEX_HOME = codex;
  const sandboxed = await check(m, "access.codex");
  assertProblem(sandboxed, "warn");
  assert.doesNotMatch(sandboxed.detail, /sync/);
  writeFileSync(join(codex, "config.toml"), [
    'sandbox_mode = "workspace-write"',
    "",
    "[sandbox_workspace_write]",
    `writable_roots = ["${join(m.home, ".myflow")}"]`,
    "network_access = true",
    "",
  ].join("\n"));
  assert.equal((await check(m, "access.codex")).status, "ok");
  writeFileSync(join(codex, "config.toml"), "[sandbox_workspace_write]\nwritable_roots = ROOTS\n");
  assert.equal((await check(m, "access.codex")).status, "unknown");
});

test("Codex access depends only on a writable MyFlow home, not on network_access", async () => {
  const m = readyMachine();
  const codex = join(m.scratch, "codex-home");
  mkdirSync(codex);
  m.env.CODEX_HOME = codex;
  writeFileSync(join(codex, "config.toml"), [
    "[sandbox_workspace_write]",
    `writable_roots = ["${join(m.home, ".myflow")}"]`,
    "network_access = false",
    "",
  ].join("\n"));
  const granted = await check(m, "access.codex");
  assert.equal(granted.status, "ok");
  assert.doesNotMatch(granted.detail, /network/);

  writeFileSync(join(codex, "config.toml"), "[sandbox_workspace_write]\nnetwork_access = true\n");
  const missing = await check(m, "access.codex");
  assertProblem(missing, "warn");
  assert.match(missing.detail, /writable_roots does not include/);
  assert.doesNotMatch(missing.detail, /network/);
  assert.doesNotMatch(missing.fix, /network_access/);
});

test("Codex access to a linked MyFlow home asks for the real path", async () => {
  const m = readyMachine();
  const codex = join(m.scratch, "codex-home");
  mkdirSync(codex);
  m.env.CODEX_HOME = codex;
  const link = join(m.home, ".myflow");
  const real = join(m.home, "synced", "myflow");
  mkdirSync(join(m.home, "synced"));
  renameSync(link, real);
  symlinkSync(real, link);
  const configure = (...roots) => writeFileSync(join(codex, "config.toml"),
    `[sandbox_workspace_write]\nwritable_roots = ${JSON.stringify(roots)}\n`);

  // No setting yet: the fix names the folder Codex accepts, never the link.
  const missing = await check(m, "access.codex");
  assertProblem(missing, "warn", /does not include ~\/synced\/myflow/);
  assert.ok(missing.fix.includes(`["${real}"]`), missing.fix);

  // Codex's sandbox does not start with a linked root, even beside the real one.
  for (const roots of [[link], [real, link], [join(link, "..", ".myflow")]]) {
    configure(...roots);
    const linked = await check(m, "access.codex");
    assertProblem(linked, "warn", /through a link/);
    assert.ok(linked.fix.includes(`"${real}"`), linked.fix);
  }

  for (const root of [real, join(m.home, "synced")]) {
    configure(root);
    assert.equal((await check(m, "access.codex")).status, "ok", root);
  }
});

test("an edited release warns and names intake", async () => {
  const m = readyMachine();
  writeFileSync(join(m.skillSet, "skills", "scope", "SKILL.md"), "edited\n");
  const found = await check(m, "version");
  assertProblem(found, "warn");
  assert.match(found.detail, new RegExp(`edited since release ${COMMIT.slice(0, 12)}.*\\(1 file\\)`));
  assert.match(found.fix, /myflow intake/);
});

test("a repository with no map warns, and a folder outside any repository skips the map check", async () => {
  const m = readyMachine();
  const bare = m.repository("unmapped");
  assertProblem(await check(m, "repository.map", { cwd: bare }), "warn");
  assert.equal((await check(m, "repository.map", { cwd: m.home })).status, "ok");
});

test("the CLI exits 1 when a check fails and rejects unknown arguments", () => {
  const m = readyMachine();
  rmSync(join(m.home, ".claude", "skills", "scope"));
  const result = m.myflow(["doctor", "--cwd", m.project]);
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).ok, false);
  assert.equal(m.myflow(["doctor", "--bogus"]).status, 2);
});

test("a dangling or folder link in the skill set does not stop doctor or version", async () => {
  const m = readyMachine();
  symlinkSync(join(m.scratch, "missing"), join(m.skillSet, "skills", "scope", "dangling.md"));
  symlinkSync(m.scratch, join(m.skillSet, "skills", "scope", "folder"));
  const found = await check(m, "version");
  assertProblem(found, "warn", /dangling\.md \(added\)/);
  // Intake cannot take a link in, so the fix says to remove it.
  assert.match(found.fix, /[Rr]emove .*skills\/scope\/dangling\.md/);
  assert.doesNotMatch(found.fix, /runs `myflow intake`/);
  const version = m.myflow(["version"]);
  assert.equal(version.status, 0, version.stderr);
  assert.equal(JSON.parse(version.stdout).edited, true);
});

const PLUGIN_ID = "myflow@myflow";

/** A Claude Code plugin install of MyFlow: a package folder in the plugin cache, and its entry. */
function pluginMachine(version = "4.0.1") {
  const m = createMachine("myflow-doctor-plugin-");
  machines.push(m);
  m.plugin = (pluginVersion) => {
    const root = join(m.home, ".claude", "plugins", "cache", "myflow", "myflow", pluginVersion);
    cpSync(join(m.skillSet, "skills"), join(root, "skills"), { recursive: true });
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "myflow", version: pluginVersion }));
    writeFileSync(join(root, "README.md"), "# MyFlow\n");
    writeFileSync(join(m.home, ".claude", "plugins", "installed_plugins.json"), JSON.stringify({
      version: 2,
      plugins: { [PLUGIN_ID]: [{ scope: "user", version: pluginVersion, installPath: root }] },
    }));
    return root;
  };
  mkdirSync(join(m.home, ".claude", "plugins"), { recursive: true });
  m.pluginRoot = m.plugin(version);
  m.bin = join(m.home, ".local", "bin");
  m.env.PATH = `${m.bin}:${m.tools}`;
  writeFileSync(join(m.home, ".claude", "settings.json"), JSON.stringify({
    permissions: { additionalDirectories: ["~/.myflow"] },
  }));
  m.project = m.repository();
  const mapFolder = join(m.home, ".myflow", "repositories", "github.com", "acme", "project");
  mkdirSync(mapFolder, { recursive: true });
  writeFileSync(join(mapFolder, "repository-map.md"), "# map\n");
  m.setupFrom = (root, args = []) => spawnSync(process.execPath, [join(root, "skills", "myflow", "scripts", "cli.mjs"), "setup", ...args], {
    cwd: m.scratch, env: m.env, encoding: "utf8",
  });
  return m;
}

test("a wrapper-only setup from a plugin passes doctor with no duplicate warning", async () => {
  const m = pluginMachine();
  const setup = m.setupFrom(m.pluginRoot, ["--no-links"]);
  assert.equal(setup.status, 0, setup.stdout + setup.stderr);
  const report = await doctor({ root: m.pluginRoot, cwd: m.project, env: m.env });
  for (const entry of report.checks) assert.ok(["ok", "unknown"].includes(entry.status), JSON.stringify(entry));
  assert.equal(report.ok, true);
  assert.match(report.checks.find(({ id }) => id === "links.claude").detail, /plugin|no links/i);

  const result = spawnSync("myflow", ["doctor", "--cwd", m.project], { cwd: m.scratch, env: m.env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test("links beside a plugin warn once, and the fix removes the links rather than the plugin", async () => {
  const m = pluginMachine();
  const setup = m.setupFrom(m.pluginRoot);
  assert.equal(setup.status, 0, setup.stdout + setup.stderr);
  const found = await check(m, "installs.claude", { root: m.pluginRoot });
  assertProblem(found, "warn", /myflow@myflow/);
  assert.match(found.fix, /remove the (MyFlow )?links/i);
  assert.doesNotMatch(found.fix, /uninstall/i);
});

test("an unrelated skill with a MyFlow skill's name does not fail a plugin user's links check", async () => {
  const m = pluginMachine();
  mkdirSync(join(m.home, ".claude", "skills", "commit"), { recursive: true });
  writeFileSync(join(m.home, ".claude", "skills", "commit", "SKILL.md"), "someone else's commit skill\n");
  const found = await check(m, "links.claude", { root: m.pluginRoot });
  assert.equal(found.status, "ok", JSON.stringify(found));
});

test("with --no-links and no plugin or package for an agent folder, the links check is unknown", async () => {
  const m = createMachine("myflow-doctor-nolinks-");
  machines.push(m);
  mkdirSync(join(m.home, ".claude"));
  const setup = m.myflow(["setup", "--no-links"]);
  assert.equal(setup.status, 0, setup.stdout + setup.stderr);
  const found = await check(m, "links.claude", { root: m.skillSet, cwd: m.scratch });
  assert.equal(found.status, "unknown", JSON.stringify(found));
  // The fix links only this agent folder, so it never adds a second copy elsewhere.
  assert.ok(found.fix.includes(`node "${join(m.skillSet, "skills", "myflow", "scripts", "cli.mjs")}" setup --agent claude\``), found.fix);
});

test("a plugin user's unknown links check offers setup for that agent folder only", async () => {
  const m = pluginMachine();
  mkdirSync(join(m.home, ".agents"));
  const setup = m.setupFrom(m.pluginRoot, ["--no-links"]);
  assert.equal(setup.status, 0, setup.stdout + setup.stderr);
  const report = await run(m, { root: m.pluginRoot });
  assert.equal(report.checks.find(({ id }) => id === "links.claude").status, "ok");
  const found = report.checks.find(({ id }) => id === "links.agents");
  assert.equal(found.status, "unknown", JSON.stringify(found));
  assert.ok(found.fix.includes(`node "${join(m.pluginRoot, "skills", "myflow", "scripts", "cli.mjs")}" setup --agent agents\``), found.fix);
});

test("after a plugin update, doctor run from the old version warns and names the new folder", async () => {
  const m = pluginMachine();
  const setup = m.setupFrom(m.pluginRoot, ["--no-links"]);
  assert.equal(setup.status, 0, setup.stdout + setup.stderr);
  const newer = m.plugin("4.0.2");
  const found = await check(m, "command.wrapper", { root: m.pluginRoot });
  assertProblem(found, "warn", /4\.0\.2/);
  assert.ok(found.fix.includes(`node "${join(newer, "skills", "myflow", "scripts", "cli.mjs")}" setup --no-links`), found.fix);

  const rerun = m.setupFrom(newer, ["--no-links"]);
  assert.equal(rerun.status, 0, rerun.stdout + rerun.stderr);
  assert.equal((await check(m, "command.wrapper", { root: newer })).status, "ok");
});
