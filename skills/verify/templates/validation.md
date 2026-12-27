---
kind: myflow-validation
workstream: {workstream-id}
stage: Verify
status: {ready for pass; blocked for fail or blocked}
created_at: {iso_timestamp}
updated_at: {iso_timestamp}
repository_map: {resolved repository-map path from myflow map discover}
plan: {accepted plan path}
implementation_checkpoint: {checkpoint path or plan state}
loop_back: {n: the count of `fail` reports since the later of the last `pass` and the last recorded fix decision, plus one; blocked reports do not count}
---

# Validation: {workstream title}

Apply this mapping exactly: confirmed P0/P1 with a trace produces validation verdict `fail`; confirmed P0/P1 with `Trace: none` is a follow-up, which does not block; missing mandatory scope or evidence, unavailable lane, or inconclusive verifier produces validation verdict `blocked`. Frontmatter status is `ready` only for `pass` and `blocked` for `fail` or `blocked`. An earlier blocking finding that the delta review records as `open` stays blocking. From loop-back 2 on, a traced finding blocks only with executed evidence and a root-cause tag; otherwise it is a follow-up. At loop-back 3 or later, a `fail` is a decision request, not a return to Implement.

## Verdict

`{pass | fail | blocked}` — {one-sentence basis}

- Loop-back: `{n}` — {1: normal fail | 2: findings block only with executed evidence and a root-cause tag | 3 or later: decision request}
- Decision basis: `{n/a | recorded decision in workstream.md that this report cites}`

## Criterion Coverage

| Acceptance criterion | Evidence / seam | Result |
|---|---|---|
| {criterion} | {command, inspection, or explicit exclusion} | {pass | fail | pending} |

## Automated Evidence

- `{command}` — {result}

## Review Evidence

- Review artifact: `{path to separate review artifact}`
- Review kind: `{full | delta}`; prior review: `{path to previous review artifact, or n/a}`
- Review chain: {the last full review and each later delta review, in order; together their scopes cover the exact implementation scope}
- Accepted plan: `{accepted plan path recorded by review}`
- Review scope strategy: `{explicit-range | commit-list | other strategy}`
- Review scope spec: `{exact input passed to review-range.mjs}`
- Review resolved commit set: `{ordered comma-separated full commit IDs for commit-list, or n/a}`
- Review range base: `{exact first implementation commit parent, exact Git empty-tree hash for root-inclusive scope, orientation base for commit-list, or n/a}`
- Review range head: `{exact final implementation commit, orientation tip for commit-list, or n/a}`
- Commit-list provenance: copy the exact scope spec and resolved commit set; range base/head alone is insufficient.
- Review verdict: `{pass | fail | blocked}` — {gate basis}
- Correctness and Risk: `{complete | blocked}` — {evidence}
- Standards and Maintainability: `{complete | blocked}` — {evidence or documented standards unavailable}
- Spec Fidelity: `{complete | blocked}` — {accepted-plan evidence}
- Confirmed P0/P1 with a trace: `{count}` — {finding IDs and traces, or none}
- Follow-up P0/P1 (`Trace: none`): `{count}` — {finding IDs or none; non-blocking}
- Retained P2: `{count}` — {finding IDs or none; non-blocking}
- Earlier blocking findings: {ID → `resolved` | `open`, or n/a for a full review}
- Loop-back 2 or later: {each blocking finding with its executed evidence and root-cause tag: `ac-ambiguous` | `edge-case-boundary-unclear` | `fix-regression` | `review-missed` | `plan-wrong` | `other`}

## Follow-ups

Verify files these in the tracker the repository map names. Each ticket links back to the workstream.

- Tracker: `{tracker from the repository map}` or `no tracker is mapped`
- Follow-up P0/P1 tickets, one per finding: {finding ID → ticket reference, or none}
- Cumulative P2 ticket: `{ticket reference recorded in workstream.md, or none}` — {created or updated; P2 finding IDs added}
- Without a tracker: {each follow-up listed here with its finding ID and headline}
- Discovered work: {ticket reference for work the accepted plan does not cover, or none}
- Decision request: `{n/a | ticket reference}` assigned to `{decision owner from the repository map}` — {open blocking findings and their tags; offers fix, defer, or cut; or why assignment was not possible}

## Deviations and Defects

- {None, or deviation/defect and its owner}

## Manual Verification Brief

- `{not required | required}`
- {Developer steps and expected observation, or why no human check applies}

## Explicit Exclusions

- {exclusion and rationale, or None}

## Owner-Correct Next Action

{ the `close` skill | the `implement` skill with `<plan>` (loop-back 1 or 2, or after a fix decision) | decision request: workstream `blocked` on `<ticket>` and `<decision owner>` | the `plan` skill with `<input>` | the `design` skill with `<input>` | the `scope` skill with `<input>` }

## Context Checkpoint

- Status: `{ready | blocked}`
- Stage: `Verify`
- Completed: {checks and review evidence}
- Resolved map: `{path}`
- Next action: {owner-correct handoff}

## Rehydration Manifest

1. Run `myflow map discover` and read the selected map when found.
2. Read this report, the accepted plan, `workstream.md`, and implementation checkpoint.
3. Check `git status --short` before taking the recorded next action.
