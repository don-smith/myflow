---
name: code-review
description: Use when reviewing a branch, commit range, pull request, or work-in-progress change against its specification and repository standards.
---

# Code review

Produce a bounded, independent review with an auditable gate.

## Pin the scope

Run the repository-map resolver, `myflow map discover --cwd <git-root>`, and read mapped instructions. Require a scope spec and accepted plan or equivalent specification; Verify supplies its exact implementation scope (`base..head`, `empty-tree..head` when implementation starts at the root commit, or an explicit comma/whitespace commit list) and accepted plan.

Execute the active adapter from this skill's directory and retain its full output. The helper path is relative to this installed `skills/code-review/SKILL.md`:

```bash
node _helpers/review-range.mjs "<scope-spec>"
```

Record scope status, strategy, base, tip, range, resolved commits, dirty state, changed-files count, and every changed file by decoding each manifest entry as a JSON string so whitespace and control characters remain unambiguous. Read the generated `patch_path` and give every reviewer that same patch evidence with the complete manifest, scope provenance, plan, and mapped sources. The `all` patch preserves committed, cached, unstaged, and untracked layers separately so opposing index and worktree changes remain visible. A `commit-list` manifest is the union of each resolved commit's diff relative to its first parent, with the empty tree as a root commit's parent; its patch contains matching labeled per-commit sections. For commit-list review, retain the exact scope spec and resolved commit set; range base/head alone is insufficient. `scope_status: invalid` or `empty`, a truncated manifest, unreadable patch evidence, unresolved revision, or mismatch with Verify's exact scope provenance makes review **blocked**. Dirty state outside an explicit range is an exclusion. A missing plan/equivalent spec blocks Spec Fidelity. Documented standards may be unavailable; still apply maintainability judgment.

Verify also gives the loop-back number, which sets the bar but not the review kind. A review of the whole implementation is a `full` review. For a delta, Verify gives the commit list of the implementation commits made since the last review that was not blocked, and that review artifact; review that delta as a `delta` review and record the previous artifact as `prior_review`. A blocked review is redone over the same scope with the same `prior_review`; it is never a link in the review chain. Verify also gives any recorded decision that defers findings.

## Run three independent lanes

Launch exactly three required fresh-context reviewers in parallel:

- **Correctness and Risk:** trace behavior through callers, tests, boundaries, regressions, and failure paths. Add security checks when trust, auth, permissions, secrets, input, or sensitive data change. Add dependency checks when manifests, locks, imports, versions, or external APIs change.
- **Standards and Maintainability:** apply mapped rules, then inspect clarity, duplication, coupling, needless generality, tests, and maintainability. Repository rules override generic heuristics.
- **Spec Fidelity:** compare every acceptance criterion, every phase outcome, and every exclusion, plus each requested behavior in the accepted plan, with the implementation; identify omissions, wrong behavior, and scope creep. Explicitly deferred items count as exclusions: building one is scope creep, which blocks only through a trace of its own.

Fresh context and parallelism follow `../myflow/references/capabilities.md`. Run the three lanes in parallel when the host supports it, otherwise one after another with the same scope each. When subagents are unavailable, run each lane as a fresh session whose input is the scope spec, the complete manifest, the patch evidence, the accepted plan, and the mapped sources. A missing subagent facility never blocks the review; it only changes how each lane is run.

In a delta review, the three lanes run over the delta:

- Correctness and Risk looks for regressions the fix caused.
- Standards and Maintainability reviews the delta.
- Spec Fidelity re-checks every blocking finding still `open` anywhere in the review chain by its stable ID and records `resolved`, `open`, or `deferred` when a recorded decision defers it. An `open` finding blocks under the same loop-back bar as a new one.

New findings in the delta follow the same rubric, trace, and gate.

Each lane must return its own evidence from the supplied scope. Record the run ID and agent identity actually used for each fresh review lane. Use locally available agents; no model matrix is required. Do not accept a pass verdict, checklist, or unsupported assurance as lane evidence. If a lane fails to return, or any lane misses part of the manifest, block rather than silently pass.

## Normalize and verify

Retain only actionable findings. Assign a stable ID (`CR-001`, `SM-001`, or `SF-001`) and severity:

- **P0:** exploitable security/safety failure, irreversible data loss/corruption, or broad outage.
- **P1:** incorrect behavior, regression, unmet requirement, or material operational/maintenance failure.
- **P2:** bounded improvement without demonstrated incorrect behavior; P2 does not block.

Every P0/P1 finding also carries `Trace:`, the commitment it breaks. Use exactly one value:

- `must-criterion <ref>`: a Must acceptance criterion, cited by its alignment ID, such as `M2`, or by its position or quoted text when the alignment has no IDs. When an alignment does not tier its criteria, every criterion counts as Must.
- `adr <ref>`: an architecture decision record.
- `architectural-rule <source>`: an architectural rule in a mapped or linked source.
- `golden-path <correctness|data-integrity|security>`: a correctness, data-integrity, or security failure on the golden path. A severe security or data-loss risk counts even when it is uncommon.
- `none`: none of the above.

A missed Should criterion is never a `must-criterion` trace. Unless another trace holds on its own, it takes `Trace: none` and is a follow-up that does not block.

Every retained finding needs its stable ID, P0/P1/P2, failure mechanism, affected behavior or requirement, smallest fix, and source lane. A P0/P1 finding also needs its trace. For an implementation defect, cite changed `file:line` plus a verbatim quote. For an omission, cite the accepted plan or spec `path:line` with a verbatim quote and the nearest expected implementation seam. Changed-code evidence is required only when related code exists.

Send provisional P0/P1 claims to a separate fresh-context verifier for independent verification. Take that fresh context the same way the lanes do. Record the run ID and agent identity actually used for independent P0/P1 verification. It inspects the cited code and callers, establishes the mechanism, and returns `confirmed`, `falsified`, or `inconclusive` with evidence. It also checks the trace against its cited source and records the trace it confirms, or `none` when the cited trace does not hold. Drop falsified claims, retain confirmed claims, and block on inconclusive P0/P1 or a verifier that returns no evidence. Do not change severity merely to alter the gate.

From loop-back 2 on, a traced finding, new or `open`, also needs executed evidence: a failing test, or a reproduction with its command and observed output. It also needs exactly one root-cause tag: `ac-ambiguous`, `edge-case-boundary-unclear`, `fix-regression`, `review-missed`, `plan-wrong`, or `other`. The verifier records the evidence it ran and the tag.

## Gate and persist

- confirmed P0/P1 with a trace (from loop-back 2 on, with executed evidence and a root-cause tag) → **fail**;
- confirmed P0/P1 with `Trace: none` → **follow-up**, which does not block;
- from loop-back 2 on, a traced finding without executed evidence and a root-cause tag → **follow-up**, which does not block;
- an earlier blocking finding recorded as `open` → **fail**, under the same loop-back bar;
- a finding a recorded decision defers → **deferred**, a follow-up that does not block;
- missing mandatory evidence, incomplete scope, a required fresh review that returned unavailable, or inconclusive verification → **blocked**;
- otherwise → **pass**; retained P2 findings do not block.

Code review only classifies findings. It files no tickets; Verify files follow-ups and retained P2 findings in the tracker.

Write `templates/review.md` under the workstream `verify/` directory. Include plan provenance, scope, lane evidence, retained findings with their traces, P0/P1 verification, exclusions, and review verdict. The validation report must link this durable artifact and copy its exact scope provenance and verdict; a prose summary is not a substitute.
