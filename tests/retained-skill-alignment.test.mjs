import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const mapConsumers = [
  "skills/domain-modeling/SKILL.md",
  "skills/research/SKILL.md",
  "skills/handoff/SKILL.md",
];

test("retained map consumers use the resolver and avoid retired helper dependencies", async () => {
  for (const path of mapConsumers) {
    const skill = await readFile(path, "utf8");
    assert.match(skill, /myflow map discover/);
    assert.doesNotMatch(skill, /node \.\.\//);
    assert.doesNotMatch(skill, /_shared\/repo-store\.mjs/);
  }
});
