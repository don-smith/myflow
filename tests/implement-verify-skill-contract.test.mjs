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
  assert.match(verify, /pass that explicit scope form[^.]*code-review/i);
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

test("Verify files follow-ups in the mapped tracker and carries on without one", async () => {
  const [verify, template] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
  ]);

  assert.match(verify, /File follow-ups in the tracker the repository map names, and link each ticket back to the workstream/i);
  assert.match(verify, /one ticket for each follow-up P0\/P1/i);
  assert.match(verify, /retained P2 findings that are not fixed into one cumulative ticket per workstream, at low priority and unassigned/i);
  assert.match(verify, /reference in `workstream\.md`; when a reference is already there, update that ticket instead of creating another/i);
  assert.match(verify, /List every ticket reference in the report's Follow-ups section/i);
  assert.match(verify, /When the map names no tracker, list the follow-ups in the report, say that no tracker is mapped, and carry on/i);
  assert.doesNotMatch(verify, /an issue tracker/i);
  assert.doesNotMatch(verify, /no tracker[^.\n]*(?:block|stop|refuse|fail)s? Verify/i);
  assert.match(verify, /A missing tracker does not stop Verify/i);

  assert.match(template, /^## Follow-ups$/m);
  assert.match(template, /tracker the repository map names[^\n]*\n*[^\n]*links back to the workstream/i);
  assert.match(template, /Follow-up P0\/P1 tickets, one per finding/i);
  assert.match(template, /Cumulative P2 ticket:[^\n]*workstream\.md/i);
  assert.match(template, /no tracker is mapped/i);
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
  assertPositiveClause(verify, /A `blocked` report does not count/, /A `blocked` report counts/);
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
  assert.match(verify, /From loop-back 2 on, a traced finding blocks only with executed evidence and a root-cause tag; otherwise it is a follow-up/);
  assert.match(verify, /give it to code-review/);

  assert.match(template, /^loop_back: \{n:[^\n]*blocked reports do not count\}$/m);
  assert.match(template, /^- Loop-back: `\{n\}`/m);
  assert.match(template, /From loop-back 2 on, a traced finding blocks only with executed evidence and a root-cause tag/);
  assert.match(template, /At loop-back 3 or later, a `fail` is a decision request, not a return to Implement/);
  for (const tag of ROOT_CAUSE_TAGS) assert.ok(template.includes(`\`${tag}\``), `template is missing ${tag}`);
  assert.match(template, /^- Decision request: [^\n]*decision owner from the repository map[^\n]*fix, defer, or cut/m);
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
  assert.match(
    verify,
    /record it in `workstream\.md`, record `stage-unblocked` with `--block-id decision-request`, and set the status back to `active`/,
  );
  assert.match(verify, /Fix: return the work to the owning stage[^\n]*Implement[^\n]*Plan\/planning or Plan\/design[^\n]*Scope/);
  assert.match(verify, /The recorded fix decision resets the loop-back count to 0/);
  assert.match(verify, /A third failure after it escalates again/);
  assert.match(verify, /Defer:[^\n]*may `pass`, citing the decision as its basis/);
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

test("Verify passes code-review the corrective delta and records the review chain", async () => {
  const [verify, template] = await Promise.all([
    read("skills/verify/SKILL.md"),
    read("skills/verify/templates/validation.md"),
  ]);

  assert.match(
    verify,
    /After a loop-back, review only the delta: pass code-review the commit list of the commits made since the previous review, and that previous review artifact/,
  );
  assert.match(verify, /re-checks each earlier blocking finding by ID/);
  assert.match(verify, /An earlier blocking finding that the delta review records as `open` stays blocking/);
  assert.match(verify, /review chain[^.]*the last full review and each later delta review/);
  assert.match(template, /^- Review kind: `\{full \| delta\}`; prior review:/m);
  assert.match(template, /^- Review chain:[^\n]*cover the exact implementation scope/m);
  assert.match(template, /^- Earlier blocking findings: \{ID → `resolved` \| `open`/m);
});

test("Implement runs a corrective phase only within the loop-back schedule and tickets discovered work", async () => {
  const implement = await read("skills/implement/SKILL.md");

  assert.match(
    implement,
    /A corrective phase runs only when the failed report records `loop_back` 1 or 2, or after a fix decision recorded in `workstream\.md`/,
  );
  assert.match(implement, /At loop-back 3 or later, Verify has raised a decision request and the workstream waits, `blocked`, for the decision owner/);
  assert.match(implement, /Complete Verify is the full Verify run; after a loop-back, its review is a delta review/);
  assert.match(
    implement,
    /Work it discovers that the accepted plan does not cover becomes a ticket in the tracker the repository map names, linked to the workstream, and stays out of the phase/,
  );
  // The pinned corrective-phase sentence still stands on its own.
  assertCorrectivePhaseContract(implement);
});
