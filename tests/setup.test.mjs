import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";

import { createMachine } from "./support/machine-fixture.mjs";

// `myflow setup` links every skill folder into each agent folder, writes the
// `myflow` wrapper and records the skill set in the MyFlow configuration. It
// never replaces an entry it did not make. Every case runs against a temporary
// home folder.

const machines = [];
after(() => machines.forEach((machine) => machine.remove()));
function machine() {
  const created = createMachine("myflow-setup-");
  machines.push(created);
  return created;
}

const claudeSkills = (m) => join(m.home, ".claude", "skills");
const sharedSkills = (m) => join(m.home, ".agents", "skills");
const wrapperPath = (m) => join(m.home, ".local", "bin", "myflow");
const configPath = (m) => join(m.home, ".myflow", "config", "myflow.json");

function setup(m, args = [], options) {
  const result = m.myflow(["setup", ...args], options);
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    assert.fail(`setup printed no JSON (exit ${result.status}): ${result.stdout}${result.stderr}`);
  }
  return { ...result, report };
}

/** Every file and link under `root`, with link targets, for before-and-after comparison. */
function snapshot(root) {
  const entries = [];
  const walk = (folder) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name);
      if (entry.isSymbolicLink()) entries.push(`${path} -> ${readlinkSync(path)}`);
      else if (entry.isDirectory()) {
        entries.push(`${path}/`);
        walk(path);
      } else entries.push(`${path} ${readFileSync(path, "utf8")}`);
    }
  };
  walk(root);
  return entries.sort();
}

function assertLinked(m, folder) {
  for (const name of m.skillNames) {
    const link = join(folder, name);
    assert.ok(lstatSync(link).isSymbolicLink(), `${link} is a link`);
    assert.equal(readlinkSync(link), join(m.skillSet, "skills", name));
    assert.ok(statSync(link).isDirectory(), `${link} leads to a folder`);
  }
}

test("a fresh setup links every skill folder into both agent folders", () => {
  const m = machine();
  const { status, report, stderr } = setup(m);
  assert.equal(status, 0, stderr);
  assert.equal(report.ok, true);
  assert.equal(report.dryRun, false);
  assert.equal(report.root, m.skillSet);
  assertLinked(m, claudeSkills(m));
  assertLinked(m, sharedSkills(m));
  const links = report.actions.filter(({ action }) => action === "link");
  assert.equal(links.length, m.skillNames.length * 2);
});

test("a rerun keeps every link and gives the same result", () => {
  const m = machine();
  assert.equal(setup(m).status, 0);
  const before = snapshot(m.home);
  const { status, report } = setup(m);
  assert.equal(status, 0);
  assert.deepEqual(snapshot(m.home), before);
  assert.deepEqual(new Set(report.actions.map(({ action }) => action)), new Set(["keep", "keep-wrapper", "keep-config", "offer-access"]));
  assertLinked(m, claudeSkills(m));
  assertLinked(m, sharedSkills(m));
});

test("a foreign entry is refused, reported as a conflict and left untouched", () => {
  const m = machine();
  const foreignFolder = join(claudeSkills(m), "scope");
  mkdirSync(foreignFolder, { recursive: true });
  writeFileSync(join(foreignFolder, "SKILL.md"), "someone else's scope\n");
  const elsewhere = join(m.scratch, "elsewhere", "plan");
  mkdirSync(elsewhere, { recursive: true });
  mkdirSync(sharedSkills(m), { recursive: true });
  symlinkSync(elsewhere, join(sharedSkills(m), "plan"));

  const { status, report } = setup(m);
  assert.equal(status, 1);
  assert.equal(report.ok, false);
  const conflicts = report.actions.filter(({ action }) => action === "conflict").map(({ path }) => path).sort();
  assert.deepEqual(conflicts, [join(sharedSkills(m), "plan"), foreignFolder].sort());
  assert.ok(lstatSync(foreignFolder).isDirectory() && !lstatSync(foreignFolder).isSymbolicLink());
  assert.equal(readFileSync(join(foreignFolder, "SKILL.md"), "utf8"), "someone else's scope\n");
  assert.equal(readlinkSync(join(sharedSkills(m), "plan")), elsewhere);
  // Every other skill is still linked.
  assert.equal(readlinkSync(join(claudeSkills(m), "plan")), join(m.skillSet, "skills", "plan"));
});

test("a stale link into the skill set is reported and kept", () => {
  const m = machine();
  mkdirSync(sharedSkills(m), { recursive: true });
  const stale = join(sharedSkills(m), "retired");
  symlinkSync(join(m.skillSet, "skills", "retired"), stale);
  const { status, report } = setup(m);
  assert.equal(status, 0);
  assert.deepEqual(report.actions.filter(({ action }) => action === "stale").map(({ path }) => path), [stale]);
  assert.ok(lstatSync(stale).isSymbolicLink());
});

test("every link is a skill folder, never a SKILL.md file", () => {
  const m = machine();
  assert.equal(setup(m).status, 0);
  for (const folder of [claudeSkills(m), sharedSkills(m)]) {
    for (const entry of readdirSync(folder)) {
      const link = join(folder, entry);
      assert.ok(lstatSync(link).isSymbolicLink());
      assert.ok(!readlinkSync(link).endsWith("SKILL.md"), `${link} links a folder`);
      assert.ok(statSync(link).isDirectory());
      assert.ok(existsSync(join(link, "SKILL.md")));
    }
  }
});

test("the wrapper is written with its marker, and a foreign myflow is refused", () => {
  const m = machine();
  const { status, report } = setup(m);
  assert.equal(status, 0);
  const wrapper = readFileSync(wrapperPath(m), "utf8");
  assert.match(wrapper, /^#!\/bin\/sh\n/);
  assert.match(wrapper, /myflow-setup-wrapper/);
  assert.ok(wrapper.includes(`exec node "${m.cli}" "$@"`));
  assert.equal(statSync(wrapperPath(m)).mode & 0o777, 0o755);
  assert.ok(report.actions.some(({ action, path }) => action === "write-wrapper" && path === wrapperPath(m)));

  // A wrapper setup wrote earlier, for another location, is replaced.
  writeFileSync(wrapperPath(m), wrapper.replace(m.cli, "/old/skills/myflow/scripts/cli.mjs"));
  assert.ok(setup(m).report.actions.some(({ action }) => action === "write-wrapper"));
  assert.ok(readFileSync(wrapperPath(m), "utf8").includes(m.cli));

  // A myflow that setup did not write is never replaced.
  const bin = join(m.scratch, "other-bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "myflow"), "#!/bin/sh\necho mine\n", { mode: 0o755 });
  const refused = setup(m, ["--bin", bin]);
  assert.equal(refused.status, 1);
  assert.ok(refused.report.actions.some(({ action, path }) => action === "refuse-wrapper" && path === join(bin, "myflow")));
  assert.equal(readFileSync(join(bin, "myflow"), "utf8"), "#!/bin/sh\necho mine\n");
});

test("the configuration gains skillSet.folder and keeps its other keys", () => {
  const m = machine();
  mkdirSync(join(m.home, ".myflow", "config"), { recursive: true });
  writeFileSync(configPath(m), JSON.stringify({
    artifacts: { location: "home", remote: "none" },
    skillSet: { note: "kept" },
    other: 1,
  }));
  assert.equal(setup(m).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(configPath(m), "utf8")), {
    artifacts: { location: "home", remote: "none" },
    skillSet: { note: "kept", folder: m.skillSet },
    other: 1,
  });
});

test("--dry-run lists the actions and writes nothing", () => {
  const m = machine();
  const before = snapshot(m.home);
  const { status, report } = setup(m, ["--dry-run"]);
  assert.equal(status, 0);
  assert.equal(report.dryRun, true);
  assert.deepEqual(snapshot(m.home), before);
  assert.equal(report.actions.filter(({ action }) => action === "link").length, m.skillNames.length * 2);
  assert.ok(report.actions.some(({ action }) => action === "write-wrapper"));
  assert.ok(report.actions.some(({ action }) => action === "write-config"));
});

test("--agent limits setup to one agent folder", () => {
  const m = machine();
  assert.equal(setup(m, ["--agent", "claude"]).status, 0);
  assertLinked(m, claudeSkills(m));
  assert.equal(existsSync(sharedSkills(m)), false);
  assert.equal(m.myflow(["setup", "--agent", "cursor"]).status, 2);
  assert.equal(m.myflow(["setup", "--bogus"]).status, 2);
});

test("the wrapper runs myflow version", () => {
  const m = machine();
  assert.equal(setup(m).status, 0);
  const result = spawnSync(wrapperPath(m), ["version"], { cwd: m.scratch, env: m.env, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), JSON.parse(m.myflow(["version"]).stdout));
});

test("a symlinked configuration is written through its real path and stays a link", () => {
  const m = machine();
  const real = join(m.scratch, "dotfiles", "myflow.json");
  mkdirSync(join(m.scratch, "dotfiles"));
  writeFileSync(real, JSON.stringify({ artifacts: { location: "home", remote: "none" } }));
  mkdirSync(join(m.home, ".myflow", "config"), { recursive: true });
  symlinkSync(real, configPath(m));

  assert.equal(setup(m).status, 0);
  assert.ok(lstatSync(configPath(m)).isSymbolicLink(), "the configuration is still a link");
  assert.equal(readlinkSync(configPath(m)), real);
  assert.deepEqual(JSON.parse(readFileSync(real, "utf8")), {
    artifacts: { location: "home", remote: "none" },
    skillSet: { folder: m.skillSet },
  });
});

/** A plugin install: a package folder in the agent's plugin cache. */
function plugin(m, version) {
  const root = join(m.home, ".claude", "plugins", "cache", "myflow", "myflow", version);
  cpSync(join(m.skillSet, "skills"), join(root, "skills"), { recursive: true });
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "myflow", version }));
  return root;
}

function setupFrom(m, root, args = []) {
  const result = spawnSync(process.execPath, [join(root, "skills", "myflow", "scripts", "cli.mjs"), "setup", ...args], {
    cwd: m.scratch,
    env: m.env,
    encoding: "utf8",
  });
  return { ...result, report: JSON.parse(result.stdout) };
}

for (const removed of [true, false]) {
  test(`a rerun from a new plugin version repoints setup's own links (old version ${removed ? "removed" : "kept"})`, () => {
    const m = machine();
    const first = plugin(m, "4.0.1");
    assert.equal(setupFrom(m, first).status, 0);
    const second = plugin(m, "4.0.2");
    if (removed) rmSync(first, { recursive: true });

    const rerun = setupFrom(m, second);
    assert.equal(rerun.status, 0, rerun.stdout);
    assert.equal(rerun.report.ok, true);
    assert.equal(rerun.report.actions.filter(({ action }) => action === "conflict").length, 0);
    assert.equal(rerun.report.actions.filter(({ action }) => action === "relink").length, m.skillNames.length * 2);
    for (const folder of [claudeSkills(m), sharedSkills(m)]) {
      for (const name of m.skillNames) assert.equal(readlinkSync(join(folder, name)), join(second, "skills", name));
    }
  });
}

test("--no-links writes only the wrapper and the configuration, and records the choice", () => {
  const m = machine();
  const root = plugin(m, "4.0.1");
  const { status, report } = setupFrom(m, root, ["--no-links"]);
  assert.equal(status, 0, JSON.stringify(report));
  assert.equal(existsSync(claudeSkills(m)), false);
  assert.equal(existsSync(sharedSkills(m)), false);
  assert.ok(readFileSync(wrapperPath(m), "utf8").includes(join(root, "skills", "myflow", "scripts", "cli.mjs")));
  // A plugin folder is not a skill set folder, so it is not recorded as one.
  assert.deepEqual(JSON.parse(readFileSync(configPath(m), "utf8")), { skillSet: { links: false } });
  assert.deepEqual(new Set(report.actions.map(({ action }) => action)), new Set(["write-wrapper", "write-config", "offer-access"]));

  // From a skill set, --no-links still records the folder.
  const fromSkillSet = setup(m, ["--no-links"]);
  assert.equal(fromSkillSet.status, 0);
  assert.deepEqual(JSON.parse(readFileSync(configPath(m), "utf8")), { skillSet: { links: false, folder: m.skillSet } });
  // A later run with links forgets the choice.
  assert.equal(setup(m).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(configPath(m), "utf8")), { skillSet: { folder: m.skillSet } });
  assertLinked(m, claudeSkills(m));
});

test("--no-links from a plugin clears a recorded plugin folder or missing folder, and keeps a skill set", () => {
  const m = machine();
  const first = plugin(m, "4.0.1");
  // An earlier setup with links, from the plugin, recorded the plugin folder.
  assert.equal(setupFrom(m, first).status, 0);
  assert.equal(JSON.parse(readFileSync(configPath(m), "utf8")).skillSet.folder, first);

  const second = plugin(m, "4.0.2");
  const rerun = setupFrom(m, second, ["--no-links"]);
  assert.equal(rerun.status, 0, JSON.stringify(rerun.report));
  assert.deepEqual(JSON.parse(readFileSync(configPath(m), "utf8")), { skillSet: { links: false } });

  writeFileSync(configPath(m), JSON.stringify({ other: 1, skillSet: { folder: join(m.scratch, "gone") } }));
  assert.equal(setupFrom(m, second, ["--no-links"]).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(configPath(m), "utf8")), { other: 1, skillSet: { links: false } });

  writeFileSync(configPath(m), JSON.stringify({ skillSet: { folder: m.skillSet } }));
  assert.equal(setupFrom(m, second, ["--no-links"]).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(configPath(m), "utf8")), { skillSet: { folder: m.skillSet, links: false } });
});
