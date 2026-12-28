---
kind: myflow-plan
workstream: "{workstream-id}"
stage: Plan
status: ready # in-progress | ready | blocked | complete | superseded
created_at: {iso_timestamp}
updated_at: {iso_timestamp}
repository_map: {resolved repository-map path from myflow map discover}
upstream:
  - "{alignment artifact path}"
  - "{design artifact path, when used}"
related_artifacts:
  - "{research and specialist artifacts}"
---

# {Topic} — Implementation Plan

## Outcome and Acceptance Criteria

{Tiers as Scope set them.}

- [ ] M1 — {Must: observable outcome from Scope}
- [ ] S1 — {Should: observable outcome from Scope}

## Design Disposition

**Disposition:** `structural design required`

- Design artifact: `{path}`
- Settled direction: {summary}
- Interfaces, seams, dependencies, and operational consequences: {summary}

## Implementation Phases

### Phase 1: {Name}

- Outcome: {independently useful, verifiable result}
- Files / modules: `{paths}`
- Changes: {executable description}

#### Automated Verification

- [ ] {command or test}

#### Manual Verification

- [ ] {human check, owner, or `Not required`}

## Verification Map

| Tier | Acceptance criterion | Observable behavior or seam | Test level | Test location / command | Status |
|---|---|---|---|---|---|
| {Must | Should} | {criterion ID} | {behavior/seam} | `{unit | integration | contract | e2e | manual}` | `{path, test name, command, or step}` | planned |

### Explicit Exclusions

- {Explicitly deferred item} — Explicitly deferred, {ticket reference, or `none yet`}
- {Criterion or risk not tested} — {reason and follow-up, or `None`}

## Commit and Delivery Strategy

Each completed phase is committed after its automated criteria and required repository checks are green. Manual verification remains visible for Verify. {Repository-specific integration constraints.}

## Context Checkpoint

- Status: `ready`
- Stage: `Plan`
- Updated: `{iso_timestamp}`
- [ ] UI mock-up: `ui_changes: no`, or `ui_mockup` links the mock-up — a plan with `ui_changes: yes` and no mock-up is not `ready`

### Completed

- {Accepted phases and verification map}

### Decisions

- {Decision} — {outcome and evidence}

### Working Set

- Current artifact: `{this plan path}`
- Relevant files / sources: `{paths and why they matter}`
- Evidence and verification state: {planned checks and manual checks pending}

### Open Questions or Blockers

- {None — a ready plan has no material open question}

### Next Action

Start implementation in a fresh session.

---

## Rehydration Manifest

### Read First

1. Run the MyFlow repository-map resolver, `myflow map discover --cwd <git-root>`, and read its selected map when `found`
2. `{workstream manifest path}` — full
3. `{this plan path}` — full
4. `{design and specialist artifacts needed for implementation}`

### Verify Current State

- `git status --short`

### Key Decisions to Preserve

- {Decision}: {outcome}

### Next Command

The `implement` skill with `{this plan path}`
