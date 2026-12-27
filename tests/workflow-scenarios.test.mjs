import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(path, "utf8");

test("public workflow documentation agrees on resolver, stages, and telemetry", async () => {
  const [readme, contract, status, scenarios, myflow] = await Promise.all([
    read("README.md"),
    read("skills/myflow/references/artifact-and-stage-boundary-contract.md"),
    read("docs/myflow-workflow-status-and-alignment.md"),
    read("tests/fixtures/workflow-scenarios.md"),
    read("skills/myflow/SKILL.md"),
  ]);
  for (const document of [readme, contract, status]) {
    assert.match(document, /Scope → Plan → Implement → Verify → Close/);
    assert.match(document, /resolve-repository-map\.mjs|repository-map resolver/i);
  }
  assert.match(readme, /non-blocking/i);
  for (const scenario of ["Trivial", "Medium", "Structural"]) {
    const section = scenarios.split(`## ${scenario}`)[1].split("\n## ")[0];
    for (const field of ["Resolved map", "Workstream artifact", "Stage handoffs", "Correction", "Manual evidence"]) {
      assert.match(section, new RegExp(`${field}:`, "i"));
    }
  }
  for (const scenario of ["Medium", "Structural"]) {
    const section = scenarios.split(`## ${scenario}`)[1].split("\n## ")[0];
    for (const stage of ["Onboard", "Scope", "Plan", "Implement", "Verify", "Close"]) {
      assert.match(section, new RegExp(`\\| ${stage} \\|`));
    }
    assert.match(section, /same parent session/i);
    assert.match(section, /linked passing review evidence/i);
  }
  for (const document of [readme, contract, status, myflow]) {
    assert.match(document, /same parent session/i);
    assert.match(document, /recovery\/rehydration/i);
    assert.match(document, /linked passing review evidence/i);
  }
  assert.match(myflow, /only applicable/i);
  assert.match(myflow, /`myflow journal`/);
  assert.doesNotMatch(myflow, /After documentation, status, learning, retrospective/i);
  assert.doesNotMatch(myflow, /Resolve all tabled items/i);
});

test("public documents agree on the traced gate and the third loop-back escalation", async () => {
  const [readme, contract, myflow, site] = await Promise.all([
    read("README.md"),
    read("skills/myflow/references/artifact-and-stage-boundary-contract.md"),
    read("skills/myflow/SKILL.md"),
    read("docs/index.html"),
  ]);
  for (const document of [readme, contract, myflow]) {
    assert.match(document, /confirmed P0\/P1 finding blocks only when it traces to/i);
    assert.match(document, /third loop-back is a decision request[^.]*blocked[^.]*decision owner[^.]*fix[^.]*defer[^.]*cut/i);
    assert.match(document, /never a pass/i);
    assert.match(document, /`verify` skill/);
  }
  for (const document of [readme, contract, myflow, site]) {
    assert.doesNotMatch(document, /Confirmed P0(?:\/| and )P1 findings block/i);
    assert.doesNotMatch(document, /After a loop-back, review covers only the fix\./);
  }
  // The overview states the same policy in its own words; tolerate its wording and line wrapping.
  const text = site.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(text, /independent verification/i);
  assert.match(text, /second[^.]*executed evidence[^.]*root-cause tag/i);
  assert.match(text, /third[^.]*(?:pauses|blocked)[^.]*decision owner[^.]*fix, defer, or cut/i);
  assert.match(text, /never a pass/i);
  // A Verify report can end in a decision request, not only Close or a corrective loop.
  assert.match(contract, /^\| Verify \|[^\n]*\| Close, a corrective loop, or a decision request \|$/m);
});
