import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(path, "utf8");

test("artifact contract defines common stage handoffs and right-sized planning", async () => {
  const contract = await read("skills/myflow/references/artifact-and-stage-boundary-contract.md");

  for (const requirement of [
    "Common artifact interface",
    "Scope acceptance criteria versus Plan verification",
    "Design disposition",
    "Trivial, in-session",
    "Lightweight",
    "Structural design required",
    "Return to the owner when needed",
    "workstream ID",
    ".myflow/workstreams/<workstream-id>/",
    "repository-map resolver",
    "myflow map discover",
    "existing repository-local",
    "common Git directory",
    "explicit map override",
    "personal global",
    "Lifecycle journal",
    "lifecycle/events.jsonl",
    "append-only",
    "canonical stage attempt",
    "journal never grants permission",
    "fresh passing verification",
  ]) {
    assert.match(contract, new RegExp(requirement, "i"));
  }

  const scopeRow = contract.split("\n").find((line) => line.startsWith("| Scope |"));
  assert.match(scopeRow, /Must, Should, and Explicitly deferred tiers/);
  assert.match(scopeRow, /optional appetite/);
  for (const tierRule of [
    "Only a missed Must criterion can block Verify.",
    "Plan maps and checks Should criteria, but a missed Should criterion is a follow-up.",
    "Each Explicitly deferred item names its destination: a ticket, or `none yet`. Plan lists it as an exclusion and does not map it as work.",
    "Criteria are cited by ID, such as `M1` or `S2`.",
    "When an alignment does not tier its criteria, every criterion counts as Must.",
    "Plan carries each criterion's tier and does not change it. A tier change is a changed acceptance criterion and returns to Scope.",
    "The Scope tier Explicitly deferred differs from Verify's `deferred` status, which marks a finding that a recorded decision defers.",
  ]) {
    assert.ok(contract.includes(tierRule), `contract states: ${tierRule}`);
  }
});

test("shared templates support resumable stage state and lightweight plans", async () => {
  const [checkpoint, plan, workstream] = await Promise.all([
    read("skills/myflow/templates/stage-context-checkpoint.md"),
    read("skills/myflow/templates/lightweight-plan.md"),
    read("skills/myflow/templates/workstream.md"),
  ]);

  assert.match(checkpoint, /## Context Checkpoint/);
  assert.match(checkpoint, /## Rehydration Manifest/);
  assert.match(checkpoint, /myflow map discover/);
  assert.match(checkpoint, /repository-map\.md/);
  assert.match(checkpoint, /Lifecycle receipt/i);
  assert.match(checkpoint, /myflow stage/);
  assert.match(checkpoint, /myflow journal/);
  assert.match(plan, /myflow map discover/);
  assert.match(workstream, /myflow map discover/);
  assert.match(plan, /## Design Disposition/);
  assert.match(plan, /## Verification Map/);
  assert.match(plan, /Commit Strategy/);
  assert.match(workstream, /## Stage Progress/);
  assert.match(workstream, /Current State/);
  assert.match(workstream, /Lifecycle Journal/);
  assert.match(workstream, /lifecycle\/events\.jsonl/);
  assert.match(workstream, /Journal debt/);
  assert.match(workstream, /Corrections/);
});

test("scope establishes a workstream and selects rather than forces specialists", async () => {
  const [scope, alignment] = await Promise.all([
    read("skills/scope/SKILL.md"),
    read("skills/scope/templates/alignment.md"),
  ]);

  assert.match(scope, /myflow map discover/);
  assert.match(scope, /workstream ID/);
  assert.match(scope, /Do not force a branch or worktree/);
  assert.match(scope, /Select specialists by evidence/);
  assert.doesNotMatch(scope, /Scope always chains to `research`/);
  assert.match(alignment, /Selected Workflow Depth/);
  assert.match(alignment, /Selected Specialists/);
});

test("scope sorts acceptance criteria into Must, Should and Explicitly deferred tiers", async () => {
  const [scope, alignment] = await Promise.all([
    read("skills/scope/SKILL.md"),
    read("skills/scope/templates/alignment.md"),
  ]);

  assert.match(scope, /acceptance criteria, sorted into Must, Should, and Explicitly deferred tiers/);
  assert.match(scope, /\*\*Must\*\* criteria \(`M1`, `M2`, …\)/);
  assert.match(scope, /\*\*Should\*\* criteria \(`S1`, `S2`, …\)/);
  assert.match(scope, /\*\*Explicitly deferred\*\* items[^\n]*carry no ID[^\n]*destination: a ticket, or `none yet`/);
  assert.match(scope, /A non-goal is never part of this work/);
  assert.match(scope, /The tiers only sort the criteria; they add no step and no gate/);
  assert.match(scope, /optional one-line appetite/i);
  assert.match(
    scope,
    /must include:[^\n]*acceptance criteria in Must, Should, and Explicitly deferred tiers, optional appetite/,
  );

  assert.match(alignment, /## Non-Goals\n\n\{Never part of this work\}/);
  for (const heading of [/^### Must$/m, /^### Should$/m, /^### Explicitly deferred$/m, /^## Appetite$/m]) {
    assert.match(alignment, heading);
  }
  assert.match(alignment, /^- \[ \] M1 — /m);
  assert.match(alignment, /^- \[ \] S1 — /m);
  assert.match(alignment, /^- \{Wanted later[^\n]*\} — \{ticket reference, or `none yet`\}$/m);
  assert.match(alignment, /## Appetite\n\n\{Optional, one line/);
  const criteria = alignment.indexOf("## Acceptance Criteria");
  const appetite = alignment.indexOf("## Appetite");
  const classification = alignment.indexOf("## Classification and Risk");
  assert.ok(criteria > 0 && appetite > criteria && classification > appetite, "Appetite follows Acceptance Criteria");
  assert.match(alignment, /tiered acceptance criteria/);
});

test("plan carries tiers into the verification map and returns a tier change to Scope", async () => {
  const [plan, lightweight, full] = await Promise.all([
    read("skills/plan/SKILL.md"),
    read("skills/myflow/templates/lightweight-plan.md"),
    read("skills/plan/templates/full-plan.md"),
  ]);

  assert.match(plan, /Carry each acceptance criterion's tier from Scope/);
  assert.match(plan, /Must criteria are blocking/);
  assert.match(plan, /Should criteria are mapped and checked, but they do not block/);
  assert.match(plan, /List Explicitly deferred items under Explicit Exclusions with their destination; do not map them as work/);
  assert.match(plan, /When the alignment does not tier its criteria, every criterion is Must/);
  assert.match(plan, /Plan does not change a tier\. A tier change is a changed acceptance criterion and returns to Scope/);
  assert.match(plan, /Outcome or acceptance criterion changed, including a criterion's tier → return to Scope/);

  for (const template of [lightweight, full]) {
    assert.match(template, /^\| Tier \| Acceptance criterion \|/m);
    assert.match(template, /^\| \{Must \| Should\} \| \{criterion ID\} \|/m);
    assert.match(template, /^- \{Explicitly deferred item\} — Explicitly deferred, \{ticket reference, or `none yet`\}$/m);
    assert.match(template, /^- \[ \] M1 — /m);
  }
});

test("research, design, and plan implement the optional-specialist and planning handoff", async () => {
  const [research, design, plan, researchTemplate, designTemplate, fullPlanTemplate] =
    await Promise.all([
      read("skills/research/SKILL.md"),
      read("skills/design/SKILL.md"),
      read("skills/plan/SKILL.md"),
      read("skills/research/templates/research.md"),
      read("skills/design/templates/design.md"),
      read("skills/plan/templates/full-plan.md"),
    ]);

  assert.match(research, /optional specialist/i);
  assert.match(research, /workstreams/);
  assert.match(design, /myflow map discover/);
  assert.match(plan, /myflow map discover/);
  assert.match(design, /not mandatory for a lightweight plan/i);
  assert.match(design, /Do not write product source code/);
  assert.match(plan, /Accepts an alignment artifact/);
  assert.match(plan, /design disposition/i);
  assert.match(plan, /Do not require a standalone Design/);
  assert.match(researchTemplate, /Recommended Return/);
  assert.match(designTemplate, /Module, Interface, and Seam Decisions/);
  assert.match(fullPlanTemplate, /## Verification Map/);
});
