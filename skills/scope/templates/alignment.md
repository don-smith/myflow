---
kind: myflow-alignment
workstream: "{workstream-id}"
stage: Scope
status: ready # in-progress | ready | blocked | complete | superseded
created_at: {iso_timestamp}
updated_at: {iso_timestamp}
repository_map: {resolved repository-map path from myflow map discover}
upstream: []
related_artifacts:
  - "{workstream-manifest-path}"
planning_depth: lightweight # trivial-in-session | lightweight | full
suggested_next_action: "{skill and artifact path}"
alignment_document: "{cloudless:// document link | file path | none}" # none: the shared sections stay in this record
# Only when alignment_document is none or a brief; otherwise the shared document holds these:
ticket: "{ticket link | none}"
ui_changes: no # yes | no
ui_mockup: "{mock-up link | none}"
---

# Scope record: {topic}

## Shared Alignment Document

- Document: `{alignment_document link or path | none}`
- Accepted shared document: `{Cloudless document version | file SHA-256}` at `{iso_timestamp}`

When the document is a brief that several tickets share, keep `ticket`, `ui_changes` and `ui_mockup` in this record's frontmatter, and keep the Acceptance Criteria section here with only this workstream's criteria, and name the brief's criterion that each one comes from. Delete the other shared sections.

When there is no external shared document, the shared sections (Intent and Beneficiary through Appetite) stay in this record. Delete them here when a shared document holds them.

## Intent and Beneficiary

{What problem are we solving, and for whom?}

## Desired Outcome

{What changes when this succeeds?}

## Non-Goals

{Never part of this work}

- {Explicitly out of scope}

## Acceptance Criteria

### Must

- [ ] M1 — {Concrete, observable outcome-level check; a miss blocks Verify}

### Should

- [ ] S1 — {Wanted, observable outcome; a miss is a follow-up unless another trace holds}

### Explicitly deferred

- {Wanted later, not in this work} — {ticket reference, or `none yet`}

## Appetite

{Optional, one line: how much this iteration takes on. Delete this section when not needed.}

## Project Context

- Read: {link to each requirements page, term, or decision that applies, and what it says that matters here | `none mapped`}
- Expected to change: {link to each page whose text this work will make wrong or incomplete | `none`}

## Classification and Risk

- Work type: `{feature | defect | technical debt | operational | documentation | other}`
- Flow Item type: `{Feature | Defect | Debt | Risk | Unknown}`
- Risk level: `{low | medium | high}`
- `ambiguous_intent`: `{yes | no}`
- `architecture_impact`: `{yes | no}`
- `external_dependency`: `{yes | no}`
- Constraints: {relevant repository, delivery, or operational constraints}

## Selected Workflow Depth

`{lightweight | full}`

Rationale: {why this depth fits; state why a standalone design is or is not expected.}

## Selected Specialists

- `{skill | none}` — {question it must answer and its expected return artifact/action}

## Decisions

- decision: {decision}
  source: user_provided | agent_inferred | deferred | evidence_confirmed
  rationale: {why}
  affects: scope | acceptance_criteria | risk | stage_selection | implementation

## Open Questions and Blockers

- {question or blocker} — {owner / next action, or `None`}

## Suggested Next Action

`{exact specialist or plan command}`

Rationale: {why this is the next safe action}

## Evidence and References

- `{ticket, note, repository-map source, or narrow file inspected}` — {what it established}

## Context Checkpoint

- Status: `{ready | blocked}`
- Stage: `Scope`
- Updated: `{iso_timestamp}`

### Completed

- {Alignment outcome, tiered acceptance criteria, risk, and depth are settled}

### Decisions

- {Decision} — {outcome and source/evidence}

### Working Set

- Current artifact: `{this Scope record path}`; shared document: `{alignment_document | none}`
- Relevant files / sources: `{paths and why they matter}`
- Evidence and verification state: {what Scope observed; no implementation verification claimed}

### Open Questions or Blockers

- {Question or blocker} — {owner / next action, or `None`}

### Next Action

{Single next safe action.}

---

## Rehydration Manifest

### Read First

1. Run the MyFlow repository-map resolver, `myflow map discover --cwd <git-root>`, and read its selected map when `found`
2. `{workstream-manifest path}` — full
3. `{this Scope record path}` — full
4. The shared alignment document, when `alignment_document` names one — full
5. `{selected specialist evidence, if any}`

### Verify Current State

- `git status --short`

### Key Decisions to Preserve

- {Decision}: {outcome}

### Next Command

`{exact selected specialist or plan command}`
