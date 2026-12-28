import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(path, "utf8");

test("onboard skill defines the repository-map discovery contract", async () => {
  const skill = await read("skills/onboard/SKILL.md");

  for (const requirement of [
    "myflow map discover",
    "myflow map target",
    "myflow artifacts status",
    "myflow artifacts init",
    "target",
    "personal global",
    "existing repository-local",
    "Inspect before asking",
    "unknown",
    "authoritative source",
    "sensitive",
    "architecture review",
  ]) {
    assert.match(skill, new RegExp(requirement, "i"));
  }
});

test("onboard asks for the Cloudless inputs and the tracker explicitly, one at a time", async () => {
  const skill = await read("skills/onboard/SKILL.md");
  const inspect = skill.indexOf("### 3. Inspect before asking");
  const ask = skill.indexOf("### 4. Ask for the Cloudless inputs and the tracker");
  assert.ok(inspect > -1 && ask > inspect, "the explicit questions follow the inspection step");

  const step = skill.slice(ask, skill.indexOf("\n### 5.", ask));
  assert.match(step, /one at a time/);
  assert.match(step, /suggested answer/);
  assert.match(step, /`none` is a valid answer/);
  for (const question of [
    /\*\*Cloudless Workspace\.\*\*/,
    /\*\*Tracker\.\*\*[^\n]*who may create[^\n]*decision owner/,
    /\*\*Alignment documents\.\*\*[^\n]*`decide per workstream`/,
    /\*\*UI mock-ups\.\*\*[^\n]*Exhibits[^\n]*`decide per workstream`/,
  ]) {
    assert.match(step, question);
  }
  assert.match(step, /Scope adopts or creates/);
  assert.match(step, /Plan requires a UI mock-up before Implement/);
  assert.match(step, /Verify files tracked follow-ups as tickets/);
  assert.doesNotMatch(skill, /material unknown only when missing/);
});

test("onboard warns loudly when no tracker is mapped", async () => {
  const [skill, report] = await Promise.all([
    read("skills/onboard/SKILL.md"),
    read("skills/onboard/templates/onboarding-report.md"),
  ]);

  assert.match(skill, /tracker answer is `none`, or there is no answer/);
  assert.match(skill, /prominent warning in the conversation and in the onboarding report/);
  assert.match(skill, /follow-ups will not be tracked/i);
  assert.match(skill, /Verify will ask for approval before keeping them only in its report/);
  assert.match(report, /No tracker mapped/);
  assert.match(report, /follow-ups will not be tracked/i);
});

test("onboard settles artifact storage without a backup remote", async () => {
  const skill = await read("skills/onboard/SKILL.md");

  assert.match(skill, /myflow artifacts init --location <home\|checkout>/);
  assert.doesNotMatch(skill, /--remote|--no-remote/);
  assert.doesNotMatch(skill, /report its `warnings`/);
  assert.doesNotMatch(skill, /backed up to a Git repository/i);
  assert.match(skill, /syncing the MyFlow home across devices is the person's own choice of tool, outside MyFlow/i);
});

test("onboard readiness reports the Cloudless and tracker answers", async () => {
  const [skill, report] = await Promise.all([
    read("skills/onboard/SKILL.md"),
    read("skills/onboard/templates/onboarding-report.md"),
  ]);
  const readiness = skill.slice(skill.indexOf("Present readiness"));

  assert.match(readiness, /Cloudless Workspace, alignment and mock-up answers/);
  assert.match(readiness, /tracker answer/);
  assert.doesNotMatch(readiness, /whether a remote is configured/);
  assert.match(report, /Cloudless: Workspace/);
  assert.match(report, /Tracker:/);
});

test("onboard templates separate durable repository facts from run and evaluation records", async () => {
  const [map, report, evaluation] = await Promise.all([
    read("skills/onboard/templates/repository-map.md"),
    read("skills/onboard/templates/onboarding-report.md"),
    read("skills/onboard/templates/onboarding-evaluation.md"),
  ]);

  assert.match(map, /resolved repository-map path/);
  assert.match(report, /resolved repository-map path/);
  assert.match(evaluation, /resolved repository-map path/);
  assert.match(map, /## Operating instructions/);
  assert.match(map, /## Validation/);
  assert.match(map, /## Unknowns and decisions needed/);
  assert.match(map, /^\| Tracker \|[^\n]*where tickets go[^\n]*create and assign[^\n]*decision owner/m);
  assert.match(
    map,
    /^\| Tracker \|[^\n]*No tracker mapped is an exception: Scope warns, and Verify needs the decision owner's approval for report-only follow-ups/m,
  );
  assert.match(report, /## MyFlow capability gaps/);
  assert.match(report, /## Evaluation handoff/);
  assert.match(evaluation, /## Scorecard/);
  assert.match(evaluation, /## Downstream evidence/);
});

test("initial map consumers defer to onboarding-discovered paths", async () => {
  const domainModeling = await read("skills/domain-modeling/SKILL.md");

  assert.match(domainModeling, /repository-map\.md/);
});

/** Agents MyFlow documents. The repository pointer names none of them (D4). */
const AGENT_NAMES = /\b(claude|codex|cursor|opencode|kilo|pi)\b/i;

test("onboard checks the install with myflow doctor before any other myflow command", async () => {
  const skill = await read("skills/onboard/SKILL.md");
  const commands = [...skill.matchAll(/\bmyflow (\w+)/g)].map((match) => match[1]);

  assert.equal(commands[0], "doctor", `the first myflow command is ${commands[0]}, not doctor`);
  assert.ok(skill.indexOf("myflow doctor") < skill.indexOf("myflow map discover"));
  assert.match(skill, /node <myflow skill folder>\/scripts\/cli\.mjs setup/);
  assert.match(skill, /then run `myflow doctor` again/i);
});

test("onboard and the contract agree on when onboard runs setup", async () => {
  const [skill, contract] = await Promise.all([
    read("skills/onboard/SKILL.md"),
    read("skills/myflow/references/artifact-and-stage-boundary-contract.md"),
  ]);

  assert.match(skill, /cannot find `myflow`, or `myflow` cannot start/);
  assert.match(skill, /Do not run `setup` when `myflow` already runs/);
  assert.match(contract, /`onboard` is the exception: when `myflow` is not found or cannot start, it runs `setup` once itself/);
});

test("onboard offers a repository pointer section that names no agent and no artifact repository", async () => {
  const [skill, pointer] = await Promise.all([
    read("skills/onboard/SKILL.md"),
    read("skills/onboard/templates/repository-pointer.md"),
  ]);

  assert.match(skill, /templates\/repository-pointer\.md/);
  assert.match(skill, /AGENTS\.md/);
  assert.match(skill, /CLAUDE\.md/);
  assert.match(skill, /no agent and no artifact repository/i);

  assert.match(pointer, /Cloudless Workspace/);
  assert.match(pointer, /<Cloudless Workspace>/, "the person supplies the Workspace name");
  assert.match(pointer, /MyFlow skill set/);
  assert.match(pointer, /run `myflow doctor`/i);
  assert.doesNotMatch(pointer, AGENT_NAMES);
  assert.doesNotMatch(pointer, /artifact (repository|store)|myflow-artifacts|\bremote\b|git@|https?:\/\//i);
});

test("the map template records the project's Cloudless inputs and no artifact remote", async () => {
  const map = await read("skills/onboard/templates/repository-map.md");
  const start = map.indexOf("## Cloudless\n");
  assert.ok(start > -1, "the map template has a Cloudless section");
  const section = map.slice(start, map.indexOf("\n## ", start + 1));

  assert.match(section, /^- Workspace: [^\n]*name[^\n]*ID[^\n]*none/m);
  assert.match(section, /^- Alignment documents: [^\n]*Collection and folder[^\n]*mapped folder path[^\n]*decide per workstream[^\n]*none/m);
  assert.match(section, /^- UI mock-ups: [^\n]*Exhibits in the Workspace[^\n]*decide per workstream[^\n]*none/m);

  const artifacts = map.slice(map.indexOf("## MyFlow artifacts"), map.indexOf("\n## ", map.indexOf("## MyFlow artifacts") + 1));
  assert.doesNotMatch(artifacts, /remote|backup|backed up/i);
});
