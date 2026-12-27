import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(path, "utf8");

const assertSubstantiveLaneContract = (skill) => {
  assertPositiveContract(
    skill,
    /Launch exactly three required fresh-context reviewers in parallel:/i,
    /(?:do not|does not|must not|never) Launch exactly three required fresh-context reviewers in parallel:/i,
  );
  assert.match(skill, /Each lane must return its own evidence from the supplied scope/i);
  assert.match(skill, /Do not accept a pass verdict, checklist, or unsupported assurance as lane evidence/i);
  assert.match(
    skill,
    /Spec Fidelity[^\n]*every acceptance criterion, every phase outcome, and every exclusion/i,
  );
  assert.doesNotMatch(
    skill,
    /(?:may|can|should|optionally) (?:skip|omit|replace|spot-check)[^.]*?(?:lane|review|acceptance criterion|phase outcome|exclusion)/i,
  );
};

const assertOmissionEvidenceContract = (document) => {
  assert.match(document, /omission[^.]*accepted (?:plan|spec)[^.]*(?:file|path):line[^.]*verbatim quote/is);
  assert.match(document, /omission[^.]*nearest expected implementation seam/is);
  assert.match(document, /changed-code evidence[^.]*only when[^.]*code exists/is);
};

const assertPositiveContract = (document, required, forbiddenNegation) => {
  assert.match(document, required);
  assert.doesNotMatch(document, forbiddenNegation);
};

const assertReviewIdentityContract = (document) => {
  assertPositiveContract(
    document,
    /record the run ID and agent identity actually used for each fresh review lane/i,
    /(?:do not|does not|must not|never) record[^.\n]*run ID[^.\n]*agent identity[^.\n]*fresh review lane/i,
  );
  assertPositiveContract(
    document,
    /record the run ID and agent identity actually used for independent P0\/P1 verification/i,
    /(?:do not|does not|must not|never) record[^.\n]*run ID[^.\n]*agent identity[^.\n]*independent P0\/P1 verification/i,
  );
};

// Prose form of the traced gate, for the public documents that summarise Verify.
const assertTracedProseGateContract = (document) => {
  assertPositiveContract(
    document,
    /confirmed P0\/P1 finding blocks only when it traces to a Must criterion, an ADR or architectural rule, or a golden-path correctness, data-integrity, or security failure/i,
    /confirmed P0\/P1[^.;\n]*(?:do not|does not|must not|never)[^.;\n]*block/i,
  );
  assert.match(document, /Untraced P0\/P1 findings[^.;\n]*follow-up/i);
  assert.doesNotMatch(document, /confirmed P0\/P1 findings block/i);
};

// The gate blocks only on confirmed P0/P1 findings that trace to a commitment.
// An untraced confirmed P0/P1 is a follow-up that does not block.
const assertTracedGateContract = (document) => {
  assertPositiveContract(
    document,
    /confirmed P0\/P1 with a trace[^.;\n]*fail/i,
    /confirmed P0\/P1 with a trace[^.;\n]*(?:do not|does not|must not|never)[^.;\n]*(?:fail|block)/i,
  );
  assert.match(
    document,
    /confirmed P0\/P1 with `Trace: none`[^.;\n]*follow-up[^.;\n]*(?:does not block|non-blocking)/i,
  );
  assert.doesNotMatch(
    document,
    /confirmed P0\/P1 with `Trace: none`[^.;\n]*(?:produces|→|is)[^.;\n]*(?:`fail`|\*\*fail\*\*)/i,
  );
  // An unconditional gate (no trace condition) must not come back.
  assert.doesNotMatch(document, /confirmed P0\/P1(?! with)[^.;\n]*(?:produces|→)[^.;\n]*fail/i);
};

const assertTraceFieldContract = (document) => {
  for (const value of [
    "must-criterion <ref>",
    "adr <ref>",
    "architectural-rule <source>",
    "golden-path",
    "none",
  ]) {
    assert.ok(document.includes(value), `missing trace value ${value}`);
  }
  assert.match(document, /correctness[^\n]*data-integrity[^\n]*security/i);
};

const assertIndependentVerificationContract = (document) => {
  assertPositiveContract(
    document,
    /(?:send|require)[^.\n]*P0\/P1[^.\n]*independent verification/i,
    /(?:do not|does not|must not|never) (?:send|require)[^.\n]*P0\/P1[^.\n]*independent verification/i,
  );
};

const assertDeterministicReviewGate = (document) => {
  assertPositiveContract(
    document,
    /confirmed P0\/P1[^.;\n]*(?:produces|→|is)[^.;\n]*fail/i,
    /confirmed P0\/P1[^.;\n]*(?:produces|→|is)[^.;\n]*blocked/i,
  );
  assertPositiveContract(
    document,
    /(?:missing mandatory (?:scope or )?evidence|incomplete scope)[^.;\n]*(?:unavailable|required fresh review unavailable|inconclusive)[^.;\n]*(?:produces|→|is|make)[^.;\n]*blocked/i,
    /(?:missing mandatory (?:scope or )?evidence|incomplete scope)[^.;\n]*(?:unavailable|required fresh review unavailable|inconclusive)[^.;\n]*(?:produces|→|is|make)[^.;\n]*fail/i,
  );
};

const assertExactCommitSetContract = (document) => {
  assertPositiveContract(
    document,
    /commit-list[^.\n]*(?:retain|record|copy|compare|match|require)[^.\n]*exact scope spec[^.\n]*resolved commit set/i,
    /commit-list[^.\n]*(?:do not|does not|must not|never)[^.\n]*(?:retain|record|copy|compare|match|require)[^.\n]*exact scope spec[^.\n]*resolved commit set/i,
  );
  assert.match(document, /range base(?:\/head| and head)[^.\n]*alone[^.\n]*insufficient/i);
};

test("code review pins complete scope through the active range helper", async () => {
  const [skill, packageJson] = await Promise.all([
    read("skills/code-review/SKILL.md"),
    read("package.json"),
  ]);

  assert.match(skill, /node _helpers\/review-range\.mjs/);
  for (const phrase of [
    "scope status",
    "base",
    "tip",
    "dirty state",
    "invalid",
    "empty",
    "blocked",
  ]) {
    assert.match(skill, new RegExp(phrase, "i"));
  }
  assert.match(skill, /changed[- ]files/i);
  assert.match(skill, /read[^.]*patch_path[^.]*reviewer/is);
  assert.match(packageJson, /skills\/code-review\/_helpers\/review-range\.test\.mjs/);
});

test("commit-list provenance is exact across Code-review, Verify, and Close contracts", async () => {
  const documents = await Promise.all([
    read("skills/code-review/SKILL.md"),
    read("skills/code-review/templates/review.md"),
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
    read("skills/close/SKILL.md"),
  ]);

  for (const document of documents) {
    assertExactCommitSetContract(document);
    const mutant = document.replace(
      /commit-list([^.]*)exact scope spec([^.]*)resolved commit set/i,
      "commit-list$1range base and head$2contiguous range",
    );
    assert.throws(() => assertExactCommitSetContract(mutant));
  }

  const reviewTemplate = documents[1];
  assert.match(reviewTemplate, /^resolved_commits:/m);
  assert.match(reviewTemplate, /scope_strategy[^\n]*commit-list/i);
  const validationTemplate = documents[3];
  assert.match(validationTemplate, /Review scope spec/i);
  assert.match(validationTemplate, /Review resolved commit set/i);
});

test("code review requires substantive evidence from all three fresh-context lanes", async () => {
  const skill = await read("skills/code-review/SKILL.md");

  assertSubstantiveLaneContract(skill);
  assert.match(skill, /Correctness and Risk[^\n]*callers[^\n]*failure paths/i);
  assert.match(skill, /Standards and Maintainability[^\n]*mapped rules[^\n]*maintainability/i);
  assert.match(skill, /security checks when/i);
  assert.match(skill, /dependency checks when/i);
  assert.match(skill, /when subagents are unavailable[^.]*fresh session/is);
  assert.match(skill, /missing subagent facility never blocks the review/i);
  assert.match(skill, /lane fails to return[^.]*block rather than silently pass/is);
  assert.doesNotMatch(skill, /two-axis|both sub-agents/i);
});

test("review skill and durable template require actual lane and verifier identities", async () => {
  const documents = await Promise.all([
    read("skills/code-review/SKILL.md"),
    read("skills/code-review/templates/review.md"),
  ]);

  for (const document of documents) {
    assertReviewIdentityContract(document);
    assert.match(document, /locally available agents[^.]*no model matrix/is);

    const withoutLaneIdentity = document.replace(
      /record the run ID and agent identity actually used for each fresh review lane/i,
      "do not record the run ID and agent identity actually used for each fresh review lane",
    );
    const withoutVerifierIdentity = document.replace(
      /record the run ID and agent identity actually used for independent P0\/P1 verification/i,
      "do not record the run ID and agent identity actually used for independent P0/P1 verification",
    );

    for (const mutant of [withoutLaneIdentity, withoutVerifierIdentity]) {
      assert.match(mutant, /run ID/i);
      assert.match(mutant, /agent identity/i);
      assert.throws(() => assertReviewIdentityContract(mutant));
    }
  }
});

test("review contract rejects negated, advisory, rubber-stamped, and incomplete instructions", async () => {
  const skill = await read("skills/code-review/SKILL.md");
  assertSubstantiveLaneContract(skill);

  const mutants = [
    skill.replace(
      "Launch exactly three required fresh-context reviewers in parallel:",
      "You may skip a review lane and launch fresh-context reviewers when useful:",
    ),
    skill.replace(
      "Launch exactly three required fresh-context reviewers in parallel:",
      "Do not Launch exactly three required fresh-context reviewers in parallel:",
    ),
    skill.replace(
      "Each lane must return its own evidence from the supplied scope.",
      "Each lane should return evidence from the supplied scope when practical.",
    ),
    skill.replace(
      "Do not accept a pass verdict, checklist, or unsupported assurance as lane evidence.",
      "Accept a pass verdict or completed checklist as sufficient lane evidence.",
    ),
    skill.replace(
      "every acceptance criterion, every phase outcome, and every exclusion",
      "a representative acceptance criterion and the main outcome",
    ),
  ];

  for (const mutant of mutants) {
    assert.throws(() => assertSubstantiveLaneContract(mutant));
  }
});

test("every retained finding has auditable evidence and deterministic severity", async () => {
  const [skill, template] = await Promise.all([
    read("skills/code-review/SKILL.md"),
    read("skills/code-review/templates/review.md"),
  ]);

  for (const document of [skill, template]) {
    for (const phrase of [
      "stable ID",
      "P0",
      "P1",
      "P2",
      "failure mechanism",
      "affected behavior or requirement",
      "smallest fix",
    ]) {
      assert.match(document, new RegExp(phrase, "i"));
    }
    assertOmissionEvidenceContract(document);
  }
  assertIndependentVerificationContract(skill);
  assert.match(skill, /code and callers/i);
});

test("severity gating and independent verification reject explicit negation", async () => {
  const skill = await read("skills/code-review/SKILL.md");
  assertTracedGateContract(skill);
  assertIndependentVerificationContract(skill);

  const mutants = [
    skill.replace(
      "confirmed P0/P1 with a trace (from loop-back 2 on, with executed evidence and a root-cause tag) → **fail**",
      "confirmed P0/P1 with a trace do not fail",
    ),
    skill.replace(
      /Send provisional P0\/P1 claims to a separate fresh-context verifier for independent verification\./,
      "Do not require provisional P0/P1 claims to receive independent verification.",
    ),
  ];

  assert.match(mutants[0], /P0\/P1[^.\n]*fail/i);
  assert.match(mutants[1], /P0\/P1[^.\n]*independent verification/i);
  assert.throws(() => assertTracedGateContract(mutants[0]));
  assert.throws(() => assertIndependentVerificationContract(mutants[1]));
});

test("finding contract rejects a schema that makes changed-code evidence mandatory for omissions", async () => {
  const skill = await read("skills/code-review/SKILL.md");
  assertOmissionEvidenceContract(skill);

  const mutant = skill
    .replace(/For an omission,[\s\S]*?code exists\./, "Every finding must cite changed file:line and changed code.")
    .replace(/changed-code evidence[^.]*only when[^.]*code exists\./i, "Changed-code evidence is always required.");

  assert.throws(() => assertOmissionEvidenceContract(mutant));
});

test("public workflow contract names the substantive review gate", async () => {
  const documents = await Promise.all([
    read("README.md"),
    read("skills/myflow/references/artifact-and-stage-boundary-contract.md"),
    read("docs/myflow-workflow-status-and-alignment.md"),
  ]);

  for (const document of documents) {
    assert.match(document, /Correctness and Risk/i);
    assert.match(document, /Standards and Maintainability/i);
    assert.match(document, /Spec Fidelity/i);
    assertTracedProseGateContract(document);
    assert.match(document, /P2[^.]*does not block/is);
  }

  const unconditional = documents[0].replace(
    /A confirmed P0\/P1 finding blocks only when it traces to[^.]*\./,
    "Confirmed P0/P1 findings block.",
  );
  assert.throws(() => assertTracedProseGateContract(unconditional));
});

test("review skill and template use sentence-case headings without em dashes", async () => {
  const [skill, template] = await Promise.all([
    read("skills/code-review/SKILL.md"),
    read("skills/code-review/templates/review.md"),
  ]);

  assert.match(skill, /^# Code review$/m);
  assert.doesNotMatch(skill, /^# Code Review$/m);
  for (const heading of [
    "# Code review: {scope}",
    "## Provenance and scope",
    "## Lane evidence",
    "## Retained findings",
    "## Finding verification",
    "## Review verdict",
  ]) {
    assert.match(template, new RegExp(`^${heading.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&")}$`, "m"));
  }
  assert.doesNotMatch(skill, /—/);
  assert.doesNotMatch(template, /—/);
  assert.doesNotMatch(template, /^## (?:Provenance and Scope|Lane Evidence|Retained Findings|Finding Verification|Review Verdict)$/m);
});

test("review fail and blocked outcomes cannot be swapped or weakened", async () => {
  const documents = await Promise.all([
    read("skills/code-review/SKILL.md"),
    read("skills/code-review/templates/review.md"),
  ]);

  for (const document of documents) {
    assertDeterministicReviewGate(document);
    const swappedFail = document.replace(/confirmed P0\/P1([^.;\n]*)(?:fail)/i, "confirmed P0/P1$1blocked");
    const swappedBlocked = document.replace(
      /((?:missing mandatory (?:scope or )?evidence|incomplete scope)[^.;\n]*(?:unavailable|required fresh review unavailable|inconclusive)[^.;\n]*)(?:blocked)/i,
      "$1fail",
    );
    for (const mutant of [swappedFail, swappedBlocked]) {
      assert.match(mutant, /confirmed P0\/P1/i);
      assert.match(mutant, /blocked/i);
      assert.throws(() => assertDeterministicReviewGate(mutant));
    }
  }
});

test("review gate and durable artifact are explicit", async () => {
  const [skill, template, validationTemplate] = await Promise.all([
    read("skills/code-review/SKILL.md"),
    read("skills/code-review/templates/review.md"),
    read("skills/verify/templates/validation.md"),
  ]);

  assertTracedGateContract(skill);
  assert.match(skill, /P2[^.]*does not block/is);
  assert.match(skill, /missing mandatory evidence[^.]*blocked/is);
  assert.match(skill, /workstream[^.]*verify\//is);
  assert.match(skill, /validation report[^.]*link/is);

  for (const phrase of [
    "Accepted plan",
    "Scope status",
    "Range base",
    "Range head",
    "Dirty state",
    "In-scope files",
    "Lane Evidence",
    "Finding Verification",
    "Review verdict",
  ]) {
    assert.match(template, new RegExp(phrase, "i"));
  }
  for (const phrase of [
    "Correctness and Risk",
    "Standards and Maintainability",
    "Spec Fidelity",
    "Confirmed P0/P1 with a trace",
    "Follow-up P0/P1",
    "Retained P2",
  ]) {
    assert.match(validationTemplate, new RegExp(phrase, "i"));
  }
});

test("the gate fails only on traced findings across code review and Verify", async () => {
  const documents = await Promise.all([
    read("skills/code-review/SKILL.md"),
    read("skills/code-review/templates/review.md"),
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
  ]);

  for (const document of documents) {
    assertTracedGateContract(document);

    const withoutTraceCondition = document.replace(/confirmed P0\/P1 with a trace/gi, "confirmed P0/P1");
    const untracedFails = document.replace(
      /(confirmed P0\/P1 with `Trace: none`)[^;\n]*/i,
      "$1 produces `fail`",
    );
    for (const mutant of [withoutTraceCondition, untracedFails]) {
      assert.notEqual(mutant, document);
      assert.throws(() => assertTracedGateContract(mutant));
    }
  }
});

test("P0/P1 findings carry a trace that the verifier confirms", async () => {
  const [skill, template] = await Promise.all([
    read("skills/code-review/SKILL.md"),
    read("skills/code-review/templates/review.md"),
  ]);

  for (const document of [skill, template]) assertTraceFieldContract(document);
  assert.match(template, /^- \*\*Trace:\*\*[^\n]*required for P0\/P1/m);
  assert.match(template, /\| Confirmed trace \|/);
  assert.match(skill, /When an alignment does not tier its criteria, every criterion counts as Must/);
  assert.doesNotMatch(skill, /Until acceptance criteria are tiered/i);
  assert.match(skill, /severe security or data-loss risk[^.]*even when it is uncommon/i);
  assert.match(skill, /verifier[\s\S]*?checks the trace[^.]*records the trace it confirms[^.]*`none`/i);
  assert.match(skill, /Do not change severity merely to alter the gate/i);
  assert.match(skill, /Code review only classifies findings\. It files no tickets; Verify files/i);
});

const assertDeltaReviewContract = (skill) => {
  assert.match(skill, /review that delta as a `delta` review and record the previous artifact as `prior_review`/);
  assert.match(skill, /A review of the whole implementation is a `full` review/);
  assert.match(skill, /loop-back number, which sets the bar but not the review kind/);
  assert.match(skill, /implementation commits made since the last review that was not blocked/);
  assert.match(skill, /Correctness and Risk looks for regressions the fix caused/);
  assert.match(skill, /Standards and Maintainability reviews the delta/);
  assert.match(
    skill,
    /Spec Fidelity re-checks every blocking finding still `open` anywhere in the review chain by its stable ID and records `resolved`, `open`, or `deferred`/,
  );
  assertPositiveContract(
    skill,
    /An `open` finding blocks under the same loop-back bar as a new one/,
    /An `open` finding (?:does not block|is a follow-up|stays blocking)/,
  );
  assert.match(skill, /an earlier blocking finding recorded as `open` → \*\*fail\*\*, under the same loop-back bar/);
};

// A blocked review is redone over the same scope and never joins the chain (CR-003).
const assertBlockedRedoContract = (skill) => {
  assertPositiveContract(
    skill,
    /A blocked review is redone over the same scope with the same `prior_review`; it is never a link in the review chain/,
    /A blocked review is (?:a link|kept) in the review chain/,
  );
};

// A recorded decision can defer findings; a deferred finding does not block (CR-002).
const assertDeferredGateContract = (skill) => {
  assert.match(skill, /- a finding a recorded decision defers → \*\*deferred\*\*, a follow-up that does not block;/);
  assert.match(skill, /Verify also gives any recorded decision that defers findings/);
};

test("delta review re-checks every open finding in the chain by ID", async () => {
  const [skill, template] = await Promise.all([
    read("skills/code-review/SKILL.md"),
    read("skills/code-review/templates/review.md"),
  ]);

  assertDeltaReviewContract(skill);
  assert.match(template, /^review_kind: \{full \| delta\}$/m);
  assert.match(template, /^prior_review: \{path to the last review that was not blocked/m);
  // Outside Verify there is no loop-back number.
  assert.match(template, /^loop_back: \{[^\n]*n\/a outside Verify\}$/m);
  assert.match(template, /^## Prior findings$/m);
  assert.match(
    template,
    /re-checks every blocking finding still `open` anywhere in the review chain by its stable ID\. An `open` finding blocks under the same loop-back bar as a new one/,
  );
  assert.match(template, /\| `\{ID\}` \| \{resolved \/ open \/ deferred\} \|/);
  for (const document of [skill, template]) assert.doesNotMatch(document, /stays blocking/);

  const mutants = [
    skill.replace("An `open` finding blocks under the same loop-back bar as a new one", "An `open` finding stays blocking"),
    skill.replace("anywhere in the review chain", "in the previous review"),
    skill.replace("since the last review that was not blocked", "since the previous review"),
  ];
  for (const mutant of mutants) {
    assert.notEqual(mutant, skill);
    assert.throws(() => assertDeltaReviewContract(mutant));
  }
});

test("a blocked review is redone over the same scope and a deferred finding does not block", async () => {
  const skill = await read("skills/code-review/SKILL.md");
  assertBlockedRedoContract(skill);
  assertDeferredGateContract(skill);
  assertTracedGateContract(skill);

  const blockedMutants = [
    skill.replace("it is never a link in the review chain", "it is a link in the review chain"),
    skill.replace("redone over the same scope with the same `prior_review`", "taken as the previous review"),
  ];
  for (const mutant of blockedMutants) {
    assert.notEqual(mutant, skill);
    assert.throws(() => assertBlockedRedoContract(mutant));
  }
  const deferMutant = skill.replace("→ **deferred**, a follow-up that does not block", "→ **fail**");
  assert.notEqual(deferMutant, skill);
  assert.throws(() => assertDeferredGateContract(deferMutant));
});

test("from loop-back 2 on, a traced finding blocks only with executed evidence and a root-cause tag", async () => {
  const [skill, template] = await Promise.all([
    read("skills/code-review/SKILL.md"),
    read("skills/code-review/templates/review.md"),
  ]);

  for (const document of [skill, template]) {
    for (const tag of ["ac-ambiguous", "edge-case-boundary-unclear", "fix-regression", "review-missed", "plan-wrong", "other"]) {
      assert.ok(document.includes(tag), `missing root-cause tag ${tag}`);
    }
    assert.match(document, /failing test, or (?:a )?reproduction[^\n]*command and observed output/);
  }
  assert.match(
    skill,
    /- from loop-back 2 on, a traced finding without executed evidence and a root-cause tag → \*\*follow-up\*\*, which does not block;/,
  );
  assert.match(skill, /Verify also gives the loop-back number/);
  assert.match(template, /^- \*\*Root-cause tag:\*\*/m);
  assert.match(template, /^- \*\*Executed evidence:\*\*[^\n]*loop-back 2/m);
  // The bar adds a clause; the traced gate itself is unchanged.
  assertTracedGateContract(skill);
});

// At loop-back 2 and later, the fail rule itself carries the evidence bar, and the template's gate basis says so (CR-105).
test("the fail rule carries the loop-back 2 bar and the gate basis lists its exceptions", async () => {
  const [skill, template] = await Promise.all([
    read("skills/code-review/SKILL.md"),
    read("skills/code-review/templates/review.md"),
  ]);
  const assertPrecedence = (skillText, templateText) => {
    assert.match(
      skillText,
      /^- confirmed P0\/P1 with a trace \(from loop-back 2 on, with executed evidence and a root-cause tag\) → \*\*fail\*\*;$/m,
    );
    assert.match(
      templateText,
      /^- Gate basis: confirmed P0\/P1 with a trace produces `fail`, from loop-back 2 on only with executed evidence and a root-cause tag; an earlier blocking finding still `open` blocks under the same loop-back bar; a finding a recorded decision defers is `deferred`, which does not block;/m,
    );
  };
  assertPrecedence(skill, template);
  assertTracedGateContract(template);

  const mutants = [
    [skill.replace(" (from loop-back 2 on, with executed evidence and a root-cause tag)", ""), template],
    [skill, template.replace(", from loop-back 2 on only with executed evidence and a root-cause tag", "")],
    [skill, template.replace(" an earlier blocking finding still `open` blocks under the same loop-back bar;", "")],
  ];
  for (const [mutantSkill, mutantTemplate] of mutants) {
    assert.ok(mutantSkill !== skill || mutantTemplate !== template);
    assert.throws(() => assertPrecedence(mutantSkill, mutantTemplate));
  }
});

// Only a Must criterion is a `must-criterion` trace; a missed Should criterion never blocks on its own (MF-3).
const assertShouldNeverBlocksContract = (skill) => {
  assert.match(skill, /- `must-criterion <ref>`: a Must acceptance criterion, cited by its alignment ID, such as `M2`, or by its position or quoted text when the alignment has no IDs\./);
  assertPositiveContract(
    skill,
    /A missed Should criterion is never a `must-criterion` trace\. Unless another trace holds on its own, it takes `Trace: none` and is a follow-up that does not block\./,
    /Should criterion[^.\n]*(?:counts as Must|is a `must-criterion` trace|blocks|→ \*\*fail\*\*)/i,
  );
  assert.match(skill, /When an alignment does not tier its criteria, every criterion counts as Must/);
  assert.match(
    skill,
    /Spec Fidelity[^\n]*every acceptance criterion, every phase outcome, and every exclusion[^\n]*Explicitly deferred items count as exclusions: building one is scope creep, which blocks only through a trace of its own/,
  );
};

test("a missed Should criterion is a follow-up and untiered criteria count as Must", async () => {
  const skill = await read("skills/code-review/SKILL.md");
  assertShouldNeverBlocksContract(skill);

  const mutants = [
    skill.replace("is never a `must-criterion` trace", "counts as Must"),
    skill.replace("it takes `Trace: none` and is a follow-up that does not block", "it takes `must-criterion` and blocks"),
    skill.replace("When an alignment does not tier its criteria, every criterion", "Every Must criterion"),
    skill.replace("cited by its alignment ID, such as `M2`", "cited by any criterion"),
    skill.replace("Explicitly deferred items count as exclusions: building one is scope creep, which blocks only through a trace of its own", "Explicitly deferred items are ignored"),
  ];
  for (const mutant of mutants) {
    assert.notEqual(mutant, skill);
    assert.throws(() => assertShouldNeverBlocksContract(mutant));
  }
});
