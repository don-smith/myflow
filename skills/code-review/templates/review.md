---
template_version: 3
date: {ISO timestamp with timezone}
repository: {repository identity}
branch: {branch}
head_commit: {current HEAD}
accepted_plan: {path or equivalent spec source}
scope_spec: {exact input passed to review-range.mjs}
scope_status: {ready | empty | invalid}
scope_strategy: {branch-all | first-parent | explicit-range | commit-list | working-tree}
resolved_commits: {ordered comma-separated full commit IDs for commit-list, or n/a}
range_base: {exact base or orientation base for commit-list, or n/a}
range_head: {exact head or orientation tip for commit-list, or n/a}
dirty_state: {clean | dirty}
changed_files_count: {N}
review_kind: {full | delta}
prior_review: {path to the last review that was not blocked, for a delta review or a redone blocked review, or n/a}
loop_back: {loop-back number from Verify, or n/a outside Verify}
review_verdict: {pass | fail | blocked}
findings: {p0: N, p1: N, p2: N}
tags: [code-review, verify]
---

# Code review: {scope}

## Provenance and scope

- Accepted plan: `{path or equivalent spec source}`
- Review kind: `{full | delta}`; prior review: `{path or n/a}`; loop-back: `{n}`
- Scope status: `{ready | empty | invalid}`
- Scope strategy: `{branch-all | first-parent | explicit-range | commit-list | working-tree}`
- Exact scope spec: `{input passed to review-range.mjs}`
- Resolved commit set: `{ordered comma-separated full commit IDs, or n/a}`
- Range base: `{hash, orientation base, or n/a}`
- Range head: `{hash, orientation tip, or n/a}`
- Commit-list provenance: retain the exact scope spec and resolved commit set; range base/head alone is insufficient.
- Dirty state: `{clean | dirty}`; {included or explicit exclusion}
- Adapter command: `node _helpers/review-range.mjs "{scope spec}"`, run from the installed `code-review` skill directory
- In-scope files ({N}):
  - `{path}`
- Exclusions: {none or reasoned list}

## Lane evidence

Record the run ID and agent identity actually used for each fresh review lane. Use locally available agents; no model matrix is required.

| Fresh-context lane | Run ID | Agent identity | Status | Coverage and evidence |
|---|---|---|---|---|
| Correctness and Risk | {actual run ID} | {actual agent identity} | {complete / blocked} | {callers, tests, failure paths; conditional security/dependency checks and triggers} |
| Standards and Maintainability | {actual run ID} | {actual agent identity} | {complete / blocked} | {mapped standards or unavailable; maintainability evidence} |
| Spec Fidelity | {actual run ID} | {actual agent identity} | {complete / blocked} | {accepted-plan criteria and exclusions checked} |

## Retained findings

Repeat this block for each retained finding; write `None` when there are no findings. For an omission, the accepted plan or spec `path:line`, verbatim quote, and nearest expected implementation seam are mandatory. Changed-code evidence is required only when related code exists.

### {stable ID}: {P0 | P1 | P2}: {headline}

- **Evidence kind:** {implementation defect | omission}
- **Accepted plan/spec file:line:** `{path:line, required for omission}`
- **Spec quote:** `{verbatim accepted-plan/spec text, required for omission}`
- **Nearest expected implementation seam:** `{path:line or path, required for omission}`
- **Changed file:line:** `{path:line, required when related code exists}`
- **Changed-code quote:** `{verbatim changed code, required when related code exists}`
- **Trace:** `{must-criterion <ref> | adr <ref> | architectural-rule <source> | golden-path <correctness | data-integrity | security> | none}`, required for P0/P1
- **Failure mechanism:** {how the defect or omission occurs}
- **Affected behavior or requirement:** {observable impact or accepted-plan citation}
- **Smallest fix:** {minimal corrective action}
- **Source lane:** {Correctness and Risk | Standards and Maintainability | Spec Fidelity}
- **Executed evidence:** {failing test, or reproduction command and observed output; required for a traced finding to block from loop-back 2 on}
- **Root-cause tag:** `{ac-ambiguous | edge-case-boundary-unclear | fix-regression | review-missed | plan-wrong | other}`, required with the executed evidence

## Prior findings

For a delta review only; write `n/a` for a full review. Spec Fidelity re-checks every blocking finding still `open` anywhere in the review chain by its stable ID. An `open` finding blocks under the same loop-back bar as a new one. A finding a recorded decision defers is `deferred`, which does not block.

| Stable ID | Status | Evidence from the delta |
|---|---|---|
| `{ID}` | {resolved / open / deferred} | {evidence, or the decision that defers it} |

## Finding verification

Record the run ID and agent identity actually used for independent P0/P1 verification. The verifier confirms the trace along with the mechanism, and records `none` when the cited trace does not hold.

| Stable ID (P0/P1) | Run ID | Agent identity | Result | Confirmed trace | Independent evidence from code and callers |
|---|---|---|---|---|---|
| `{ID}` | {actual run ID} | {actual agent identity} | {confirmed / falsified / inconclusive} | `{trace or none}` | {evidence} |

Falsified claims are dropped from retained findings. Inconclusive P0/P1 claims block the review.

## Review verdict

**Review verdict:** `{pass | fail | blocked}`

- Confirmed P0 with a trace: {N}
- Confirmed P1 with a trace: {N}
- Follow-up P0/P1 (`Trace: none`): {N}; does not block
- Retained P2: {N}; does not block
- Prior findings still `open`: {N or n/a}; blocking under the loop-back bar
- Prior findings `deferred` by a recorded decision: {N or n/a}; does not block
- From loop-back 2 on, traced findings without executed evidence and a root-cause tag: {N or n/a}; follow-up, which does not block
- Missing mandatory evidence: {none or list}
- Gate basis: confirmed P0/P1 with a trace produces `fail`, from loop-back 2 on only with executed evidence and a root-cause tag; an earlier blocking finding still `open` blocks under the same loop-back bar; a finding a recorded decision defers is `deferred`, which does not block; confirmed P0/P1 with `Trace: none` is a follow-up, which does not block; missing mandatory evidence, incomplete scope, required fresh review unavailable, or inconclusive verification produces `blocked`; otherwise `pass`.
- Validation report link: `{path to report, or pending path for Validate to fill}`
