---
name: implement
description: Use when executing an accepted MyFlow implementation plan phase by phase in a fresh or resumed implementation session.
argument-hint: "<accepted-plan-path>"
disable-model-invocation: true
---

# Implement

Execute only an accepted plan. The orchestrator works autonomously through every phase, but it does not implement phases itself: exactly one fresh-context implementation subagent owns each phase. Run those children sequentially so each gets a clean context while their concise completion summaries preserve only the state needed to begin the next phase.

## Rehydrate

1. Run the repository-map resolver through the `myflow` command: `myflow map discover --cwd <git-root>`. Read the selected map when found.
2. Read the accepted plan, `workstream.md`, linked design/specialist evidence, and `git status --short`. If `workstream.md` is blocked on a decision request, follow the resume section of `../verify/SKILL.md` first.
3. Confirm the plan is `ready`, identify the first incomplete phase or an authorized corrective phase, and record the resolver-selected map path in the implementation checkpoint.
4. Before the first phase, read `ui_changes` and `ui_mockup` by the alignment document reference rule in `../myflow/references/artifact-and-stage-boundary-contract.md`. When `ui_changes: yes` and `ui_mockup` is empty or `none`, stop and return to Scope or Plan for the mock-up.

When failed Verify returns an implementation defect after all original phases are complete, create one bounded corrective phase from the linked findings. A fresh-context implementation subagent owns the corrective phase. The parent delegates it fresh; after the corrective phase is green, commit it, update the plan and workstream checkpoints, and immediately rerun complete Verify.

A corrective phase runs only when the failed report records `loop_back` 1 or 2, or after a fix decision that answers the latest decision request. At loop-back 3 or later, Verify has raised a decision request and the workstream waits, `blocked`, for the decision owner. Complete Verify means every Verify step; Verify chooses the review kind.

## Per-phase delegation loop

For every incomplete phase, create exactly one fresh-context implementation subagent, sequentially. Do not implement a phase directly in the orchestrator, combine phases in one child, or merely describe a delegation that you do not launch.

Take that fresh context the way `../myflow/references/capabilities.md` describes: a subagent where the host provides one, otherwise a fresh session started from the written phase brief. A host without subagents changes where the phase runs, never who owns it.

1. Give the child the accepted-plan path, its one phase's scope and success criteria, linked evidence, resolver-selected map path, current checkpoint and Git state, and phase-commit authority. It owns the entire phase: follow the test-first seam, make only phase changes, run every automated criterion and required repository check, keep manual verification visible, create the atomic phase commit via `commit` when green, and update the checkpoint.
2. Require a concise completion summary containing: phase outcome; changed files; commands and automated evidence; commit hash; checkpoint path/update; deviations; outstanding manual verification; current Git state; and next-phase or Verify readiness. The checkpoint records the same durable facts, including the resolved map path.
3. Consume that completion summary, then immediately launch the fresh-context child for the next incomplete phase. Do not stop for a progress report, confirmation, or context re-reading between green phases.
4. The phase child fixes an implementation defect within its approved phase. Work it discovers that the accepted plan does not cover becomes a ticket in the tracker the repository map names, linked to the workstream, and stays out of the phase; list the ticket in the checkpoint. If it finds the plan unexecutable/incorrect, return to Plan; if architecture or outcome changed, return to Design or Scope. Record the reason and do not conceal a correction as a completed phase.

## Stage boundary

Record this stage with `myflow stage`. Pass `--repository-root <git-root>` on every subcommand — the same `<git-root>` resolved in step 1 — because the command otherwise records against its working directory, which may not be the target repository. It derives every idempotency key; never write lifecycle JSONL directly.

- On entry and at the start of every phase: `enter --stage Implement --activity phase --workstream <workstream-id> --repository-root <git-root> --label <phase>`. The first call opens the attempt; each later call completes the previous phase's activity and opens the next.
- For an accepted checkpoint artifact: `accept --artifact <path>`.
- After the last phase: `exit`.
- When a correction changes earlier work, record the finding, owner, affected evidence, and checks to rerun in the checkpoint and manifest. Use `correct --action note` when available, then enter the owning stage. Continue legitimate work if journal recording fails; retain the error for repair. A passing earlier Verify does not cover later changes.

Read `../myflow/references/stage-boundary.md` for what happens when a step fails. Preserve completed attempts, phase commits, and accepted artifacts as history.

## Enter Verify automatically

After the final green phase commit, update `workstream.md` to make the accepted plan and implementation checkpoint the authoritative Verify input. Continue in the same parent session: resolve `../verify/SKILL.md` relative to this installed `skills/implement/SKILL.md`, read it, and execute its instructions immediately with the accepted-plan path. Proceed without developer action and do not stop after printing a command.

Invoking the `verify` skill by hand with the accepted-plan path is recovery/rehydration only, for a new session resuming an interrupted transition. It is not the normal Implement-to-Verify gate.

Verify writes its report under `<workstream-root>/workstreams/<workstream-id>/verify/` when the mapped workstream root is not already the repository root. It owns validation, linked review evidence, and the conditional manual-verification brief. Do not create the final closeout commit in Implement.

## Guardrails

- Do not start from a flat legacy artifact path or an absent helper script.
- Do not invoke `code-review` as an implementation gate; Verify owns it.
- Do not stop after a green phase: consume its completion summary and continue to the next incomplete phase or Verify.
- Do not expand scope without returning the decision to its owning stage.
