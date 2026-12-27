import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Close is resolver-aware, proportionate, and resumable", async () => {
  const close = await readFile("skills/close/SKILL.md", "utf8");
  for (const phrase of [
    "myflow map discover",
    "validation report",
    "<workstream-id>/close/",
    "proportionate",
    "closeout summary",
    "final closeout commit",
    "integration decision",
    "follow-up destination",
    "myflow stage",
    "myflow journal",
    "enter --stage Close --activity closeout",
    "stage-completed",
    "workstream-closed",
    "references/stage-boundary.md",
  ]) assert.match(close, new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
  assert.doesNotMatch(close, /node \.\.\/|_shared|repo-store|eight|AGENTS\.md|must be empty/i);
  assert.match(close, /`exit --terminal-reason workstream-closed`/);
});

// After a loop-back, Close accepts a review chain only when it covers the whole implementation.
const assertReviewChainContract = (close) => {
  assert.match(close, /review chain: the last full review plus each later delta review, each naming the one before it as `prior_review`/i);
  assert.match(close, /together their scopes cover the exact implementation scope in the final Verify report/i);
  assert.match(close, /the last review in the chain passes/i);
  assert.match(close, /resolved commit set to match for each link/i);
  assert.match(close, /A chain whose scopes do not cover the implementation scope, or whose last review does not pass, also prevents Close/);
  assert.doesNotMatch(close, /chain whose scopes do not cover[^.\n]*(?:does not|never|may) prevent Close/i);
};

test("Close accepts a covering review chain and rejects one that does not cover the scope", async () => {
  const close = await readFile("skills/close/SKILL.md", "utf8");
  assertReviewChainContract(close);
  // The single-review refusal still applies.
  assert.match(close, /missing[^.\n]*failing[^.\n]*mismatched[^.\n]*review evidence[^.\n]*prevents Close/i);

  const mutants = [
    close.replace("also prevents Close", "does not prevent Close"),
    close.replace("together their scopes cover the exact implementation scope in the final Verify report", "each link stands alone"),
    close.replace("the last review in the chain passes", "any review in the chain passes"),
  ];
  for (const mutant of mutants) {
    assert.notEqual(mutant, close);
    assert.throws(() => assertReviewChainContract(mutant));
  }
});
