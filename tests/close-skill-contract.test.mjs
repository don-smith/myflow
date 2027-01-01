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
// Earlier links may fail; only the last must pass or have its remaining blockers deferred by a cited decision.
const assertReviewChainContract = (close) => {
  assert.match(close, /Without a loop-back, confirm the linked review artifact exists/);
  assert.match(close, /review chain: the last full review plus each later delta review, each naming the one before it as `prior_review`/i);
  assert.match(close, /A blocked review is never a link/);
  assert.match(close, /together their scopes cover the exact implementation scope in the final Verify report, its `Implementation scope`/i);
  assert.match(close, /Earlier links may fail; the last review in the chain passes, or its only remaining blockers are deferred by a recorded decision that the final Verify report cites/);
  assert.match(close, /resolved commit set to match for each link/i);
  // A failing last link still closes when it meets the defer rule (CR-106).
  assert.match(close, /in a chain, failing applies to the last link unless it meets the defer rule/);
  assert.match(
    close,
    /A chain whose scopes do not cover the implementation scope, or whose last review neither passes nor meets that defer rule, also prevents Close/,
  );
  assert.doesNotMatch(close, /chain whose scopes do not cover[^.\n]*(?:does not|never|may) prevent Close/i);
};

test("Close accepts a covering chain with failed earlier links and rejects one that does not cover the Implementation scope", async () => {
  const [close, template] = await Promise.all([
    readFile("skills/close/SKILL.md", "utf8"),
    readFile("skills/verify/templates/validation.md", "utf8"),
  ]);
  assertReviewChainContract(close);
  // The single-review refusal still applies.
  assert.match(close, /missing[^.\n]*failing[^.\n]*mismatched[^.\n]*review evidence[^.\n]*prevents Close/i);
  // The report anchors the coverage check.
  assert.match(template, /^- Implementation scope: `\{exact spec of every phase and corrective commit\}`$/m);

  const mutants = [
    close.replace("also prevents Close", "does not prevent Close"),
    close.replace("together their scopes cover the exact implementation scope in the final Verify report", "each link stands alone"),
    close.replace("the last review in the chain passes", "any review in the chain passes"),
    close.replace("Earlier links may fail; ", ""),
    close.replace("deferred by a recorded decision that the final Verify report cites", "deferred"),
    close.replace("A blocked review is never a link. ", ""),
    close.replace("failing applies to the last link unless it meets the defer rule", "failing applies to the last link"),
  ];
  for (const mutant of mutants) {
    assert.notEqual(mutant, close);
    assert.throws(() => assertReviewChainContract(mutant));
  }
});

test("Close offers to close the workstream ticket and acts only on a yes", async () => {
  const close = await readFile("skills/close/SKILL.md", "utf8");
  assert.match(
    close,
    /When `workstream\.md` names a `ticket`, offer to set it to `done` and add the closeout reference through the `cloudless` skill\. Act only on the person's yes/,
  );
});

test("tracked follow-ups go to tickets; learning artifacts and tabled notes hold learnings only", async () => {
  const close = await readFile("skills/close/SKILL.md", "utf8");
  assert.match(close, /Every tracked follow-up has a ticket destination in the tracker the repository map names/);
  assert.match(close, /A learning artifact or a tabled note holds learnings only, never tracked work/);
  assert.doesNotMatch(close, /destination \(new Scope, mapped backlog, learning artifact, or conscious drop\)/);
});

test("Close mentions that MyFlow does not sync artifacts only when no sync is set up for the MyFlow home", async () => {
  const close = await readFile("skills/close/SKILL.md", "utf8");
  const sentence = close.split("\n").find((line) => /does not sync artifacts/.test(line));
  assert.ok(sentence, "Close mentions that MyFlow does not sync artifacts");
  assert.match(sentence, /when the person has not set up a sync for the MyFlow home/i);
  assert.doesNotMatch(close, /no longer syncs/i);
});

test("Close reads the acceptance criteria by the alignment document reference rule", async () => {
  const close = await readFile("skills/close/SKILL.md", "utf8");
  assert.match(
    close,
    /Read the acceptance criteria by the alignment document reference rule in `\.\.\/myflow\/references\/artifact-and-stage-boundary-contract\.md`/,
  );
  assert.ok(!close.includes("whose frontmatter has `workstream: <id>`"), "Close points to the rule without restating it");
});

test("Close accepts the approved Verify report as the destination for report-only follow-ups when no tracker is mapped", async () => {
  const close = await readFile("skills/close/SKILL.md", "utf8");
  assert.match(
    close,
    /When the map names no tracker, "Verify report \(report-only, approved by <decision owner>\)" is the destination for the follow-ups the decision owner approved/,
  );
});

test("Close names the project context pages it updated, and changes them only with agreement", async () => {
  const close = await readFile("skills/close/SKILL.md", "utf8");
  assert.match(close, /\*\*Project context\*\* start page[^\n]*after the developer agrees[^\n]*Keep requirement IDs/);
  assert.match(close, /every project context page updated \(or `none needed`, with the reason\)/);
});
