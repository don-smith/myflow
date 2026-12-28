---
workstream: "{workstream-id}"
ticket: "{cloudless://team.cloudless.backlog.team/tickets/<id> | none}"
ui_changes: no # yes | no
ui_mockup: "{cloudless://team.cloudless.exhibits.team/snapshots/<id> | none}"
---

<!--
Template notes; leave them out of the written document.
- This document is shared with collaborators. Keep agent-facing content (risk, decisions, specialists, checkpoint, rehydration) in the Scope record.
- Give it a human-readable title. For a new file, the file name becomes the document title: use the title, with no timestamp in the file name.
- Use inline links only, such as [text](link). Reference-style links do not survive.
-->

# {Human-readable title}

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

- [ ] {Wanted later, not in this work} — {ticket reference, or `none yet`}

## Appetite

{Optional, one line: how much this iteration takes on. Delete this section when not needed.}

## Links

- [Ticket]({ticket link}) — {or `none`}
- [UI mock-up]({mock-up link}) — {or `none`; required before Implement when `ui_changes` is `yes`}
