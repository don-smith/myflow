import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";

import { createMachine } from "./support/machine-fixture.mjs";

// `myflow setup` offers Claude Code and Codex the setting that lets them write
// to the MyFlow home. It writes only after a yes, keeps every other setting,
// and leaves a file alone when it cannot edit it safely. Every case runs
// against a temporary home folder.

const machines = [];
after(() => machines.forEach((machine) => machine.remove()));
const claudePath = (m) => join(m.home, ".claude", "settings.json");
const codexPath = (m) => join(m.home, ".codex", "config.toml");
const artifacts = (m) => join(m.home, ".myflow");

/** A machine with both agents in use. `claude` and `codex` are the texts of their settings files. */
function machine({ claude, codex } = {}) {
  const m = createMachine("myflow-access-");
  machines.push(m);
  mkdirSync(join(m.home, ".claude"));
  mkdirSync(join(m.home, ".codex"));
  if (claude !== undefined) writeFileSync(claudePath(m), claude);
  if (codex !== undefined) writeFileSync(codexPath(m), codex);
  return m;
}

function access(result) {
  const report = JSON.parse(result.stdout);
  const actions = Object.fromEntries(report.actions.filter(({ action }) => action.endsWith("-access")).map((entry) => [entry.agent, entry]));
  return { ...result, report, claude: actions["Claude Code"], codex: actions.Codex };
}
const setup = (m, ...args) => access(m.myflow(["setup", ...args]));

/** Runs setup as in a terminal, with `input` as what the person types. */
function answer(m, input, ...args) {
  const script = `
    const { run } = await import(${JSON.stringify(m.cli)});
    process.stdin.isTTY = true;
    process.stderr.isTTY = true;
    process.exitCode = await run(${JSON.stringify(["setup", ...args])});`;
  const { status, stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", script],
    { cwd: m.scratch, env: m.env, input, encoding: "utf8", timeout: 60_000 });
  return access({ status, stdout, stderr });
}

function doctor(m) {
  const { checks } = JSON.parse(m.myflow(["doctor"]).stdout);
  const status = (id) => checks.find((check) => check.id === id).status;
  return [status("access.claude"), status("access.codex")];
}

const read = (path) => readFileSync(path, "utf8");

test("with no one to answer, setup reports the offers and changes nothing", () => {
  const m = machine({ claude: "{}\n" });
  const { status, claude, codex } = setup(m);
  assert.equal(status, 0);
  assert.equal(claude.action, "offer-access");
  assert.equal(claude.add, "~/.myflow");
  assert.equal(codex.action, "offer-access");
  assert.equal(codex.add, artifacts(m));
  assert.match(codex.detail, /--grant-access/);
  assert.equal(read(claudePath(m)), "{}\n");
  assert.equal(existsSync(codexPath(m)), false);
});

test("--grant-access writes both settings, doctor is satisfied, and a second run changes nothing", () => {
  const m = machine();
  const { status, claude, codex } = setup(m, "--grant-access");
  assert.equal(status, 0);
  assert.deepEqual([claude.action, codex.action], ["grant-access", "grant-access"]);
  assert.deepEqual(JSON.parse(read(claudePath(m))), { permissions: { additionalDirectories: ["~/.myflow"] } });
  assert.equal(read(codexPath(m)), `[sandbox_workspace_write]\nwritable_roots = ["${artifacts(m)}"]\n`);
  assert.equal(statSync(codexPath(m)).mode & 0o777, 0o600);
  assert.deepEqual(doctor(m), ["ok", "ok"]);

  const before = [read(claudePath(m)), read(codexPath(m))];
  const again = setup(m, "--grant-access");
  assert.deepEqual([again.claude.action, again.codex.action], ["keep-access", "keep-access"]);
  assert.deepEqual([read(claudePath(m)), read(codexPath(m))], before);
});

test("in a terminal, setup shows each change and writes only the ones with a yes", () => {
  const m = machine();
  const first = answer(m, "y\nn\n");
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual([first.claude.action, first.codex.action], ["grant-access", "decline-access"]);
  for (const shown of [claudePath(m), '"~/.myflow"', "permissions.additionalDirectories", codexPath(m), JSON.stringify(artifacts(m)), "writable_roots"]) {
    assert.ok(first.stderr.includes(shown), shown);
  }
  assert.equal(existsSync(codexPath(m)), false);

  // What is already set is not asked about again.
  const second = answer(m, "yes\n");
  assert.doesNotMatch(second.stderr, /Claude Code/);
  assert.deepEqual([second.claude.action, second.codex.action], ["keep-access", "grant-access"]);
  assert.deepEqual(doctor(m), ["ok", "ok"]);
});

for (const [name, input] of [["an empty answer", "\n\n"], ["the end of the input", ""], ["another word", "sure\nyep\n"]]) {
  test(`${name} is not a yes`, () => {
    const m = machine();
    const { status, claude, codex } = answer(m, input);
    assert.equal(status, 0);
    assert.deepEqual([claude.action, codex.action], ["decline-access", "decline-access"]);
    assert.deepEqual([existsSync(claudePath(m)), existsSync(codexPath(m))], [false, false]);
  });
}

test("--dry-run shows the changes, asks nothing and writes nothing", () => {
  const m = machine();
  const asked = answer(m, "y\ny\n", "--dry-run");
  assert.equal(asked.stderr, "");
  assert.deepEqual([asked.claude.action, asked.codex.action], ["offer-access", "offer-access"]);
  const granted = setup(m, "--dry-run", "--grant-access");
  assert.deepEqual([granted.claude.action, granted.codex.action], ["grant-access", "grant-access"]);
  assert.deepEqual([existsSync(claudePath(m)), existsSync(codexPath(m))], [false, false]);
});

test("an agent that is not in use, or not chosen with --agent, is not offered", () => {
  const m = createMachine("myflow-access-");
  machines.push(m);
  const { claude, codex } = setup(m, "--grant-access");
  assert.deepEqual([claude, codex], [undefined, undefined]);

  const chosen = setup(machine(), "--agent", "claude", "--grant-access");
  assert.equal(chosen.claude.action, "grant-access");
  assert.equal(chosen.codex, undefined);
});

test("Codex gets the real path of a linked MyFlow home", () => {
  const m = machine();
  const real = join(m.home, "synced");
  mkdirSync(real);
  symlinkSync(real, artifacts(m));
  assert.equal(setup(m, "--grant-access").codex.add, real);
  assert.ok(read(codexPath(m)).includes(`["${real}"]`));
  assert.deepEqual(doctor(m), ["ok", "ok"]);
});

test("Claude Code settings keep every other setting, the indent and the file mode", () => {
  const settings = {
    model: "x",
    permissions: { allow: ["Bash(git log:*)"], additionalDirectories: ["~/notes"], defaultMode: "plan" },
    hooks: { Stop: [{ hooks: [{ type: "command", command: "say \"done\"" }] }] },
  };
  const m = machine({ claude: `${JSON.stringify(settings, null, 4)}\n` });
  chmodSync(claudePath(m), 0o640);
  assert.equal(setup(m, "--grant-access").claude.action, "grant-access");
  settings.permissions.additionalDirectories.push("~/.myflow");
  assert.equal(read(claudePath(m)), `${JSON.stringify(settings, null, 4)}\n`);
  assert.equal(statSync(claudePath(m)).mode & 0o777, 0o640);
});

test("a settings file kept as a link is written through the link", () => {
  const m = machine({ codex: "model = \"x\"\n" });
  const real = join(m.scratch, "dotfiles.toml");
  renameSync(codexPath(m), real);
  symlinkSync(real, codexPath(m));
  assert.equal(setup(m, "--grant-access").codex.action, "grant-access");
  assert.ok(lstatSync(codexPath(m)).isSymbolicLink());
  assert.match(read(real), /^model = "x"\n\n\[sandbox_workspace_write\]\n/);
});

// Each edit only adds text: ROOT marks where the new text goes.
const table = "[sandbox_workspace_write]\n";
for (const [name, before, expected] of [
  ["other settings and no table", 'model = "x" # mine\n\n[tui]\nx = 1\n', 'model = "x" # mine\n\n[tui]\nx = 1\n\n[sandbox_workspace_write]\nwritable_roots = [ROOT]\n'],
  ["no final newline", 'model = "x"', 'model = "x"\n\n[sandbox_workspace_write]\nwritable_roots = [ROOT]\n'],
  ["a table without the setting", `${table}network_access = true\n\n[tui]\nx = 1\n`, `${table}writable_roots = [ROOT]\nnetwork_access = true\n\n[tui]\nx = 1\n`],
  ["a bare table header at the end", "[sandbox_workspace_write]", `${table}writable_roots = [ROOT]\n`],
  ["an empty list", `${table}writable_roots = [] # none\n`, `${table}writable_roots = [ROOT] # none\n`],
  ["another root", `${table}writable_roots = ["/srv/a"]\n[tui]\n`, `${table}writable_roots = ["/srv/a", ROOT]\n[tui]\n`],
  ["a list over several lines", `${table}writable_roots = [\n  "/srv/a", # a\n  '/srv/b',\n]\n`, `${table}writable_roots = [\n  "/srv/a", # a\n  '/srv/b', ROOT,\n]\n`],
  ["a commented-out setting", `${table}# writable_roots = ["/old"]\n`, `${table}writable_roots = [ROOT]\n# writable_roots = ["/old"]\n`],
  ["Windows line ends", 'model = "x"\r\n', 'model = "x"\r\n\r\n[sandbox_workspace_write]\r\nwritable_roots = [ROOT]\r\n'],
]) {
  test(`Codex configuration with ${name} gains only the root`, () => {
    const m = machine({ codex: before });
    assert.equal(setup(m, "--grant-access").codex.action, "grant-access");
    assert.equal(read(codexPath(m)), expected.replace("ROOT", JSON.stringify(artifacts(m))));
    assert.equal(doctor(m)[1], "ok");
  });
}

for (const [name, agent, text] of [
  ["comments in JSON", "claude", '{\n  // mine\n  "model": "x"\n}\n'],
  ["a repeated key", "claude", '{ "env": {}, "env": { "A": "1" } }'],
  ["a number JavaScript would round", "claude", '{ "n": 12345678901234567890 }'],
  ["permissions that are not an object", "claude", '{ "permissions": [] }'],
  ["additionalDirectories that is not a list", "claude", '{ "permissions": { "additionalDirectories": "~/notes" } }'],
  ["bytes that are not UTF-8", "claude", Buffer.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d])],
  ["a dotted key", "codex", 'sandbox_workspace_write.writable_roots = ["/srv/a"]\n'],
  ["an inline table", "codex", "sandbox_workspace_write = { network_access = true }\n"],
  ["a list setup cannot read", "codex", `${table}writable_roots = ROOTS\n`],
  ["a list that is not only strings", "codex", `${table}writable_roots = ["/srv/a", 1]\n`],
  ["an unfinished list", "codex", `${table}writable_roots = ["/srv/a"\n`],
  ["multi-line strings", "codex", `notes = """\n${table}"""\n`],
]) {
  test(`${agent} settings with ${name} are left alone, with the manual step`, () => {
    const m = machine({ [agent]: text });
    const path = agent === "claude" ? claudePath(m) : codexPath(m);
    const before = readFileSync(path);
    const quiet = setup(m);
    assert.equal(quiet[agent].action, "refuse-access");
    assert.equal(quiet.status, 0, "without a yes, access is not part of setup's result");
    const { status, report, [agent]: found } = setup(m, "--grant-access");
    assert.equal(status, 1);
    assert.equal(report.ok, false);
    assert.equal(found.action, "refuse-access");
    assert.match(found.manual, agent === "claude" ? /additionalDirectories/ : /writable_roots/);
    assert.deepEqual(readFileSync(path), before);
  });
}

test("a linked root in Codex's list is not replaced, and the manual step says how", () => {
  const m = machine();
  const real = join(m.home, "synced");
  mkdirSync(real);
  symlinkSync(real, artifacts(m));
  const text = `${table}writable_roots = ["${artifacts(m)}"]\n`;
  writeFileSync(codexPath(m), text);
  const { codex } = setup(m, "--grant-access");
  assert.equal(codex.action, "refuse-access");
  assert.ok(codex.manual.includes(`replace the linked folder`) && codex.manual.includes(real), codex.manual);
  assert.equal(read(codexPath(m)), text);
});

test("a file that changes while setup asks is not overwritten", async () => {
  const m = machine({ claude: "{}\n" });
  const { agentsToOffer, offerAccess } = await import("../skills/myflow/scripts/lib/agent-access.mjs");
  const { ok, actions } = await offerAccess(agentsToOffer(["claude"], m.env), {
    confirm: async () => {
      writeFileSync(claudePath(m), '{"model":"new"}\n');
      return true;
    },
  });
  assert.equal(ok, false);
  assert.equal(actions[0].action, "refuse-access");
  assert.match(actions[0].detail, /changed while setup was asking/);
  assert.equal(read(claudePath(m)), '{"model":"new"}\n');
  assert.deepEqual(readdirSync(join(m.home, ".claude")), ["settings.json"]);
});

test("doctor names setup for missing access, but not where only a plugin gives the agent MyFlow", () => {
  const m = machine();
  const fix = () => JSON.parse(m.myflow(["doctor"]).stdout).checks.find(({ id }) => id === "access.claude").fix;
  assert.doesNotMatch(fix(), /setup/);
  setup(m);
  assert.match(fix(), /setup --agent claude` in a terminal/);
});
