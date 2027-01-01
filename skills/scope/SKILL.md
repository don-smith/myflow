---
name: scope
description: Begin a MyFlow workstream with right-sized, code-light scoping. Establishes a workstream ID and durable alignment artifact when needed, selects only the specialists the work requires, and offers an isolated worktree or trunk-based path.
argument-hint: "[rough idea | transcript | ticket path | notes path]"
---

# Scope

Scope is Stage 1 of MyFlow. It turns a rough request into a shared understanding of the outcome, acceptance criteria, risks, and appropriate workflow depth. It is collaborative and code-light: it reads the repository map and named evidence, but does not perform architectural reconnaissance or implementation.

**Announce at start:** "I'm using the `scope` skill to establish the outcome, risk, and right-sized path for this workstream."

## Output

For non-trivial work, Scope creates or updates:

```text
<workstream-root>/<workstream-id>/
  workstream.md
  scope/<timestamp>_<topic>.md
```

The shared sections of the alignment go in a **shared alignment document** that collaborators can edit, when the repository has a home for one. The `scope/` file is the **Scope record**: MyFlow's own agent-facing record, which links the shared document.

The workstream root is the `workstreams` directory the artifact-store resolver reports as `workstreamRoot`; the resolver-selected repository map may provide a repository-specific root and branch/worktree policy.

A truly trivial, uninterrupted change may remain in conversation. It is not resumable. If it expands or pauses, create a lightweight plan before continuing.

## Flow

1. Read repository context → 2. Frame the request → 3. Establish workstream and checkout path → 4. Align outcome and risk → 5. Select depth and specialists → 6. Write durable state → 7. Present the next action

## 1. Read repository context

1. Start at the Git root. Run `myflow map discover --cwd <git-root>`, record the resolved map path, and read it when `found`. Follow its mapped operating instructions and artifact policy. If it is missing or stale for needed work, recommend `onboard`; do not invent repository policy.
   When the map's `Tracker` is `none` or missing, open with a prominent warning: **No tracker is mapped. Follow-ups from this workstream won't be tracked, and Verify will ask for approval before keeping them only in its report.**
2. Read user-provided tickets, notes, or named files fully. When a ticket links to a brief, read the brief too: it is what the team agreed for every ticket that links to it. Do not launch broad codebase exploration by default.
3. When the map names a **Project context** start page, read that page, then only the requirements, terms, and decisions it points to for the area this work touches. Do not read the whole collection. When the map names none, skip this step. When a page the work needs cannot be read, say so; do not guess what it says.
4. Ask for a short description when no usable input is provided.

Scope may inspect a narrow source area only when it is necessary to classify material risk or choose a specialist. Deeper codebase, architecture, or external investigation belongs to the selected specialist.

## 2. Frame the request

Reflect the tentative understanding before detailed questions:

```markdown
Here is my current frame:
- Outcome / beneficiary:
- Work type:
- Likely size and risk:
- Known constraints:
- What we still need to settle:
```

Ask whether an alignment document already exists (a `cloudless://` document link or a mapped file path) and whether the work implements a ticket. Read an existing document as the alignment document reference rule in `../myflow/references/artifact-and-stage-boundary-contract.md` describes, and start the frame from it. Ask whether the work changes UI, and record the answer as `ui_changes` (`yes` or `no`).

When the project context, the brief, the ticket and the request disagree, show the conflict and ask which is right. Do not choose silently.

Ask focused questions until the work has, at minimum:

- intent and beneficiary;
- desired outcome and explicit non-goals;
- concrete, outcome-level acceptance criteria, sorted into Must, Should, and Explicitly deferred tiers;
- constraints and material risks; and
- enough information to choose a workflow depth and next action.

Acceptance criteria must be observable but normally do not name files, test names, commands, or a technical design. Plan later owns those details in its verification map.

Sort the acceptance criteria into three tiers:

- **Must** criteria (`M1`, `M2`, …) are what the work answers to. Among acceptance criteria, only a Must criterion is a `must-criterion` trace.
- **Should** criteria (`S1`, `S2`, …) are wanted, and Verify checks them. A missed Should criterion does not block on its own; it is a follow-up unless another trace holds.
- **Explicitly deferred** items are wanted later, not in this work. They carry no ID, and each names its destination: a ticket, or `none yet`.

Non-goals stay a separate list. A non-goal is never part of this work; an Explicitly deferred item is wanted later. Scope may also record an optional one-line appetite that bounds this iteration, such as "first iteration: happy path and data integrity; concurrency and recovery are out."

## 3. Establish the workstream and checkout path

Before writing the Scope record, establish a filesystem-safe **workstream ID**. Derive a concise kebab-case ID from the agreed topic, a ticket identifier, or an existing branch when unambiguous. Ask the developer only when it cannot be safely inferred. The ID is stable for the workstream; it is not necessarily the branch name.

Record the optional `flow_item_type` as `feature`, `defect`, `debt`, `risk`, or `unknown` in `workstream.md`. Use only an explicit developer, ticket, or alignment classification. Do not infer it from prose. Flow Item type describes the value-stream item; implementation risk describes delivery uncertainty. They are separate fields, and `unknown` is valid.

Inspect the current branch, Git root, and repository-map branch/worktree policy. Present the applicable path:

- **Isolated branch/worktree:** when repository policy permits and the developer chooses it, propose a branch such as `feature/<workstream-id>` and a worktree path. Create it before finalizing the durable artifact. Write `workstream.md` and the Scope record directly in that worktree; do not copy artifacts between checkouts.
- **Current checkout / trunk:** when the repository uses trunk-based development, policy disallows branches, or the developer declines isolation, create the same workstream directory in the current checkout and record that choice.

Do not force a branch or worktree. Do not create one without confirmation. If a workstream directory already exists, read its manifest and resume or explicitly supersede it instead of silently creating a duplicate.

Read `skills/myflow/templates/workstream.md` relative to this skill's sibling `myflow` skill before creating the manifest. The manifest is the directory index: keep its current stage, authoritative artifact, stage-progress table, branch/worktree, and next action current.

## 4. Align outcome and risk

Use the following risk triggers visibly:

- `ambiguous_intent` — goal, beneficiary, success condition, or non-goals remain unclear.
- `architecture_impact` — likely changes an interface or seam, public contract, persistence, major abstraction, or cross-module flow.
- `external_dependency` — touches integration, auth, deployment, paid service, data-loss risk, or third-party API.

Record meaningful decisions with provenance:

```markdown
- decision: {decision}
  source: user_provided | agent_inferred | deferred | evidence_confirmed
  rationale: {why}
  affects: scope | acceptance_criteria | risk | stage_selection | implementation
```

Unresolved material questions make the Scope record `blocked`; do not conceal them in prose.

## 5. Select depth and specialists

Choose the smallest safe path with the developer:

| Path | Use when | Scope output / next action |
|---|---|---|
| Trivial, in-session | One reversible, known change; known validation; no new/changed interface, dependency, persistence, security, integration, or operational behavior; no expected interruption | State the outcome, acceptance check, and locked-into-existing-architecture conclusion in conversation. Implement directly only while uninterrupted. |
| Lightweight | Low-risk but worthwhile work, likely to outlive this turn, or needing implementation authority | Write the Scope record; next action is a lightweight Plan with a design disposition. |
| Full | Uncertainty, multiple approaches, architectural impact, new pattern/dependency, multi-phase work, or meaningful external/operational risk | Write the Scope record; select only needed specialists before a standalone Design and Plan. |

Select specialists by evidence rather than forcing a chain:

- `discover` for unresolved requirements, which returns a requirements document in this workstream's `scope/` folder for the Scope record to link;
- `research` for a specific codebase or external question;
- `grill-me` for a decision that may affect domain language or ADRs;
- `prototype` for uncertain behavior or UI;
- `domain-modeling` for unclear/changing terminology or boundaries; or
- `codebase-design` for a focused technical-debt or deepening workstream.

For lightweight work, record the expected Plan design disposition as `locked into existing architecture` or `localized design`. Scope does not settle code shape; it identifies why a full Design is or is not needed.

## 6. Write durable state

For a non-trivial workstream:

1. Write the shared alignment document from `templates/alignment-document.md` relative to this skill:
   - **Adopt** a document the developer named: update it in place.
   - **Use the brief** when the ticket links to one. Record it as `alignment_document` and create no second document. Several tickets share it, so change what it says only with the developer's agreement. Put this workstream's tiered criteria in the Scope record, as the alignment document reference rule describes.
   - Otherwise **create** one in the map's alignment-document home: through the `cloudless` skill for a Collection, or as a file in a mapped folder. When the map says `decide per workstream`, ask where.
   - When the map has no alignment home (`none` or missing), keep the shared sections in the Scope record and say so to the developer.
2. Always write the Scope record from `templates/alignment.md` relative to this skill, at `<workstream-root>/<workstream-id>/scope/<timestamp>_<topic>.md`. When the developer accepts the alignment, fill its "Accepted shared document" line.
3. Fill the common checkpoint and rehydration information using `skills/myflow/templates/stage-context-checkpoint.md`.
4. Update `workstream.md` so Scope is `ready` or `blocked`, it identifies the Scope record as authoritative, and it records the selected next action. Record `alignment_document` and `ticket` in `workstream.md`; leave `alignment_document` out when there is no shared document.

When `ui_changes: yes`, record an existing mock-up link in `ui_mockup`, or offer to create one through the `cloudless` skill: an Exhibits Draft, then publish it where the Exhibits Port is enabled, or the developer shares it from the Exhibits UI. Plan won't hand off to Implement while `ui_changes: yes` and no mock-up is linked, so say this when the mock-up is still missing.

The shared alignment document must include: intent, desired outcome, non-goals, acceptance criteria in Must, Should, and Explicitly deferred tiers, optional appetite, `ui_changes`, and the ticket and mock-up links.

The Scope record must include: `alignment_document` and the accepted version, the project context pages read and the pages this work is expected to change, optional Flow Item type, risk level/triggers, classification, selected depth, decisions/provenance, open questions, selected specialists, and suggested next action. With no shared document, it also holds the shared document's content.

## Stage boundary

Record this stage with `myflow stage`. Pass `--repository-root <git-root>` on every subcommand — the same `<git-root>` resolved in step 1 — because the command otherwise records against its working directory, which may not be the target repository. It derives every idempotency key; never write lifecycle JSONL directly.

- After creating `workstream.md`: `enter --stage Scope --activity scope --workstream <workstream-id> --repository-root <git-root>`. The first entry creates the workstream. Enter a selected research or prototype interval with the same full command and `--activity research` or `--activity prototype` in place of `--activity scope`; it completes the open activity and reuses the open Scope attempt.
- When the developer accepts the alignment: `accept --stage Scope --activity scope --artifact scope/<record>.md --workstream <workstream-id> --repository-root <git-root>`. The artifact is the Scope record, named by its workstream-relative path.
- Before leaving Scope: `exit`.
- When changed evidence returns work to Scope, record the finding and affected criteria in the shared alignment document, or in the Scope record when there is none, and in the manifest. Use `correct --action note` when available, then `enter --stage Scope --activity scope --workstream <workstream-id> --repository-root <git-root>`. Use `--new-attempt` if Scope was the last completed stage. Update the outcome and re-run the affected downstream work. Do not wait for a journal episode or invent a Plan visit.

Read `../myflow/references/stage-boundary.md` for the correction options and what happens when a step fails. Preserve earlier attempts and accepted artifacts as history.

## 7. Present the handoff

Report:

- workstream ID and directory;
- branch/worktree or trunk/current-checkout choice;
- the Scope record and the shared alignment document, if written;
- risk triggers and selected depth;
- the selected specialist or exact Plan command; and
- whether a fresh session in the target worktree is recommended.

At a normal stage boundary, a fresh session runs `myflow map discover`, reads the resolved map when found, then reads `workstream.md`, the authoritative Scope record, and the shared alignment document it links. Store the resolved map path in the manifest and artifact frontmatter. Use `handoff` only for an interruption inside Scope.

## Guardrails

- Do not edit product source code during Scope.
- Do not require research, a standalone design, a branch, or a worktree merely by convention.
- Do not silently create a new workstream when a matching one exists.
- Do not allow a conversation-only trivial path to become a multi-session or multi-phase change; create a lightweight plan first.
- Do not make an architecture assessment from a map or shallow file scan. Select `research` or another appropriate specialist when real assessment is needed.
