import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(path, "utf8");
const READ_RULE = "whose frontmatter has `workstream: <id>`";

test("Plan reads the acceptance criteria by the alignment document reference rule", async () => {
  const plan = await read("skills/plan/SKILL.md");
  assert.match(plan, /alignment document reference rule in `\.\.\/myflow\/references\/artifact-and-stage-boundary-contract\.md`/);
  assert.ok(!plan.includes(READ_RULE), "Plan points to the rule without restating it");
});

test("Plan won't mark a plan ready while a UI change has no mock-up", async () => {
  const plan = await read("skills/plan/SKILL.md");
  assert.match(
    plan,
    /Do not mark the plan `ready` while `ui_changes: yes` and `ui_mockup` is empty or `none`, in the shared document or, when there is none, the Scope record/,
  );
});

test("both plan templates carry the UI mock-up gate in their checklist", async () => {
  for (const path of ["skills/plan/templates/full-plan.md", "skills/myflow/templates/lightweight-plan.md"]) {
    const template = await read(path);
    assert.match(
      template,
      /^- \[ \] UI mock-up: `ui_changes: no`, or `ui_mockup` links the mock-up — a plan with `ui_changes: yes` and no mock-up is not `ready`$/m,
      path,
    );
  }
});
