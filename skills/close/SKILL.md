---
name: close
description: Use after a passing MyFlow Verify report to make proportionate closeout decisions, preserve continuity, and decide delivery with the developer.
argument-hint: "[validation-report-path | workstream path]"
disable-model-invocation: true
---

# Close

Close consumes Verify evidence; it does not repeat validation or force ceremonial work. Implementation phase commits already exist. Close alone may create a separate final closeout commit.

## Rehydrate

1. Run the repository-map resolver through the `myflow` command: `myflow map discover --cwd <git-root>`. Read its selected map when found.
2. Read `workstream.md`, the validation report, accepted plan, and current Git state. Read the acceptance criteria by the alignment document reference rule in `../myflow/references/artifact-and-stage-boundary-contract.md`. Do not trust only the validation report's top-level verdict. Follow its linked review artifact and read the review artifact before entering Close.
3. Without a loop-back, confirm the linked review artifact exists, names the same accepted plan and implementation range or exact implementation scope as the validation report/checkpoint, contains the required review evidence, and has a passing review verdict. After a loop-back, the review evidence is a review chain: the last full review plus each later delta review, each naming the one before it as `prior_review`. A blocked review is never a link. Read every link. Each link names the same accepted plan and contains the required review evidence; together their scopes cover the exact implementation scope in the final Verify report, its `Implementation scope`. Earlier links may fail; the last review in the chain passes, or its only remaining blockers are deferred by a recorded decision that the final Verify report cites. For commit-list review, require the exact scope spec and resolved commit set to match for each link; range base/head alone is insufficient. Missing, failing, blocked, or mismatched review evidence prevents Close and returns to Verify or the recorded corrective owner; in a chain, failing applies to the last link unless it meets the defer rule. A chain whose scopes do not cover the implementation scope, or whose last review neither passes nor meets that defer rule, also prevents Close.
4. Check every planned slice for its Plan, Implement, and passing Verify evidence, with applicable cumulative checks for the outcome. Confirm that the final Verify report covers all changes since the last correction. List unresolved journal observations separately from unresolved product work. Record an owner and destination for each substantive follow-up; leave incomplete journal recording visible as audit debt. Do not require an assessment, resolved episode, or audit-gap approval to do legitimate work or Close. Neither journal status nor an exception substitutes for passing Verify and linked review evidence.
5. Determine the closeout path: `<workstream-root>/<workstream-id>/close/<timestamp>_<topic>.md`.

## Stage boundary

Record this stage with `myflow stage`. Pass `--repository-root <git-root>` on every subcommand — the same `<git-root>` resolved in step 1 — because the command otherwise records against its working directory, which may not be the target repository. It derives every idempotency key; never write lifecycle JSONL directly.

- After the passing Verify handoff: `enter --stage Close --activity closeout --workstream <workstream-id> --repository-root <git-root>`.
- When the closeout summary is accepted: `accept --artifact <path>`. Report unresolved audit entries in the summary without treating them as permission checks.
- To end the workstream: `exit --terminal-reason workstream-closed`. That one call records `activity-completed`, `stage-completed`, and `workstream-closed` in order.
- If Close discovers a defect or changed basis, record the finding, enter its owning stage, and run a fresh Verify before returning to Close. Do not close on unverified work.

Record a real wait with `stage-blocked` and `stage-unblocked` through `myflow journal`. Read `../myflow/references/stage-boundary.md` for what happens when a step fails. Preserve every earlier attempt and accepted artifact as history.

## Determine proportionate actions

With the developer, select only actions supported by Verify evidence or mapped repository policy:

- documentation/status update when product behavior or mapped policy requires it. Write or revise that documentation with `technical-writing`, including the closeout summary and the final commit message;
- project context update, when the map names a **Project context** start page. Compare what shipped with the pages the Scope record expected to change and the requirements the plan cites. Propose the exact change to each page that is now wrong or incomplete, and make it through the `cloudless` skill, or in the file, after the developer agrees. Describe what is true now; leave out status, history and test evidence. Keep requirement IDs. Record a new decision only when it meets the project's own bar for one;
- brief update, when the alignment document is a brief that several tickets share: correct it only where the agreed outcome changed, with the developer's agreement. When this was its last open ticket, suggest the closing steps the brief names;
- learning capture, retrospective, or tabled note only when an observation warrants it;
- changelog/release preparation only when delivery policy requires it;
- a closeout summary whenever close decisions, manual evidence, or follow-ups need to remain resumable.

Do not force a retro, memory edit, status rewrite, AGENTS edit, empty tabled file, branch operation, or integration action. Preserve unresolved follow-ups with a destination. Every tracked follow-up has a ticket destination in the tracker the repository map names. When the map names no tracker, "Verify report (report-only, approved by <decision owner>)" is the destination for the follow-ups the decision owner approved. A learning artifact or a tabled note holds learnings only, never tracked work.

## Closeout and delivery

Write/update the closeout summary with Verify verdict, per-slice and applicable cumulative checks, what shipped, every project context page updated (or `none needed`, with the reason), applicable documentation/learning actions, outstanding manual evidence, final commit state, integration decision, and every follow-up destination. Report unresolved observations and journal failures honestly; do not claim a complete audit trail while one remains. Update `workstream.md` with the summary and next action.

When `workstream.md` names a `ticket`, offer to set it to `done` and add the closeout reference through the `cloudless` skill. Act only on the person's yes.

If closeout changes exist, use `commit` for one distinct final closeout commit after developer approval. Phase commits are never folded into it. Before release, when the person has not set up a sync for the MyFlow home, mention that MyFlow does not sync artifacts off the machine. Ask the developer whether to push, merge, create a PR, keep the branch, or defer delivery; follow mapped policy when it exists. Do not infer an integration policy.

## Completion and correction

A complete workstream has a passing validation report, linked passing review evidence with valid provenance, a recorded delivery decision, and no unowned follow-up. If new evidence exposes an implementation defect, return to Implement; route plan/design/outcome changes to their owning stage and retain the summary as resumable evidence.
