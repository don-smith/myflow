---
name: verify
description: Use after Implement to verify an accepted MyFlow plan, collect review evidence, and produce a workstream-aware Verify report.
argument-hint: "<accepted-plan-path>"
---

# Verify

Verify execution against the supplied accepted plan. This is Stage 4; it consumes evidence and reports defects, not code changes.

## Rehydrate and inputs

1. Require a plan path, or locate the authoritative plan from the current `workstream.md`; do not search legacy flat artifact directories.
2. Run the repository-map resolver through the `myflow` command: `myflow map discover --cwd <git-root>`. Read its selected map when found.
3. Read the plan, `workstream.md`, implementation checkpoint/phase commits, linked design evidence, and current Git state. Record the resolved map path.
   Read the acceptance criteria by the alignment document reference rule in `../myflow/references/artifact-and-stage-boundary-contract.md`. Record in the report which shared-document version you read: the Cloudless document version or the file's SHA-256. If the Must criteria changed since the version the Scope record says was accepted, report it and route to Scope; do not verify against an unaccepted target.
4. If `workstream.md` is blocked on a decision request, go to Resume after a decision request first, before the On-entry command below.
5. Derive the report path as `<workstream-root>/<workstream-id>/verify/<timestamp>_<topic>.md` and a separate review-artifact path in the same directory.

## Stage boundary

Record this stage with `myflow stage`. Pass `--repository-root <git-root>` on every subcommand — the same `<git-root>` resolved in step 2 — because the command otherwise records against its working directory, which may not be the target repository. It derives every idempotency key; never write lifecycle JSONL directly.

- On entry: `enter --stage Verify --activity verification --workstream <workstream-id> --repository-root <git-root>`.
- Switching to review: `enter --stage Verify --activity review --workstream <workstream-id> --repository-root <git-root>`, which completes the verification activity and reuses the open Verify attempt.
- When the validation report and the linked review artifact are accepted: `accept --artifact <path>` for each.
- Before leaving Verify: `exit`. Use `--terminal-reason superseded` when evidence sends the work back instead of forward. A decision request is the exception: the attempt stays open and blocked (see Corrective loops).
- For a correction: record the finding and affected evidence in the report and manifest. Use `correct --action note` when the journal is available, then enter the owning stage. For an architecture correction, use `--owning-stage Plan --owning-activity design`, not `--owning-stage Design`. The complete Verify-to-Plan/design commands are in `../myflow/references/stage-boundary.md`. Do not wait for an episode or assessment. After the correction, run fresh Verify on the changed implementation and record the actual result. An unresolved observation is not a passing Verify report.

Record `verification-completed` with its actual status, and any real wait with `stage-blocked` and `stage-unblocked`, through `myflow journal`. The complete commands, required flags, and accepted status values are in `../myflow/references/stage-boundary.md`; do not read the script or journal to discover them. Read that reference also for what happens when a step fails. Preserve prior attempts, accepted artifacts, and review reports as history.

## Verify

- Use the plan's verification map and run its phase-defined automated commands as written. For each planned slice, inspect its Plan and Implement evidence and fresh Verify result. Record which cumulative checks apply to the accepted outcome and their actual results; do not carry a first slice's pass into a later slice. Report unresolved observations to Close without calling them resolved. A failing Should criterion is a follow-up unless another trace holds.
- Inspect each completed phase against its outcome, commit/checkpoint evidence, deviations, and acceptance-criterion seam.
- Resolve the exact implementation scope from every phase and corrective-phase commit hash. When those commits are contiguous, use an exact implementation range: normally the base is the first implementation commit's parent and the head is the final implementation commit, producing `base..head`; if the first implementation commit has no parent, use `empty-tree..<final implementation commit>`. When an unrelated commit is interleaved, pass the ordered implementation commit IDs as an explicit comma-separated commit list so only named commits are reviewed. Confirm and record the exact scope spec as the report's `Implementation scope`; do not substitute an inferred branch comparison.
- Before running code-review, work out the loop-back number (see Corrective loops) and choose the review kind. The loop-back number decides the bar, not the review kind. Choose the review kind:
  - Full review of the whole implementation scope when no failed review exists since the last `pass` or the last recorded fix decision, or when the accepted plan or its criteria changed since the last full review. Only a Plan or Scope correction changes them; a checkpoint or corrective-phase update to the plan file does not. A cut changes the criteria, so the next Verify after a cut runs a full review against the current plan. A full review starts a new review chain.
  - Otherwise a delta review: pass code-review the commit list of the implementation commits made since the previous review, and that previous review artifact. Leave out unrelated trunk commits. The previous review is the last review that was not blocked. Code-review re-checks every blocking finding still `open` anywhere in the chain by ID.
  - A `blocked` review is redone over the same scope with the same `prior_review`. It is never a link in the chain.
  - When no implementation commits follow the previous review after a defer decision, run no empty delta review; see Resume after a decision request. Only a defer gates the last review again.

  List the review chain in the report: the last full review and each later delta review that was not blocked, in order.
- Resolve `../code-review/SKILL.md` relative to this installed `skills/verify/SKILL.md`, read it, and execute it immediately in the current run. Pass code-review the scope the review kind selects, the loop-back number, and the accepted plan as the spec: the whole implementation scope for a full review, or the delta commit list and prior review for a delta review. This is operational composition, not advice to invoke another slash command later.
- Save the review output as the separate review artifact. Record its accepted-plan path, exact scope spec, resolved commit set, orientation base and tip, review verdict, and review evidence required by the loaded code-review skill. For commit-list review, copy the exact scope spec and resolved commit set; range base/head alone is insufficient. Apply one deterministic mapping: confirmed P0/P1 with a trace produces validation verdict `fail`; confirmed P0/P1 with `Trace: none` is a follow-up, which does not block; missing mandatory scope or evidence, unavailable lane, or inconclusive verifier produces validation verdict `blocked`. Frontmatter status is `ready` only for `pass` and `blocked` for `fail` or `blocked`; a top-level validation pass cannot override review evidence. An earlier blocking finding that the delta review records as `open` blocks under the same loop-back bar as a new one. From loop-back 2 on, a traced finding, new or `open`, blocks only with executed evidence and a root-cause tag; otherwise it is a follow-up. A finding a recorded decision defers is `deferred`: a follow-up that does not block.
- Propose a disposition for each follow-up, and the decision owner confirms or changes it: **dismiss** (untracked), **group** (named findings in one ticket), or **individual** (one ticket each). The default proposal: one ticket for each follow-up P0/P1; retained P2 findings that are not fixed into one cumulative ticket per workstream, at low priority and unassigned. Work Verify discovers that the accepted plan does not cover is a follow-up the same way, with its own ticket as the default proposal; list it under discovered work. File only what the decision owner keeps, in the tracker the repository map names, and link each ticket back to the workstream. Record the cumulative ticket's reference in `workstream.md`; when a reference is already there, update that ticket instead of creating another. The report's Follow-ups section lists each finding with its disposition and ticket reference, or `dismissed by <decision owner>`, including a decision-request ticket. When the map names no tracker, ask the decision owner's explicit approval before writing the follow-ups only into the report. Without approval, Verify is `blocked` on that decision: record `stage-blocked` through `myflow journal` and do not hand off to Close.
- Prepare a manual-verification brief only when the plan names human-facing, external, or otherwise non-automatable checks. Mark it `not required` otherwise.
- Write one complete report using `templates/validation.md`: verdict, criterion coverage, automated evidence, linked review evidence, deviations, follow-ups, manual-verification brief, explicit exclusions, and owner-correct next action.

## Corrective loops

An implementation defect returns to Implement. An incorrect or unexecutable plan returns to Plan/planning. A changed architectural decision returns to Plan/design; Design is an activity within Plan, not a canonical stage. A changed outcome or acceptance criterion returns to Scope. Record the correction owner and re-run downstream verification after it is corrected.

The loop-back count decides what a `fail` does. Derive it from the reports, never from the session: the count is the number of validation reports with verdict `fail` in the workstream's `verify/` folder since the later of the last `pass` report and the last fix decision recorded in `workstream.md`, compared by their ISO timestamps. A `blocked` report does not count. This run's loop-back number is that count plus one; record it as `loop_back: <n>` in the report frontmatter. So loop-back n is the nth Verify run, not counting `blocked` ones, since the last `pass` or fix decision; the first Verify is loop-back 1. A new session, reviewer, attempt, or plan filename does not reset the count. A new planned slice starts after a `pass`, so its count starts at 0.

- Loop-back 1: a normal `fail`. The owning stage corrects it.
- Loop-back 2: a traced finding blocks only with executed evidence (a failing test, or a reproduction with its command and observed output) and one root-cause tag: `ac-ambiguous`, `edge-case-boundary-unclear`, `fix-regression`, `review-missed`, `plan-wrong`, or `other`. A finding without both is a follow-up, proposed for its own ticket. The bar applies to every blocking finding, including an earlier finding still `open`. The same bar applies on later loop-backs.
- Loop-back 3 or later: the report still records `fail`, but its next action is a decision request, not Implement. Assign the workstream's ticket, named in `workstream.md` or the alignment, to the decision owner the repository map names. When there is no workstream ticket, create a decision-request ticket in the mapped tracker and assign that. The request lists the open blocking findings, each with its ticket where one exists, and their root-cause tags, and offers fix, defer, or cut. If assignment is not possible, say so in the report and still stop.

On a decision request, pause the workstream on the decision owner. Set `workstream.md` to `status: blocked`, naming the decision-request ticket and the decision owner as what it waits on. Record the request's ISO timestamp, the report's timestamp, in `workstream.md` and on the ticket. Record `stage-blocked` through `myflow journal` with `--block-id decision-request` and this escalation's own idempotency key, `decision-request-<report timestamp>`, as `../myflow/references/stage-boundary.md` shows. Each escalation uses its own key; a reused key records nothing. Do not `exit`: the Verify attempt stays open and blocked. Then end the Verify run without starting a corrective phase or Close. The report's next action is the decision request; once it is decided, resume with the `verify` skill. Nothing in the workstream continues until the decision is made.

## Resume after a decision request

When `workstream.md` is blocked on a decision request, read the decision first, from the ticket or from the person in the session. Accept only a decision recorded after the request's timestamp that names the request it answers. An older decision on the ticket or in `workstream.md` does not count, even a fix. Without a decision, the workstream stays blocked: report the ticket and owner it waits on, and start no corrective phase. With a decision, record it in `workstream.md` with its ISO timestamp and set the status back to `active`; the record names the request it answers. Then, in this order:

1. Record `stage-unblocked` with `--block-id decision-request`, the key `decision-request-<report timestamp>-done`, and the same stage and activity as the block.
2. For a fix or a cut, `exit --terminal-reason superseded`, then enter the owning stage. For a defer, continue the open Verify attempt.

Act on the decision:

- Fix: return the work to the owning stage the decision names or implies, through the normal correction route: Implement for a defect, Plan/planning or Plan/design for a plan or architecture cause, Scope for a changed criterion. The recorded fix decision resets the loop-back count to 0, so the fix gets the full schedule again. A third failure after it escalates again.
- Defer: each open finding is a follow-up with a proposed disposition, or keeps the ticket it has. When no implementation commits follow the last review that was not blocked, run no empty delta review: gate that review's findings again with the recorded decision, recording each deferred finding as `deferred`. A fresh Verify treats those findings as follow-ups and may `pass`, citing the decision as its basis.
- Cut: a Scope correction that removes or narrows the affected criterion. The criteria change, so the next Verify runs a full review against the current plan and starts a new review chain, even when the cut changes no code. A cut may also move a Must criterion to Should or Explicitly deferred; that is still a Scope correction and starts a new review chain.

Running out of loop-backs never produces `pass` on its own. Only a recorded decision unblocks the workstream. Frequent escalations are a signal to improve the skills, the guidance, or the architecture, not a normal path.

## Completion

Update `workstream.md` with the report path and verdict. A passing report hands off to `close` only when it links passing review evidence with matching plan and exact scope provenance, or a last review whose only remaining blockers the cited decision defers; a failing or blocked report names the owning corrective stage, or the decision request at loop-back 3 or later. Do not require deleted helpers, retired validation skills, or unavailable agents. With no tracker, the report holds the follow-ups only with the decision owner's approval.
