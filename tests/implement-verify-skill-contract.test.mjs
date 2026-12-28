import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(path, "utf8");

const assertRequiredExecuteNowClause = (document, target) => {
  const clauses = document.split(/\n|(?<=[.!?])\s+/).filter((clause) => target.test(clause));
  assert.ok(
    clauses.some(
      (clause) =>
        /\bread\b/i.test(clause) &&
        /\bexecute\b/i.test(clause) &&
        /\b(?:immediately|current run)\b/i.test(clause) &&
        !/\b(?:do not|don't|must not|may|might|can|could|should|optionally|when useful|when convenient)\b/i.test(
          clause,
        ),
    ),
    `expected a mandatory execute-now clause for ${target}`,
  );
};

const assertCorrectivePhaseContract = (document) => {
  const clauses = document.split(/\n|(?<=[.!?])\s+/);
  assert.ok(
    clauses.some(
      (clause) =>
        /failed Verify/i.test(clause) &&
        /all original phases are complete/i.test(clause) &&
        /one bounded corrective phase/i.test(clause) &&
        /linked findings/i.test(clause) &&
        !/(?:do not|does not|must not|never|may|might|can|could|should|optionally)/i.test(clause),
    ),
    "expected a mandatory failed-Verify corrective-phase clause",
  );
  assert.match(document, /fresh-context implementation subagent[^.]*corrective phase/is);
  assert.match(document, /corrective phase[^.]*commit[^.]*checkpoint[^.]*immediately[^.]*complete Verify/is);
};

test("Implement records resolver-aware phase checkpoints before Verify", async () => {
  const implement = await read("skills/implement/SKILL.md");
  for (const phrase of [
    "myflow map discover",
    "accepted plan",
    "commit hash",
    "automated evidence",
    "outstanding manual verification",
    "next phase",
    "<workstream-id>/verify/",
  ]) {
    assert.match(implement, new RegExp(phrase, "i"));
  }
});

test("Implement exits and Verify enters without a feedback question", async () => {
  const [implement, verify] = await Promise.all([
    read("skills/implement/SKILL.md"),
    read("skills/verify/SKILL.md"),
  ]);

  assert.match(implement, /myflow stage/);
  assert.match(implement, /After the last phase: `exit`\./);
  for (const document of [implement, verify]) {
    // The failure rules are stated once, in the reference both skills cite.
    assert.match(document, /references\/stage-boundary\.md/);
  }
});

test("Implement delegates every phase through a fresh context", async () => {
  const implement = await read("skills/implement/SKILL.md");

  for (const phrase of [
    "exactly one fresh-context implementation subagent",
    "sequentially",
    "completion summary",
    "do not implement a phase directly in the orchestrator",
  ]) {
    assert.match(implement, new RegExp(phrase, "i"));
  }
});

test("MyFlow skills resolve repository maps through the myflow command", async () => {
  const implement = await read("skills/implement/SKILL.md");

  assert.doesNotMatch(implement, /node skills\/myflow\/scripts\/resolve-repository-map\.mjs/);
  assert.doesNotMatch(implement, /node \.\.\//);
  assert.match(implement, /`myflow map discover --cwd <git-root>`/);
  assert.doesNotMatch(implement, /installed MyFlow package/i);
});

test("failed Verify creates one bounded corrective phase after original phases complete", async () => {
  const [implement, myflow, boundary] = await Promise.all([
    read("skills/implement/SKILL.md"),
    read("skills/myflow/SKILL.md"),
    read("skills/myflow/references/artifact-and-stage-boundary-contract.md"),
  ]);

  for (const document of [implement, myflow, boundary]) assertCorrectivePhaseContract(document);
});

test("corrective-phase contract rejects token-preserving negation and advisory wording", async () => {
  const implement = await read("skills/implement/SKILL.md");
  assertCorrectivePhaseContract(implement);
  const clause = implement
    .split(/\n|(?<=[.!?])\s+/)
    .find((candidate) => /failed Verify/i.test(candidate) && /one bounded corrective phase/i.test(candidate));
  assert.ok(clause);

  for (const mutantClause of [`Do not ${clause}`, `You may ${clause} when useful`]) {
    const mutant = implement.replace(clause, mutantClause);
    for (const token of ["failed Verify", "all original phases are complete", "one bounded corrective phase", "linked findings"]) {
      assert.match(mutant, new RegExp(token, "i"));
    }
    assert.throws(() => assertCorrectivePhaseContract(mutant));
  }
});

test("Implement enters Verify immediately in the same parent session", async () => {
  const implement = await read("skills/implement/SKILL.md");

  for (const phrase of [
    "same parent session",
    "../verify/SKILL.md",
    "relative to this installed",
    "read",
    "execute",
    "immediately",
    "recovery/rehydration only",
  ]) {
    assert.match(implement, new RegExp(phrase, "i"));
  }
  assertRequiredExecuteNowClause(implement, /\.\.\/verify\/SKILL\.md/i);
  assert.doesNotMatch(implement, /Start Verify with:\s*```text\s*\/skill:verify/i);
  assert.doesNotMatch(implement, /ask (?:the )?developer to (?:invoke|run|start).*verify/i);
});

test("Implement-to-Verify contract rejects negated and advisory-only execution clauses", async () => {
  const implement = await read("skills/implement/SKILL.md");
  const clause =
    "resolve `../verify/SKILL.md` relative to this installed `skills/implement/SKILL.md`, read it, and execute its instructions immediately with the accepted-plan path";

  const mutants = [
    implement.replace(clause, `do not ${clause}`),
    implement.replace(clause, `you may ${clause} when useful`),
  ];

  for (const mutant of mutants) {
    for (const token of ["../verify/SKILL.md", "read", "execute", "immediately"]) {
      assert.match(mutant, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
    }
    assert.throws(() => assertRequiredExecuteNowClause(mutant, /\.\.\/verify\/SKILL\.md/i));
  }
});

test("Verify consumes workstream evidence and executes code review now", async () => {
  const [verify, template, review] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
    read("skills/code-review/SKILL.md"),
  ]);

  for (const phrase of [
    "myflow map discover",
    "workstream.md",
    "<workstream-id>/verify/",
    "../code-review/SKILL.md",
    "relative to this installed",
    "read",
    "execute",
    "immediately",
    "current run",
    "exact implementation range",
    "accepted plan as the spec",
    "manual-verification brief",
    "implementation defect returns to Implement",
    "plan returns to Plan",
  ]) {
    assert.match(verify, new RegExp(phrase, "i"));
  }
  assert.match(
    verify,
    /first implementation commit has no parent[^.]*empty-tree\.\.<final implementation commit>/i,
  );
  assert.match(verify, /Pass code-review the scope the review kind selects[^.]*accepted plan as the spec/);
  assert.doesNotMatch(verify, /_shared|\.myflow\/artifacts|\/skill:revise|mandatory Stage 4 gate/i);
  assert.match(template, /Criterion Coverage/);
  assert.match(template, /Review Evidence/);
  assert.match(template, /Review artifact/);
  assert.match(template, /Accepted plan/);
  assert.match(template, /Review range base/);
  assert.match(
    template,
    /Review range base:[^\n]*first implementation commit parent[^\n]*empty-tree hash[^\n]*root-inclusive scope/i,
  );
  assert.match(template, /Review range head/);
  assert.match(template, /Review verdict/);
  assert.match(template, /Manual Verification Brief/);
  assert.match(template, /Owner-Correct Next Action/);
  assert.match(review, /myflow map discover/);
  assert.match(review, /unavailable/i);
  assertRequiredExecuteNowClause(verify, /\.\.\/code-review\/SKILL\.md/i);
});

test("Verify maps review verdicts and frontmatter status deterministically", async () => {
  const [verify, template] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
  ]);

  const assertMapping = (document) => {
    assert.match(document, /confirmed P0\/P1 with a trace[^.;\n]*validation verdict[^.;\n]*fail/i);
    assert.match(document, /confirmed P0\/P1 with `Trace: none` is a follow-up, which does not block/i);
    assert.doesNotMatch(document, /confirmed P0\/P1(?! with)[^.;\n]*validation verdict[^.;\n]*fail/i);
    assert.match(document, /missing mandatory scope or evidence[^.\n]*unavailable lane[^.\n]*inconclusive verifier[^.\n]*validation verdict[^.\n]*blocked/i);
    assert.match(document, /frontmatter status[^.\n]*ready[^.\n]*only[^.\n]*pass[^.\n]*blocked[^.\n]*fail[^.\n]*blocked/i);
  };

  for (const document of [verify, template]) {
    assertMapping(document);
    const mutants = [
      document.replace(/confirmed P0\/P1([^.\n]*validation verdict[^.\n]*)fail/i, "confirmed P0/P1$1blocked"),
      document.replace(
        /missing mandatory scope or evidence([^.\n]*validation verdict[^.\n]*)blocked/i,
        "missing mandatory scope or evidence$1fail",
      ),
      document.replace(/frontmatter status([^.\n]*)ready([^.\n]*)only([^.\n]*)pass/i, "frontmatter status$1blocked$2only$3pass"),
      document.replace("confirmed P0/P1 with a trace produces", "confirmed P0/P1 produces"),
      document.replace("confirmed P0/P1 with `Trace: none` is a follow-up, which does not block", "confirmed P0/P1 with `Trace: none` produces validation verdict `fail`"),
    ];
    for (const mutant of mutants) assert.notEqual(mutant, document);
    for (const mutant of mutants) assert.throws(() => assertMapping(mutant));
  }
});

test("Verify proposes a disposition per follow-up and files only what the decision owner keeps", async () => {
  const [verify, template] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
  ]);

  // The default proposal is the earlier automatic rule.
  assert.match(verify, /Propose a disposition for each follow-up, and the decision owner confirms or changes it/);
  for (const disposition of ["dismiss", "group", "individual"]) assert.match(verify, new RegExp(`\\*\\*${disposition}\\*\\*`));
  assert.match(verify, /\*\*dismiss\*\* \(untracked\)/);
  assert.match(verify, /\*\*group\*\* \(named findings in one ticket\)/);
  assert.match(verify, /The default proposal: one ticket for each follow-up P0\/P1/i);
  assert.match(verify, /retained P2 findings that are not fixed into one cumulative ticket per workstream, at low priority and unassigned/i);
  assert.match(verify, /File only what the decision owner keeps, in the tracker the repository map names, and link each ticket back to the workstream/i);
  assert.match(verify, /reference in `workstream\.md`; when a reference is already there, update that ticket instead of creating another/i);
  assert.match(verify, /The report's Follow-ups section lists each finding with its disposition and ticket reference, or `dismissed by <decision owner>`/);
  assert.match(verify, /Work Verify discovers that the accepted plan does not cover is a follow-up the same way, with its own ticket as the default proposal/);
  assert.doesNotMatch(verify, /an issue tracker/i);
  assert.doesNotMatch(verify, /^- File follow-ups in the tracker/m);

  assert.match(template, /^## Follow-ups$/m);
  assert.match(template, /^\| Finding \| Kind \| Proposed \| Disposition \| Ticket reference \|$/m);
  assert.match(template, /\{dismiss \| group \| individual\}/);
  assert.match(template, /dismissed by \{decision owner\}/);
  assert.match(template, /each ticket links back to the workstream/i);
  assert.match(template, /Follow-up P0\/P1/i);
  assert.match(template, /Cumulative P2 ticket:[^\n]*workstream\.md/i);
});

test("Verify keeps report-only follow-ups only with the decision owner's approval", async () => {
  const [verify, template] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
  ]);

  assert.match(
    verify,
    /When the map names no tracker, ask the decision owner's explicit approval before writing the follow-ups only into the report\. Without approval, Verify is `blocked` on that decision/,
  );
  assert.doesNotMatch(verify, /carry on/i);
  assert.doesNotMatch(verify, /A missing tracker does not stop Verify/i);
  assert.match(template, /^- No tracker: `\{n\/a \| report-only approved by <decision owner> at <ISO timestamp> \| blocked on that decision\}`$/m);
  assert.doesNotMatch(template, /^- Without a tracker:/m);
});

test("the no-tracker approval wait blocks with its own key and unblocks with the matching key", async () => {
  const verify = await read("skills/verify/SKILL.md");
  assert.match(
    verify,
    /record `stage-blocked` through `myflow journal` with `--block-id report-only-approval` and the idempotency key `report-only-approval-<report timestamp>`/,
  );
  assert.match(verify, /note the wait in `workstream\.md`/);
  assert.match(
    verify,
    /When approval arrives, record `stage-unblocked` with `--block-id report-only-approval`, the key `report-only-approval-<report timestamp>-done`, and the same stage and activity as the block/,
  );
});

test("Verify reads the criteria by the reference rule and routes a changed Must to Scope", async () => {
  const [verify, template] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
  ]);

  assert.match(verify, /alignment document reference rule in `\.\.\/myflow\/references\/artifact-and-stage-boundary-contract\.md`/);
  assert.doesNotMatch(verify, /whose frontmatter has `workstream: <id>`/);
  assert.match(verify, /Record in the report which shared-document version you read: the Cloudless document version or the file's SHA-256/);
  assert.match(
    verify,
    /Compare the shared document's Must criteria with the Must criteria copied into the accepted plan's "Outcome and Acceptance Criteria"\. If they differ, report it and route to Scope; do not verify against an unaccepted target/,
  );
  assert.doesNotMatch(verify, /changed since the version the Scope record says was accepted/);
  assert.match(template, /^- Shared document read: `\{Cloudless document version \| file SHA-256 \| n\/a: Scope record\}`; accepted: `\{version from the Scope record\}`$/m);
});

test("Verify-to-code-review contract rejects negated and advisory-only execution clauses", async () => {
  const verify = await read("skills/verify/SKILL.md");
  const clause =
    "Resolve `../code-review/SKILL.md` relative to this installed `skills/verify/SKILL.md`, read it, and execute it immediately in the current run";

  const mutants = [
    verify.replace(clause, `Do not ${clause.toLowerCase()}`),
    verify.replace(clause, `You may ${clause.toLowerCase()} when useful`),
  ];

  for (const mutant of mutants) {
    for (const token of ["../code-review/SKILL.md", "read", "execute", "immediately", "current run"]) {
      assert.match(mutant, new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
    }
    assert.throws(() => assertRequiredExecuteNowClause(mutant, /\.\.\/code-review\/SKILL\.md/i));
  }
});

const assertCloseReviewRefusalContract = (close) => {
  assert.match(close, /missing[^.\n]*failing[^.\n]*mismatched[^.\n]*review evidence[^.\n]*prevents Close/i);
  assert.doesNotMatch(
    close,
    /(?:missing|failing|mismatched)[^.\n]*review evidence[^.\n]*(?:do not|does not|must not|never)[^.\n]*prevent Close/i,
  );
};

test("Close requires linked passing review evidence, not only a validation pass string", async () => {
  const close = await read("skills/close/SKILL.md");

  for (const phrase of [
    "linked review artifact",
    "read the review artifact",
    "accepted plan",
    "implementation range",
    "review verdict",
    "missing",
    "failing",
    "blocked",
    "mismatched",
  ]) {
    assert.match(close, new RegExp(phrase, "i"));
  }
  assert.match(close, /Do not trust (?:only )?the validation report(?:'s)? top-level verdict/i);
  assertCloseReviewRefusalContract(close);
});

test("Close review gate rejects explicit missing, failing, and mismatched negations", async () => {
  const close = await read("skills/close/SKILL.md");
  assertCloseReviewRefusalContract(close);

  for (const kind of ["missing", "failing", "mismatched"]) {
    const mutant = close.replace(
      /Missing[^.\n]*failing[^.\n]*mismatched[^.\n]*review evidence[^.\n]*prevents Close/i,
      `${kind} review evidence does not prevent Close`,
    );
    assert.match(mutant, new RegExp(`${kind}[^.\\n]*review evidence[^.\\n]*prevent Close`, "i"));
    assert.throws(() => assertCloseReviewRefusalContract(mutant));
  }
});

test("Verify records the interleaved-commit clause and rejects its removal", async () => {
  const verify = await read("skills/verify/SKILL.md");

  assert.match(
    verify,
    /unrelated commit[^.]*interleaved[^.]*pass the ordered implementation commit IDs as an explicit comma-separated commit list/is,
  );

  const clause = "When an unrelated commit is interleaved, pass the ordered implementation commit IDs as an explicit comma-separated commit list so only named commits are reviewed.";
  const withoutClause = verify.replace(clause, "");
  assert.throws(() =>
    assert.match(
      withoutClause,
      /unrelated commit[^.]*interleaved[^.]*pass the ordered implementation commit IDs as an explicit comma-separated commit list/is,
    ),
  );
});

const ROOT_CAUSE_TAGS = [
  "ac-ambiguous",
  "edge-case-boundary-unclear",
  "fix-regression",
  "review-missed",
  "plan-wrong",
  "other",
];

// The loop-back count comes from the reports, so nothing outside them can reset it.
const assertLoopBackCountContract = (verify) => {
  assert.match(
    verify,
    /count is the number of validation reports with verdict `fail` in the workstream's `verify\/` folder since the later of the last `pass` report and the last fix decision recorded in `workstream\.md`/i,
  );
  assert.match(verify, /last fix decision recorded in `workstream\.md`, compared by their ISO timestamps/);
  assertPositiveClause(verify, /A `blocked` report does not count/, /A `blocked` report counts/);
  assert.match(
    verify,
    /loop-back n is the nth Verify run, not counting `blocked` ones, since the last `pass` or fix decision; the first Verify is loop-back 1/,
  );
  assert.match(verify, /record it as `loop_back: <n>` in the report frontmatter/);
  assert.match(verify, /A new session, reviewer, attempt, or plan filename does not reset the count/);
};

// Loop-back 1 is a normal fail, 2 needs demonstrated failure and a tag, 3 escalates.
const assertLoopBackScheduleContract = (document) => {
  assert.match(document, /Loop-back 1: a normal `fail`/);
  assert.match(
    document,
    /Loop-back 2: a traced finding blocks only with executed evidence \(a failing test, or a reproduction with its command and observed output\) and one root-cause tag/,
  );
  for (const tag of ROOT_CAUSE_TAGS) assert.ok(document.includes(`\`${tag}\``), `missing root-cause tag ${tag}`);
  assert.match(document, /A finding without both is a follow-up/);
  assert.match(
    document,
    /Loop-back 3 or later: the report still records `fail`, but its next action is a decision request, not Implement/,
  );
  assert.match(document, /decision owner the repository map names/);
  assert.match(document, /offers fix, defer, or cut/);
  assert.match(document, /If assignment is not possible, say so in the report and still stop/);
};

const assertPositiveClause = (document, required, forbidden) => {
  assert.match(document, required);
  assert.doesNotMatch(document, forbidden);
};

test("Verify derives the loop-back count from its reports and applies the 1, 2, 3 schedule", async () => {
  const [verify, template] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
  ]);

  assert.match(verify, /The loop-back count decides what a `fail` does/);
  assertLoopBackCountContract(verify);
  assertLoopBackScheduleContract(verify);
  assert.match(verify, /From loop-back 2 on, a traced finding, new or `open`, blocks only with executed evidence and a root-cause tag; otherwise it is a follow-up/);
  assert.match(verify, /Pass code-review the scope the review kind selects, the loop-back number/);

  assert.match(template, /^loop_back: \{n:[^\n]*the first Verify is 1; blocked reports do not count\}$/m);
  assert.match(template, /^- Loop-back: `\{n\}`/m);
  assert.match(template, /From loop-back 2 on, a traced finding blocks only with executed evidence and a root-cause tag/);
  assert.match(template, /At loop-back 3 or later, a `fail` is a decision request, not a return to Implement/);
  for (const tag of ROOT_CAUSE_TAGS) assert.ok(template.includes(`\`${tag}\``), `template is missing ${tag}`);
  assert.match(template, /^- Decision request: [^\n]*decision owner from the repository map[^\n]*fix, defer, or cut/m);
  assert.match(template, /decision request: workstream `blocked` on `<ticket>` and `<decision owner>`; once decided, resume with the `verify` skill/);
});

test("loop-back contract rejects a session reset, a counted blocked report, and a third loop to Implement", async () => {
  const verify = await read("skills/verify/SKILL.md");
  const mutants = [
    verify.replace("A `blocked` report does not count", "A `blocked` report counts"),
    verify.replace(
      "A new session, reviewer, attempt, or plan filename does not reset the count",
      "A new session starts the count again",
    ),
    verify.replace("but its next action is a decision request, not Implement", "and its next action is Implement"),
    verify.replace("`fix-regression`, ", ""),
  ];
  for (const mutant of mutants) {
    assert.notEqual(mutant, verify);
    assert.throws(() => {
      assertLoopBackCountContract(mutant);
      assertLoopBackScheduleContract(mutant);
    });
  }
});

const assertDecisionPauseContract = (verify) => {
  assert.match(verify, /Set `workstream\.md` to `status: blocked`, naming the decision-request ticket and the decision owner/);
  assert.match(verify, /Record `stage-blocked` through `myflow journal` with `--block-id decision-request`/);
  assert.match(verify, /end the Verify run without starting a corrective phase or Close/);
  assert.match(verify, /^## Resume after a decision request$/m);
  assert.match(verify, /Without a decision, the workstream stays blocked: report the ticket and owner it waits on, and start no corrective phase/);
  assert.match(verify, /record it in `workstream\.md` with its ISO timestamp and set the status back to `active`/);
  assert.match(verify, /Fix: return the work to the owning stage[^\n]*Implement[^\n]*Plan\/planning or Plan\/design[^\n]*Scope/);
  assert.match(verify, /The recorded fix decision resets the loop-back count to 0/);
  assert.match(verify, /A third failure after it escalates again/);
  assert.match(verify, /Defer:[^\n]*may `pass`, citing the decision as its basis/);
  assert.match(verify, /The report's next action is the decision request; once it is decided, resume with the `verify` skill/);
  assert.match(verify, /Cut: a Scope correction/);
  assertPositiveClause(
    verify,
    /Running out of loop-backs never produces `pass` on its own\. Only a recorded decision unblocks the workstream/,
    /Running out of loop-backs (?:produces|is) (?:a )?`?pass/,
  );
};

test("escalation pauses the workstream until a recorded decision unblocks it", async () => {
  const verify = await read("skills/verify/SKILL.md");
  assertDecisionPauseContract(verify);
  // Escalation uses the journal commands the shared reference documents.
  assert.match(verify, /stage-blocked[^\n]*\.\.\/myflow\/references\/stage-boundary\.md/);

  const mutants = [
    verify.replace("never produces `pass` on its own", "produces `pass` on its own"),
    verify.replace("The recorded fix decision resets the loop-back count to 0", "The fix keeps the loop-back count"),
    verify.replace("the workstream stays blocked", "the workstream continues"),
  ];
  for (const mutant of mutants) {
    assert.notEqual(mutant, verify);
    assert.throws(() => assertDecisionPauseContract(mutant));
  }
});

// On escalation the Verify attempt stays open and blocked; resume unblocks before it exits (CR-001).
const assertJournalOrderContract = (verify) => {
  assert.match(verify, /A decision request is the exception: the attempt stays open and blocked/);
  assertPositiveClause(
    verify,
    /Do not `exit`: the Verify attempt stays open and blocked/,
    /`stage-blocked`[^\n]*Then `exit`/,
  );
  const unblock = verify.indexOf(
    "1. Record `stage-unblocked` with `--block-id decision-request`, the key `decision-request-<report timestamp>-done`, and the same stage and activity as the block.",
  );
  const exit = verify.indexOf(
    "2. For a fix or a cut, `exit --terminal-reason superseded`, then enter the owning stage. For a defer, continue the open Verify attempt.",
  );
  assert.ok(unblock > 0 && exit > unblock, "resume must record stage-unblocked before exit and entering the owning stage");
  assert.ok(verify.indexOf("Record `stage-blocked`") < verify.indexOf("Do not `exit`"));
};

test("escalation keeps the Verify attempt blocked; resume unblocks, then exits, then enters the owner", async () => {
  const verify = await read("skills/verify/SKILL.md");
  assertJournalOrderContract(verify);

  const step1 = "1. Record `stage-unblocked` with `--block-id decision-request`, the key `decision-request-<report timestamp>-done`, and the same stage and activity as the block.";
  const step2 = "2. For a fix or a cut, `exit --terminal-reason superseded`, then enter the owning stage. For a defer, continue the open Verify attempt.";
  const mutants = [
    verify.replace("Do not `exit`: the Verify attempt stays open and blocked.", "Then `exit`."),
    verify.replace(`${step1}\n${step2}`, `${step2}\n${step1}`),
  ];
  for (const mutant of mutants) {
    assert.notEqual(mutant, verify);
    assert.throws(() => assertJournalOrderContract(mutant));
  }
});

// Review kind follows failed reviews and plan changes, not the loop-back number (CR-003, CR-004).
const assertReviewKindContract = (verify) => {
  assert.match(verify, /The loop-back number decides the bar, not the review kind/);
  assert.match(
    verify,
    /Full review of the whole implementation scope when no failed review exists since the last `pass` or the last recorded fix decision, or when the accepted plan or its criteria changed since the last full review/,
  );
  assert.match(verify, /A full review starts a new review chain/);
  assert.match(
    verify,
    /Otherwise a delta review: pass code-review the commit list of the implementation commits made since the previous review, and that previous review artifact\. Leave out unrelated trunk commits\. The previous review is the last review that was not blocked/,
  );
  assert.match(verify, /re-checks every blocking finding still `open` anywhere in the chain by ID/);
  assertPositiveClause(
    verify,
    /A `blocked` review is redone over the same scope with the same `prior_review`\. It is never a link in the chain/,
    /A `blocked` review is (?:a link|kept) in the chain/,
  );
  assert.match(verify, /review chain[^.]*the last full review and each later delta review that was not blocked/);
};

test("Verify chooses a full or delta review and redoes a blocked review over the same scope", async () => {
  const [verify, template] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
  ]);
  assertReviewKindContract(verify);
  assert.match(verify, /record the exact scope spec as the report's `Implementation scope`/);
  assert.match(template, /^- Review kind: `\{full \| delta\}`; prior review: `\{path to the last review that was not blocked/m);
  assert.match(template, /^- Review chain:[^\n]*cover the Implementation scope; a blocked review is redone, never a link/m);
  assert.match(template, /^- Earlier blocking findings: \{ID → `resolved` \| `open` \| `deferred`/m);

  const mutants = [
    verify.replace(", or when the accepted plan or its criteria changed since the last full review", ""),
    verify.replace("The previous review is the last review that was not blocked.", "The previous review is the last review."),
    verify.replace("It is never a link in the chain.", "It is a link in the chain."),
    verify.replace("Leave out unrelated trunk commits. ", ""),
    verify.replace("The loop-back number decides the bar, not the review kind.", "After a loop-back, review only the delta."),
  ];
  for (const mutant of mutants) {
    assert.notEqual(mutant, verify);
    assert.throws(() => assertReviewKindContract(mutant));
  }
});

// A defer with no new commits gates the last review again instead of running an empty delta (CR-002).
const assertDeferRegateContract = (verify) => {
  assert.match(
    verify,
    /When no implementation commits follow the last review that was not blocked, run no empty delta review: gate that review's findings again with the recorded decision, recording each deferred finding as `deferred`/,
  );
  assert.match(verify, /A finding a recorded decision defers is `deferred`: a follow-up that does not block/);
  assert.match(verify, /Only a defer gates the last review again/);
  assert.match(verify, /or a last review whose only remaining blockers the cited decision defers/);
};

test("a defer with no new commits gates the last review again and may pass", async () => {
  const [verify, template] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
  ]);
  assertDeferRegateContract(verify);
  assert.match(template, /A finding a recorded decision defers is `deferred`, a follow-up that does not block/);

  const mutants = [
    verify.replace("run no empty delta review: gate that review's findings again with the recorded decision", "run a delta review"),
    verify.replace("A finding a recorded decision defers is `deferred`: a follow-up that does not block", "A deferred finding stays blocking"),
  ];
  for (const mutant of mutants) {
    assert.notEqual(mutant, verify);
    assert.throws(() => assertDeferRegateContract(mutant));
  }
});

// From loop-back 2 on, an earlier finding still `open` meets the same bar as a new one (walkthrough A2).
const assertOpenFindingBarContract = (document) => {
  assert.match(document, /blocks under the same loop-back bar as a new one/);
  assert.doesNotMatch(document, /stays blocking/);
};

test("open findings are held to the loop-back 2 bar", async () => {
  const [verify, template, review] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
    read("skills/code-review/SKILL.md"),
  ]);
  for (const document of [verify, template, review]) assertOpenFindingBarContract(document);
  assert.match(verify, /The bar applies to every blocking finding, including an earlier finding still `open`/);
  assert.match(review, /From loop-back 2 on, a traced finding, new or `open`, also needs executed evidence/);

  const mutant = verify.replace("blocks under the same loop-back bar as a new one", "stays blocking");
  assert.notEqual(mutant, verify);
  assert.throws(() => assertOpenFindingBarContract(mutant));
});

test("Implement runs a corrective phase only within the loop-back schedule and tickets discovered work", async () => {
  const implement = await read("skills/implement/SKILL.md");

  assert.match(
    implement,
    /A corrective phase runs only when the failed report records `loop_back` 1 or 2, or after a fix decision that answers the latest decision request/,
  );
  assert.match(implement, /At loop-back 3 or later, Verify has raised a decision request and the workstream waits, `blocked`, for the decision owner/);
  assert.match(implement, /Complete Verify means every Verify step; Verify chooses the review kind/);
  assert.doesNotMatch(implement, /full Verify run/);
  // A session resuming a blocked workstream goes to Verify's resume section first.
  assert.match(implement, /If `workstream\.md` is blocked on a decision request, follow the resume section of `\.\.\/verify\/SKILL\.md` first/);
  assert.match(
    implement,
    /Work it discovers that the accepted plan does not cover becomes a ticket in the tracker the repository map names, linked to the workstream, and stays out of the phase/,
  );
  // The pinned corrective-phase sentence still stands on its own.
  assertCorrectivePhaseContract(implement);
});

// A decision unblocks only the request it answers; an older decision does not count (CR-101).
const assertDecisionAnswersRequestContract = (verify, template, implement) => {
  assert.match(verify, /Record the request's ISO timestamp, the report's timestamp, in `workstream\.md` and on the ticket/);
  assert.match(
    verify,
    /Accept only a decision recorded after the request's timestamp that names the request it answers\. An older decision on the ticket or in `workstream\.md` does not count, even a fix\./,
  );
  assert.match(verify, /the record names the request it answers/);
  assert.match(template, /^- Decision request: [^\n]*requested at `\{ISO timestamp, also recorded in workstream\.md and on the ticket\}`/m);
  assert.match(template, /^- Decision basis: [^\n]*naming the decision request it answers/m);
  assertPositiveClause(
    implement,
    /or after a fix decision that answers the latest decision request/,
    /or after a fix decision recorded in `workstream\.md`/,
  );
};

test("a stale decision does not unblock a later decision request", async () => {
  const [verify, template, implement] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
    read("skills/implement/SKILL.md"),
  ]);
  assertDecisionAnswersRequestContract(verify, template, implement);

  const sentence = "Accept only a decision recorded after the request's timestamp that names the request it answers. ";
  const mutants = [
    [verify.replace(sentence, ""), template, implement],
    [verify.replace("does not count, even a fix", "counts"), template, implement],
    [verify, template.replace(", requested at `{ISO timestamp, also recorded in workstream.md and on the ticket}`", ""), implement],
    [verify, template, implement.replace("that answers the latest decision request", "recorded in `workstream.md`")],
  ];
  for (const mutant of mutants) {
    assert.ok(mutant.some((document, index) => document !== [verify, template, implement][index]));
    assert.throws(() => assertDecisionAnswersRequestContract(...mutant));
  }
});

test("each escalation blocks with its own key and unblocks with the matching key", async () => {
  const verify = await read("skills/verify/SKILL.md");
  const assertKeys = (document) => {
    assert.match(
      document,
      /Record `stage-blocked` through `myflow journal` with `--block-id decision-request` and this escalation's own idempotency key, `decision-request-<report timestamp>`/,
    );
    assert.match(document, /Each escalation uses its own key; a reused key records nothing/);
    assert.match(document, /Record `stage-unblocked` with `--block-id decision-request`, the key `decision-request-<report timestamp>-done`/);
  };
  assertKeys(verify);
  const mutant = verify.replace(" and this escalation's own idempotency key, `decision-request-<report timestamp>`", "");
  assert.notEqual(mutant, verify);
  assert.throws(() => assertKeys(mutant));
});

// A cut changes the criteria, so it starts a new chain with a full review; only a defer re-gates (CR-102, SF-101).
const assertCutStartsOverContract = (verify) => {
  assert.match(verify, /A cut changes the criteria, so the next Verify after a cut runs a full review against the current plan/);
  assert.match(
    verify,
    /Cut: a Scope correction that removes or narrows the affected criterion\. The criteria change, so the next Verify runs a full review against the current plan and starts a new review chain, even when the cut changes no code\./,
  );
  assert.match(verify, /Only a defer gates the last review again/);
  assert.doesNotMatch(verify, /other than by a cut/);
  assert.doesNotMatch(verify, /cut[^.\n]*follows the defer path/i);
};

test("a cut triggers a full review and no longer follows the defer path", async () => {
  const verify = await read("skills/verify/SKILL.md");
  assertCutStartsOverContract(verify);

  const mutants = [
    verify.replace(
      "changed since the last full review. Only",
      "changed since the last full review, other than by a cut that changes no code. Only",
    ),
    verify.replace("even when the cut changes no code.", "even when the cut changes no code. A cut that changes no code then follows the defer path."),
    verify.replace("A cut changes the criteria, so the next Verify after a cut runs a full review against the current plan. ", ""),
  ];
  for (const mutant of mutants) {
    assert.notEqual(mutant, verify);
    assert.throws(() => assertCutStartsOverContract(mutant));
  }
});

test("only a Plan or Scope correction changes the plan for the review kind", async () => {
  const verify = await read("skills/verify/SKILL.md");
  assert.match(
    verify,
    /Only a Plan or Scope correction changes them; a checkpoint or corrective-phase update to the plan file does not/,
  );
});

test("Verify chooses the review kind before it runs code-review, and resumes a blocked workstream first", async () => {
  const verify = await read("skills/verify/SKILL.md");
  const choose = verify.indexOf("Before running code-review, work out the loop-back number (see Corrective loops) and choose the review kind.");
  const run = verify.indexOf("Resolve `../code-review/SKILL.md` relative to this installed `skills/verify/SKILL.md`");
  assert.ok(choose > 0 && run > choose, "the review kind is chosen before code-review runs");

  const resume = verify.indexOf("If `workstream.md` is blocked on a decision request, go to Resume after a decision request first, before the On-entry command below.");
  const onEntry = verify.indexOf("- On entry: `enter --stage Verify");
  assert.ok(resume > 0 && onEntry > resume, "a blocked workstream resumes before the On-entry command");
});

test("Verify treats a failing Should criterion as a follow-up and lets a cut move a Must down a tier", async () => {
  const [verify, template] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
  ]);

  assert.match(verify, /Use the plan's verification map[^\n]*A failing Should criterion is a follow-up unless another trace holds\./);
  assert.match(
    verify,
    /Cut: a Scope correction[^\n]*A cut may also move a Must criterion to Should or Explicitly deferred; that is still a Scope correction and starts a new review chain\./,
  );
  // Verify's `deferred` finding status is not Scope's Explicitly deferred tier.
  assert.doesNotMatch(verify, /Defer:[^\n]*Explicitly deferred/);
  assert.match(template, /^\| Tier \| Acceptance criterion \| Evidence \/ seam \| Result \|$/m);
  assert.match(template, /^\| \{Must \| Should\} \| \{criterion ID\} \|/m);
  assert.doesNotMatch(template, /Should criterion is a follow-up/);
});

test("Implement checks the UI mock-up gate before the first phase", async () => {
  const implement = await read("skills/implement/SKILL.md");
  assert.match(
    implement,
    /Before the first phase, read `ui_changes` and `ui_mockup` by the alignment document reference rule in `\.\.\/myflow\/references\/artifact-and-stage-boundary-contract\.md`/,
  );
  assert.match(implement, /When `ui_changes: yes` and `ui_mockup` is empty or `none`, stop and return to Scope or Plan for the mock-up/);
  assert.doesNotMatch(implement, /whose frontmatter has `workstream: <id>`/);
});

test("loop-back follow-ups and deferred findings go through the disposition step", async () => {
  const verify = await read("skills/verify/SKILL.md");
  assert.match(verify, /A finding without both is a follow-up, proposed for its own ticket/);
  assert.match(verify, /Defer: each open finding is a follow-up with a proposed disposition, or keeps the ticket it has/);
  assert.doesNotMatch(verify, /gets its own ticket|each open finding becomes a ticket/);
});
