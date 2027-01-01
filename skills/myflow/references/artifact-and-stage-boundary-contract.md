# MyFlow artifact and stage-boundary contract

**Status:** Canonical workflow contract — retained skills are being aligned to it.

This contract defines the small, durable interface between MyFlow stages: **Scope → Plan → Implement → Verify → Close**. It keeps a fresh session able to continue a workstream without conversation history while permitting proportionate process for small work.

Repository policy always wins. Before a skill assumes an artifact location, command, documentation rule, or delivery policy, it resolves the repository map and follows the mapped authoritative source.

## Repository-map resolver

Use the shipped resolver from the Git root before reading or writing repository policy:

```text
myflow map discover --cwd <git-root>
```

It emits only JSON metadata (`found`, `source`, `mapPath`, a normalized identity, and for `discover` the artifact store fields `workstreamRoot`, `storeMode`, and `storeFallback`); it never reads map contents, prints the original remote URL, or sends telemetry. An explicit map override (`--map <path>`) is the exception path and wins over all normal discovery. Without an override, lookup order is: an existing repository-local `.myflow/repository-map.md`; an existing personal global map for normalized `origin` (`<MYFLOW_HOME>/repositories/<host>/<owner>/<repo>/repository-map.md`, where `MYFLOW_HOME` defaults to `~/.myflow`); then, only when `origin` is absent, an existing personal global map keyed by the SHA-256 of the absolute common Git directory at `<MYFLOW_HOME>/repositories/local/<sha256-common-git-dir>/repository-map.md`. Personal observation state uses the resolver's preferred global `target` identity even when a repository-local map takes policy precedence.

A missing result is explicit, not an invitation to invent policy. `onboard` uses `target` to obtain the preferred writable global target. A malformed origin and a non-Git directory return machine-readable diagnostics; do not fall back silently from a malformed origin. Existing repository-local maps remain supported and authoritative; no legacy map or flat artifact is bulk-migrated. Personal maps, onboarding records, and private observations are global. Workstream artifacts live in the resolved workstream root described under [Artifact store](#artifact-store).

## The `myflow` command

Skills reach MyFlow's shared scripts only through the `myflow` command on the PATH, never through a relative script path. `myflow` runs `skills/myflow/scripts/cli.mjs` by its real path, so it works from any folder and through a linked skill folder. A skill passes the target repository with `--cwd <git-root>` or `--repository-root <git-root>`. When `myflow` is not found, or reports a problem with the install, a skill stops and asks the person to run `myflow doctor`. `onboard` is the exception: when `myflow` is not found or cannot start, it runs `setup` once itself, then `doctor`, and shows the person each fix. Where `myflow` is not on the PATH yet, the same check runs as `node <myflow skill folder>/scripts/cli.mjs doctor`, where `<myflow skill folder>` is the installed `myflow` skill folder.

`myflow setup` prepares a machine: it links each skill folder into the agent skill folders it knows, writes the `myflow` command and records the skill set folder in `<MYFLOW_HOME>/config/myflow.json`. It never replaces any other entry, except two kinds of link, which it repoints: a link into another MyFlow folder's `skills/<name>`, and a link that ends in `skills/<name>` but no longer resolves. Setup cannot tell whether it made such a link, so it reports each repoint, and `--dry-run` lists them first. With `--no-links`, for agents that load MyFlow from a plugin or package, it writes only the command and the configuration. Setup also offers Claude Code and Codex the setting that lets them write to the MyFlow home. It writes each one only after a yes, in a terminal or through `--grant-access`; otherwise it reports the change and writes nothing. `myflow doctor` is the single readiness check. It reports each check's `id`, `status`, `detail` and `fix`, and exits with status 1 when a check fails. Both commands need Node.js 24 or later, as every MyFlow script does.

### Release channel

The MyFlow repository is the source. A Cloudless skill set is a release of it, and tests stay in the repository. In a clean clone, `myflow release --to <skill set folder>` copies the tracked files under `skills/`, except tests, and writes `release.json` into the `myflow` skill folder: the schema `myflow-release/v1`, the `version`, the `commit`, `releasedAt`, and a SHA-256 digest of every released file. `myflow intake --from <skill set folder>` brings edits made in the skill set back into a clone for review, with a three-way merge against the release commit. It never commits. `myflow skillset status` lists those edits. A release refuses while the skill set holds edits that intake has not brought in.

MyFlow's version comes from `release.json` when it is present, and reports any file edited since that release. Otherwise it comes from the clone's `package.json` and Git commit, and otherwise it is unknown. `myflow version` and `myflow doctor` report the same version. A skill set publishes no artifact location: artifact storage stays each person's configuration.

## Principles

- A stage artifact is the authoritative record of that stage's outcome. A downstream stage consumes it; it does not replace its upstream decision record.
- The workflow records **outcomes before implementation details**. Scope defines acceptance criteria; Plan turns them into an executable verification map.
- `design` is an architectural decision gate, not necessarily a separate document. Every executable plan records a design disposition.
- A fresh session normally begins at a stage boundary. `handoff` is only for an interruption within a stage or implementation phase, and points to the authoritative artifact.
- The repository map governs artifact-root, tracking, and retention policy. The paths below are defaults when the map does not specify an alternative.

## Artifact locations

MyFlow separates repository-level knowledge from workstream evidence. A **workstream** is one bounded piece of work from Scope through Close. Establish its filesystem-safe **workstream ID** before writing its first durable artifact. A branch name may derive from that ID, but the ID exists equally for trunk-based development.

| Purpose | Default location | Durability |
|---|---|---|
| Repository map | Resolver-selected local `.myflow/repository-map.md` or personal global `~/.myflow/repositories/<identity>/repository-map.md` | Local policy wins; global policy is personal knowledge |
| Onboarding run / evaluation | Beside the selected global map: `onboarding/runs/`, `onboarding/evaluations/`; local maps follow mapped policy | Repository-level discovery history and feedback |
| Observation state and reports | Preferred personal global repository target: `<MYFLOW_HOME>/repositories/<identity>/observations/<workstream-id>/` | Private third-party evidence and curated flow reports; never written to the target worktree |
| Workstream manifest | `<workstream-root>/<workstream-id>/workstream.md` | Current work and next action, including journal failures |
| Lifecycle journal | `<workstream-root>/<workstream-id>/lifecycle/events.jsonl` | Append-only history of recorded facts, including older correction episodes |
| Stage feedback (historical) | `<workstream-root>/<workstream-id>/feedback/events.jsonl` | Private stage ratings and notes from older workstreams; kept with the workstream, never written again |
| Scope record | `<workstream-root>/<workstream-id>/scope/` | Workstream record; holds the alignment itself when there is no shared alignment document |
| Specialist research | `<workstream-root>/<workstream-id>/research/` | Supporting evidence, when used |
| Standalone design | `<workstream-root>/<workstream-id>/design/` | Architectural decisions and slices, when needed |
| Executable plan | `<workstream-root>/<workstream-id>/plan/` | Implementation authority |
| Story pages | `<MYFLOW_HOME>/repositories/<identity>/story/` | Repository narrative and page state, kept in the artifact store |
| Corpus story index | `<MYFLOW_HOME>/repositories/index.html` | Navigation to repository stories, kept in the artifact store |
| Validation report | `<workstream-root>/<workstream-id>/verify/` | Verification evidence |
| Closeout summary, when needed | `<workstream-root>/<workstream-id>/close/` | Delivery and continuity record |
| Exceptional handoff | `<workstream-root>/<workstream-id>/handoffs/` | Temporary bookmark |

`<workstream-root>` is the resolver's `workstreamRoot`. Paths inside a workstream's artifacts are relative to its workstream directory, so they stay valid in either store mode.

### Artifact store

Artifact location is each developer's choice, stored in `<MYFLOW_HOME>/config/myflow.json` under `artifacts.location` (`home` or `checkout`). MyFlow never names a particular artifact repository.

| Store mode | `workstreamRoot` | Notes |
|---|---|---|
| `home` | `<MYFLOW_HOME>/repositories/<identity>/workstreams` | A main checkout and its worktrees share one identity, so they share one root, and removing a worktree loses nothing. |
| `checkout` | `<git-root>/.myflow/workstreams` | Each workstream is `.myflow/workstreams/<workstream-id>/` in the current worktree. MyFlow writes `.myflow/workstreams/.gitignore` containing `*`, so artifacts never enter the product repository and a committed `.myflow/repository-map.md` stays visible. |

Without configuration, the location follows the running install: scripts invoked from inside the current Git repository select `checkout`, and scripts installed anywhere else select `home`. The invoked path is judged before symlinks are resolved. When the configured home is not writable, for example in a sandboxed agent, the resolver falls back to `checkout` and reports `storeFallback: true`; run `myflow artifacts import` later from an environment that can write the store.

MyFlow only writes files. No `myflow` command runs Git against the MyFlow home, commits, pushes, pulls or configures a remote. Sharing the MyFlow home across devices, and backing it up, is the developer's own tool's job, for example a folder-sync tool such as Cloudless Markdown Artifacts. A stored `artifacts.remote` is ignored, and `myflow doctor` warns about it; an existing `<MYFLOW_HOME>/.git` is left as it is.

The store's `.gitignore` allowlist names the paths meant to be shared across devices: per repository `repository-map.md`, `onboarding/`, `workstreams/`, `legacy-artifacts/`, and `story/**`, plus `repositories/index.html`. It keeps `config/` and raw `observations/` on the machine for a sync tool that honours it. Story pages quote artifact content, so keep wherever the store is synced private.

| Command | Behaviour |
|---|---|
| `myflow artifacts init [--location home\|checkout]` | Writes `artifacts.location`. For `home`, creates `<MYFLOW_HOME>` and writes the store `.gitignore` when it is absent. Never runs Git. |
| `myflow artifacts import [--workstream <id>]` | Copies each checkout workstream into the home store, then removes the checkout copy. A workstream that already exists in the store is refused, reported, and left in the checkout. |
| `myflow artifacts status` | Reports the store mode, any fallback, the MyFlow home and workstream root, and checkout workstreams that still need `import`. |

Run these as `myflow artifacts <command>`. Every command accepts `--cwd <directory>` and prints one JSON object. The removed `sync` and `pull` commands, and the removed `--remote` and `--no-remote` options, are usage errors (exit 2).

Use `<timestamp>_<topic-kebab>.md` for run-specific artifacts unless the repository map specifies another convention. Link related artifacts rather than copying their contents.

`workstream.md` is a compact index, not a second specification. It names the workstream ID, title, branch/worktree when used, current stage/status, authoritative current artifact, and related artifacts. A person or agent can inspect the directory to see the workstream's progress without mixing it with older work.

A manifest may also record optional `flow_item_type` as `feature`, `defect`, `debt`, `risk`, or `unknown`. Scope uses only an explicit classification and preserves `unknown` when none is available. Flow Item type classifies value-stream work for repository Distribution. It is separate from implementation risk, which records delivery uncertainty and controls workflow depth.

Onboarding remains outside a workstream because it may happen before an ID exists and its findings serve many later workstreams. If onboarding discovers a task, Scope establishes a new workstream for that task.

### Lifecycle journal

The journal stores append-only history under `myflow-lifecycle/v1`, `v2`, and `v3`. Stage artifacts and `workstream.md` state the current decision and work; the journal never grants permission to move stages or Close. The reducer reads older correction episodes without requiring their bookkeeping for new work.

`myflow stage` writes stage facts; `myflow journal` writes blocks and verification results. The writer validates event structure and safe artifact paths, derives stable IDs and digests, locks the append, and links the previous event. An identical retry returns the original receipt; a changed retry fails. A malformed journal or failed write is reported for repair, not grounds to halt authorized artifact work. Never edit the JSONL or claim a missing event exists.

The journal records five canonical stages: `Scope`, `Plan`, `Implement`, `Verify`, and `Close`. Supporting activity names are `scope`, `research`, `prototype`, `design`, `planning`, `phase`, `verification`, `review`, `closeout`, and `other`. A canonical stage attempt starts at `stage.entered`, has a stable stage-local ordinal, and ends with `advanced`, `superseded`, `abandoned`, or `workstream-closed`. Supporting activities, blocks, session changes, and same-stage revisions do not create another canonical stage attempt. Overlapping open attempts are illegal.

For new corrections, record the finding with `correct --action note`, which stores the source attempt, owner, evidence path, and digest without creating an unresolved observation. Enter the owning stage, updating the workstream artifact with the decision, affected evidence, and checks to rerun. Another open stage ends as superseded; use `enter --new-attempt` when revisiting the just-completed stage. No episode, assessment, or reconciliation event is needed. Existing observations, episodes, and their counters remain readable history. Keep unresolved entries visible without treating them as stage or Close permissions. Verify and Close skills, not the journal, require fresh passing verification and review after a correction.

An event's `source` is the free-form name of the skill that recorded it, so it is not validated against the current skill set. Journals written before the Verify skill was renamed record `source: "validate"`, and they stay valid and readable. Do not rewrite them.

The journal path defaults to `<workstream-root>/<workstream-id>/lifecycle/events.jsonl`; `--journal <path>` overrides it. Use `myflow journal validate --workstream-id <id> --repository-root <git-root>` to validate a journal and inspect its reduced state. Validation detects schema errors, malformed event relationships, broken links, and incomplete crash tails without mutating the journal. It does not decide whether a return to an owning stage was appropriate.

### Stage-boundary command

Stages do not assemble lifecycle calls. Every stage edge goes through one command,
`myflow stage`, which runs `skills/myflow/scripts/stage-boundary.mjs`. A stage skill can run it
from any folder, so every subcommand also takes `--repository-root <git-root>` naming the
repository being recorded; without it the command falls back to its working directory, which
may record under the wrong identity, or fail when that folder is not a Git repository.

The three stage facts travel with it, so every subcommand takes `--workstream <id> --stage <S>
--activity <a> --repository-root <git-root>`. The table lists only what each subcommand requires
on top of those four.

| Subcommand | Also required | Records |
|---|---|---|
| `enter` | `--new-attempt` for a consecutive same-stage revisit | `stage-entered` and `activity-entered`. The first entry creates the workstream at Scope. A change of stage supersedes the open attempt; a same-stage activity switch reuses it. |
| `accept` | `--artifact <workstream-relative path>` | `artifact-accepted`, with the artifact's digest. |
| `exit` | none | `activity-completed` and `stage-completed`. `--terminal-reason` selects `advanced` (the default), `superseded`, `abandoned`, or `workstream-closed`. |
| `correct --action note` | `--finding`, `--owner`, `--owning-stage`, `--owning-activity`, `--artifact` | Digested finding without a stage move or unresolved obligation. Follow with `enter` at the owner stage. |
| Legacy `return`, other `correct` actions, `slice`, and `approve-audit-gap` | historical action-specific fields | Remain available for old workstreams; new work does not need their state machines. |

The command derives every idempotency key from the workstream, the canonical stage, the stage
attempt, the owning activity, and the action. A skill never invents a key and never appends to
`lifecycle/events.jsonl` by hand. Rerunning a subcommand is a duplicate, not a second record.
Each run prints one JSON receipt naming every event and whether it was new.

`myflow journal` remains the low-level interface for the events the boundary command does
not own: `stage-blocked`, `stage-unblocked`, and `verification-completed`.

The boundary command asks no question. Journals that already hold `feedback.requested` and
`feedback.recorded` events still validate and replay; no command writes them any more. The command
records the host and the session identifier when the environment names them, and nothing at all
when it does not.

### Existing artifacts and retention

Existing flat `.myflow/artifacts/` directories are legacy layout. Do not bulk-move them: links, active sessions, or repository policy may still depend on their paths. New workstreams use the workstream layout. A repository may archive or purge completed workstreams only according to its mapped retention policy; the manifest makes that decision and any later migration auditable.

## Common artifact interface

A durable workstream artifact contains enough information for the next stage or a fresh session to act safely. Its exact headings may vary, but it must identify:

- **Workstream and stage** — a human-readable topic and current stage.
- **Status** — `in-progress`, `ready`, `blocked`, `complete`, or `superseded`, as applicable.
- **Completed work** — what the stage has established or changed.
- **Decisions** — including their source or evidence when material.
- **Open questions and blockers** — including the owner or next action when known.
- **Evidence and verification state** — observed evidence, checks run, manual checks pending, and explicit exclusions.
- **Relevant sources** — the repository map, upstream artifacts, key files, and external references actually relied on.
- **Next action** — the next stage or corrective loop, with an exact next-session command when one exists.
- **Rehydration information** — what a fresh session must read first and the current working set.

Where frontmatter is used, `kind`, `workstream`, `stage`, `status`, creation/update time, repository-map path, and upstream/related artifacts are the preferred common fields. Existing artifact-specific metadata may add to, rather than duplicate, these fields. The `workstream` value is the workstream ID, not necessarily the branch name.

`skills/myflow/templates/stage-context-checkpoint.md` provides the reusable checkpoint and rehydration sections. It is a template, not a requirement to copy irrelevant empty sections into a short artifact.

## Stage contracts

| Stage | Authoritative output | Required handoff content | Normal next action |
|---|---|---|---|
| Onboarding | Repository map; run report; pending evaluation | Confirmed sources, material unknowns, readiness, safe next action | Scope or a recommended specialist |
| Scope | Scope record, and the shared alignment document when one is used | Intent, audience/outcome, non-goals, observable acceptance criteria in Must, Should, and Explicitly deferred tiers, optional appetite, risk/classification, constraints, and selected depth | Design disposition and Plan, optionally through selected specialists |
| Plan | Executable plan; standalone design only when justified | Design disposition, implementation phases, verification map, commit strategy, manual checks, and rehydration | Fresh session → Implement |
| Implement | Updated plan checkpoint or implementation summary; phase commits | Completed phases and commit hashes, checks/evidence, deviations, remaining manual verification, current working tree state; the same parent session immediately loads Verify (invoking `verify` by hand is recovery/rehydration only) | Verify |
| Verify | Validation report, linked review artifact, and manual-verification brief where needed | Verdict, criterion coverage, automated evidence, exact implementation scope, accepted-plan provenance, defects/deviations, and human checks still required | Close, a corrective loop, or a decision request |
| Close | Repository-specific delivery/status/documentation updates and a closeout summary when needed | Linked passing review evidence, what shipped, closeout decisions, final commit/integration state, resolved tabled items, and follow-up destinations | End workstream or begin a new Scope |

### Scope acceptance criteria versus Plan verification

Scope acceptance criteria state the outcome that matters to users, operators, or maintainers. They must be observable, but normally do not name implementation files, test names, or commands.

Plan owns the verification map. It connects every applicable acceptance criterion to an observable behavior or seam, test level, test location or command, status, and any deliberate exclusion. This preserves intent while making implementation and verification executable.

Scope sorts the acceptance criteria into tiers. Among acceptance criteria, only a Must criterion is a `must-criterion` trace. A missed Should criterion does not block on its own; it is a follow-up unless another trace holds. Plan maps and checks Should criteria. Each Explicitly deferred item names its destination: a ticket, or `none yet`. Plan lists it as an exclusion and does not map it as work. Criteria are cited by ID, such as `M1` or `S2`. When an alignment does not tier its criteria, every criterion counts as Must.

Plan carries each criterion's tier and does not change it. A tier change is a changed acceptance criterion and returns to Scope. The Scope tier Explicitly deferred differs from Verify's `deferred` status, which marks a finding that a recorded decision defers.

### Alignment document reference

The shared alignment document holds what collaborators shape: intent, outcome, non-goals, tiered acceptance criteria, appetite, and the ticket and UI mock-up links. `alignment_document` in `workstream.md` names it, and every stage reads the alignment through this rule:

- A `cloudless://` document link, such as `cloudless://team.cloudless.documents.team/documents/<id>`, is read and written through the `cloudless` skill in the Workspace the repository map names.
- Any other value is a file path, absolute or relative to the repository root, read and written as a file. If the file has moved because its document was renamed, look in the same folder for the file whose frontmatter has `workstream: <id>`, use it, and record the new path in `alignment_document`.
- When the document is a **brief** that several tickets share, the brief holds the agreed outcome and criteria for all of them. The Scope record then holds this workstream's own criteria, tiered and numbered, and names the brief's criterion that each comes from. Stages read the tiers and IDs from the Scope record, and the intent, outcome and non-goals from the brief. A change to what the brief agrees returns to Scope and needs the people who own the brief.
- When `alignment_document` is absent, empty or `none`, the stage uses the alignment in the workstream's `scope/` record. Existing workstreams, and repositories with no alignment home, work this way.
- When the reference cannot be read, the stage stops and names the failing reference.

The Scope record (`scope/<timestamp>_<topic>.md`, `kind: myflow-alignment`) is the artifact `myflow stage accept` records. It states which version of the shared document was accepted: the Cloudless document version for a link, or the file's SHA-256 for a path, with the time. Collaborators may change the shared document after acceptance, so a later digest mismatch is not an error.

The shared document, or the Scope record when there is none or it is a brief, also carries `ticket`, `ui_changes` and `ui_mockup`. When `ui_changes` is `yes`, a UI mock-up link is required before Implement: Plan does not mark the plan `ready`, and Implement does not start its first phase, while `ui_mockup` is empty or `none`. `workstream.md` records the `ticket` the work implements; Close offers to close it and acts only on the person's yes. Tracked follow-ups always have a ticket in the tracker the repository map names. When the map names no tracker, onboarding and Scope warn prominently.

### Design disposition

Every executable plan includes one of these dispositions:

- **Locked into existing architecture** — name the existing module/pattern to follow and explicitly state that interfaces, dependencies, data model, operational behavior, and patterns are unchanged.
- **Localized design** — record the relevant architectural choices directly in the plan, with evidence and consequences.
- **Structural design required** — link a standalone design artifact and any specialist artifacts. The plan consumes its settled decisions and slices.

An architecture specialist is selected when risk or uncertainty warrants it; a routine check that work follows an existing pattern is not a full architecture audit.

## Right-sized paths

| Path | When allowed | Durable record |
|---|---|---|
| Trivial, in-session | One small, reversible change; known validation; no new or changed interface, dependency, persistence/schema, security, integration, or operational behavior; and no expected interruption | Conversation agreement may serve as scope, design disposition, and plan. It is not resumable. If the work expands or pauses, create a lightweight plan before continuing. |
| Lightweight | Low-risk but worthwhile work, a workstream likely to outlive the current turn, or any change needing a clear implementation/verification authority | Alignment artifact when appropriate and a concise executable plan using the lightweight-plan template. A separate design artifact is optional. |
| Full | Meaningful uncertainty, multiple viable approaches, architectural/seam impact, new patterns or dependencies, multi-phase work, or significant external/operational risk | Alignment artifact → specialist evidence/design artifact as needed → full executable plan. |

The user and Scope decide the depth in situ. A stage may increase depth when evidence exposes risk; it must not silently lower it by discarding already-needed decisions or verification.

## Boundary and recovery rules

1. **Establish the workstream before durable Scope output.** Scope proposes the workstream ID from the topic and asks only when it cannot safely infer one. It records the chosen ID in `workstream.md`. When repository policy permits, Scope offers an isolated branch/worktree before finalizing the alignment artifact; otherwise it records the trunk/current-checkout path.
2. **Record what happened.** Record stage edges through `myflow stage`, keep receipts, and update `workstream.md`. If a command fails, record the error and actual work in the artifact and continue authorized work. Retry later; do not invent a key, edit JSONL, or claim an event that did not land.
3. **Complete the producing stage first.** Mark its artifact `ready` only when its required decision/evidence is present. Mark it `blocked` when a material unresolved question prevents safe continuation.
4. **Rehydrate at the boundary.** A fresh session runs `myflow map discover`, reads its selected map when `found`, then reads `workstream.md`, the authoritative upstream artifact, linked specialist evidence needed for the next stage, and the current Git state.
5. **Use an implementation checkpoint between phases.** Each green plan phase is committed. The checkpoint records its commit hash, automated evidence, outstanding manual verification, and next phase.
6. **Use handoffs only mid-stage.** A handoff names the current stage and artifact, summarizes the live working set, and never becomes a competing specification.
7. **Return to the owner when needed.** An implementation defect returns to Implement; an incorrect plan returns to Plan; changed architecture returns to Plan/design; a changed outcome returns to Scope. Record the reason, owner, affected evidence, and checks to rerun in the artifacts. Use `correct --action note` when available, then enter the owner stage. Return as often as evidence requires. When failed Verify returns an implementation defect after all original phases are complete, create one bounded corrective phase from the linked findings. A fresh-context implementation subagent owns the corrective phase. The parent delegates it fresh; after the corrective phase is green, commit it, update the plan and workstream checkpoints, and immediately rerun complete Verify. A corrective phase runs only when the failed report records `loop_back` 1 or 2, or after a fix decision that answers the latest decision request. No episode state or journal receipt authorizes the return.
8. **Enter Verify without a user gate.** After the final green phase, the same parent session reads the installed `verify` skill and executes it immediately. Invoking `verify` by hand is recovery/rehydration guidance only.
9. **Do not close on unverified work.** After the last correction, Verify reruns automated validation and fresh Correctness and Risk, Standards and Maintainability, and Spec Fidelity review lanes, then writes a report with plan and scope provenance. A confirmed P0/P1 finding blocks only when it traces to a Must criterion, an ADR or architectural rule, or a golden-path correctness, data-integrity, or security failure. Untraced P0/P1 findings and unfixed P2 findings are follow-ups: the decision owner chooses each one's disposition (dismiss, group, or individual), and Verify files the kept ones as tickets in the tracker the repository map names; P2 does not block. With no tracker, Verify keeps follow-ups only in its report, and only with the decision owner's explicit approval. After a failed review, re-review covers only the fix, unless the plan changed or a fix decision restarted the count. On the second loop-back, a finding blocks only with executed evidence and a root-cause tag. The third loop-back is a decision request: the workstream pauses, blocked, until the decision owner decides fix (the count resets), defer, or cut. Running out of loop-backs is never a pass. The `verify` skill holds the details. Close inspects the fresh report and linked passing review evidence, including every planned slice and applicable cumulative checks. Report unresolved audit entries and substantive follow-ups without calling them resolved. Journal completeness cannot replace or veto passing verification and review. Repository policy may add gates.

## Lightweight plan template

For the lightweight durable path, use `skills/myflow/templates/lightweight-plan.md`. It intentionally combines only the necessary design decision and execution authority; it is not a reduced full-design artifact.

## Skill-alignment implications

This contract is the target for retained skills. The next alignment work should make each canonical stage orchestrator:

1. run `myflow map discover` and read its selected map before assuming local policy;
2. consume the stated upstream artifact and emit its stated output;
3. follow the common checkpoint/rehydration and correction-loop rules; and
4. remove references to retired skills, deleted scripts, and nonexistent mandatory gates.
