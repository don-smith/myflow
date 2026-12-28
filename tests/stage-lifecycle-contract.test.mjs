import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(path, "utf8");
const skillPaths = {
  Scope: "skills/scope/SKILL.md",
  Design: "skills/design/SKILL.md",
  Plan: "skills/plan/SKILL.md",
  Implement: "skills/implement/SKILL.md",
  Verify: "skills/verify/SKILL.md",
  Close: "skills/close/SKILL.md",
};

test("stage skills record facts without asking the journal for permission", async () => {
  const reference = await read("skills/myflow/references/stage-boundary.md");
  const router = await read("skills/myflow/SKILL.md");
  const skills = await Promise.all(Object.entries(skillPaths).map(async ([name, path]) => [name, await read(path)]));
  for (const [name, skill] of skills) {
    assert.match(skill, /`myflow stage`/, `${name} must record stage facts`);
    assert.doesNotMatch(skill, /node \.\.\//, `${name} must not run a script through ../`);
    assert.match(skill, /references\/stage-boundary\.md/, `${name} must share recovery guidance`);
    assert.match(skill, /Pass `--repository-root <git-root>` on every subcommand/);
    assert.doesNotMatch(skill, /--idempotency-key|(?:append|write|edit)[^\n]*events\.jsonl/i);
    for (const [invocation] of skill.matchAll(/`enter --stage[^`]*`/g)) {
      assert.match(invocation, /--repository-root <git-root>/, `${name} has an unsafe entry example`);
    }
  }
  for (const action of ["enter", "accept", "exit", "correct --action note", "--new-attempt"]) {
    assert.ok(reference.includes(action), `${action} needs usable instructions`);
  }
  assert.match(reference, /journal command fails[^\n]*keep working/i);
  assert.match(reference, /Do not claim an event succeeded/i);
  assert.match(reference, /Before Close, run fresh Verify/i);
  assert.match(router, /journal records history, not permission/i);
  assert.match(router, /return to their owner/i);
  assert.match(router, /fresh Verify before Close/i);
});

test("Verify and Design name the canonical owner and link the executable correction example", async () => {
  for (const skillPath of [skillPaths.Verify, skillPaths.Design]) {
    const skill = await read(skillPath);
    assert.match(skill, /--owning-stage Plan --owning-activity design/);
    assert.match(skill, /\.\.\/myflow\/references\/stage-boundary\.md/);
    assert.match(skill, /Design is (?:an activity within Plan|not a canonical stage)/);
    assert.doesNotMatch(skill, /`(?:enter|correct)[^`]*--(?:owning-)?stage Design(?:\s|`)/);
  }
});

test("correction guidance preserves owning stages and makes the artifact authoritative", async () => {
  const [router, contract, workstream, checkpoint, close] = await Promise.all([
    read("skills/myflow/SKILL.md"), read("skills/myflow/references/artifact-and-stage-boundary-contract.md"),
    read("skills/myflow/templates/workstream.md"), read("skills/myflow/templates/stage-context-checkpoint.md"),
    read("skills/close/SKILL.md"),
  ]);
  for (const owner of ["Scope", "Plan/design", "Plan/planning", "Implement"]) assert.ok(router.includes(owner));
  assert.match(contract, /journal never grants permission/i);
  assert.match(contract, /no episode, assessment, or reconciliation event is needed/i);
  assert.match(workstream, /Journal debt/);
  assert.match(checkpoint, /journal failures/);
  assert.match(close, /final Verify report covers all changes/i);
  assert.match(close, /linked passing review evidence/i);
  assert.doesNotMatch(close, /require a named audit gap/i);
});

// The one place that asserts no stage document still carries the removed stage pulse.
test("stage boundaries ask no feedback question", async () => {
  const paths = [
    "skills/myflow/SKILL.md",
    "skills/myflow/references/stage-boundary.md",
    "skills/myflow/references/artifact-and-stage-boundary-contract.md",
    "skills/myflow/templates/stage-context-checkpoint.md",
    ...Object.values(skillPaths),
  ];
  const documents = await Promise.all(paths.map(read));
  const pulseWording =
    /stage question|stage pulse|--feedback|how did this stage go|pending Implement feedback|deferred question|Feedback coverage|question wording/i;
  paths.forEach((path, index) => assert.doesNotMatch(documents[index], pulseWording, path));
  assert.doesNotMatch(documents[1], /Sync failure/i);
  assert.doesNotMatch(documents[2], /Syncs\.|the sync result|sync is non-blocking/);
});

// MyFlow no longer syncs artifacts; no stage document may claim the stage command does.
test("no skill claims the stage command syncs the workstream", async () => {
  const { spawnSync } = await import("node:child_process");
  const grep = spawnSync("git", ["grep", "-n", "-e", "syncs the workstream", "--", "skills"], { encoding: "utf8" });
  assert.equal(grep.status, 1, grep.stdout || grep.stderr);
});

test("lifecycle core remains host-neutral and host detection stays isolated", async () => {
  const core = await Promise.all([
    read("skills/myflow/scripts/lib/lifecycle-contract.mjs"),
    read("skills/myflow/scripts/lib/lifecycle-store.mjs"),
    read("skills/myflow/scripts/lib/lifecycle-reducer.mjs"),
    read("skills/myflow/scripts/stage-boundary.mjs"),
  ]);
  for (const module of core) assert.doesNotMatch(module, /pi-subagents|tool_call|ask_user_question|@langfuse/i);
  assert.match(await read("skills/myflow/scripts/lib/host-detection.mjs"), /PI_SESSION_ID/);
  assert.doesNotMatch(core.at(-1), /_SESSION_ID/);
  assert.doesNotMatch(await read("skills/myflow/references/stage-boundary.md"), /\bPI_|_SESSION_ID|CLAUDE/);
});
