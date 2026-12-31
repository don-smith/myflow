# MyFlow workflow status and alignment

**Status:** Active coordination record for the MyFlow workflow refactor.

This is the single working record for decisions, remaining work, and skill alignment. It replaces the former stage map and inventory assessment. The normative artifact interface is in [artifact and stage-boundary contract](../skills/myflow/references/artifact-and-stage-boundary-contract.md); this document does not duplicate it.

## Document roles

- **This document** — current decisions, alignment inventory, and ordered work.
- **Artifact and stage-boundary contract** — normative stage/artifact interface and right-sized workflow paths.
- **`README.md`** — public overview; update after the active skills are aligned.
- **Repository map** — per-repository policy and sources, created by `onboard`.

## Confirmed workflow

MyFlow has five work stages, each with one canonical orchestrator: **Scope → Plan → Implement → Verify → Close**.

```text
Onboard repository (when needed)
  → Scope → Plan → Implement → Verify → Close
```

| Stage | Canonical orchestrator | Role |
|---|---|---|
| Onboarding | `onboard` | Discover repository-specific instructions, policies, locations, local capabilities, and unknowns. |
| Scope | `scope` | Collaboratively establish intended outcome, acceptance criteria in Must, Should, and Explicitly deferred tiers, risk, and appropriate workflow depth. |
| Plan | `plan` | Produce implementation authority, using a standalone `design` artifact only when justified. |
| Implement | `implement` | Autonomously execute accepted plan phases, commit each green phase, then continue to Verify in the same parent session. |
| Verify | `verify` | Load and execute `code-review` with the exact implementation scope and accepted plan, then prepare human manual verification. |
| Close | `close` | Require linked passing review evidence, then complete applicable documentation, learning, delivery, and final-closeout work collaboratively. |

After the final green phase, Implement reads the installed `verify` skill and executes it immediately in the same parent session. Invoking `verify` by hand is recovery/rehydration guidance only, not a user-operated gate. Verify runs fresh Correctness and Risk, Standards and Maintainability, and Spec Fidelity lanes. A confirmed P0/P1 finding blocks only when it traces to a Must criterion, an ADR or architectural rule, or a golden-path correctness, data-integrity, or security failure. Untraced P0/P1 findings and unfixed P2 findings are follow-ups: the decision owner chooses each one's disposition (dismiss, group, or individual), and the kept ones become tickets in the tracker the repository map names; P2 does not block. After a failed review, re-review covers only the fix, unless the plan changed or a fix decision restarted the count. On the second loop-back, a finding blocks only with executed evidence and a root-cause tag. The third loop-back is a decision request: the workstream pauses, blocked, until the decision owner decides fix (the count resets), defer, or cut. Running out of loop-backs is never a pass. The `verify` skill holds the details. Close inspects linked passing review evidence and its plan/scope provenance instead of trusting only a validation report's top-level verdict. Corrections record the finding and enter the owning stage without an episode gate. Journal failures remain visible in artifacts but never stop legitimate work. A named next Plan slice after passing Verify retains separate Plan, Implement, and Verify evidence, plus applicable cumulative checks before Close. Unresolved observations stay visible without vetoing verified work. Close requires fresh passing verification and linked review evidence.

`myflow` is the workflow map and navigation layer, not a competing stage.

### Artifact and worktree decisions

- `onboard` runs `myflow doctor` first, then uses `myflow map` (`skills/myflow/scripts/resolve-repository-map.mjs`): an existing repository-local `.myflow/repository-map.md` wins; otherwise it creates or refreshes a personal global map keyed by normalized `origin` or a common-Git-directory hash. Maps and onboarding records are repository-level. Workstream artifacts live in the configured artifact store, and the resolver reports its `workstreamRoot`, `storeMode`, and `storeFallback`.
- A **workstream** is one bounded piece of work from Scope through Close. Its filesystem-safe **workstream ID** is established before the first durable workstream artifact is written. A branch name may derive from it, but is optional.
- Workstream artifacts live together under the resolver's `workstreamRoot`, one directory per workstream ID. The developer chooses whether that root is the MyFlow home or the checkout; the contract records both modes. This keeps each workstream's progress visible and prevents old artifacts from being mistaken for the current task.
- Scope offers an isolated branch/worktree after it can name the workstream and before the durable alignment artifact is finalized. In trunk-based repositories, it records the same workstream ID and continues in the current checkout.
- A fresh session normally resumes from the workstream manifest and current stage artifact in that directory. Mid-stage interruptions use a handoff in the same workstream directory.

- The `story` skill narrates repository artifacts through validated page sources, three shipped lenses, and dated chapters. The artifact-store allowlist admits only `repositories/<identity>/story/**` and `repositories/index.html` for stories; the pages quote artifacts, so wherever the developer syncs the store must stay private. Per-repository lenses live inside the story folder.

### Entry point and release channel decisions

- Skills reach the shared scripts only through the `myflow` command on the PATH (`skills/myflow/scripts/cli.mjs`). Lint rule 6 rejects `node ../` in skill Markdown. Every script works through a linked skill folder and from any working folder.
- `myflow setup` links each skill folder into the agent skill folders, writes the `myflow` command, records the skill set folder, and offers the agent access settings, which it writes only after a yes. `myflow doctor` is the single readiness check. `skills/myflow/scripts/lib/agent-folders.mjs` is the only code that names an agent folder.
- The repository is the source, and the Cloudless skill set is a release channel. `myflow release` writes `skills/myflow/release.json` (version, commit, file digests). `myflow intake` brings skill set edits back into a clone, and a release refuses while edits are pending. Tests stay in the repository.
- `onboard` can add a short pointer section to a repository's `AGENTS.md`. It names the Cloudless Workspace and the MyFlow skill set, and names no agent and no artifact repository.
- MyFlow needs Node.js 24 or later.

### Planning-depth decisions

- Every executable plan has a **design disposition**: locked into existing architecture, localized design, or structural design required.
- A truly trivial, uninterrupted change may remain in conversation. If it expands or pauses, write a lightweight plan before continuing.
- Low-risk but worthwhile work uses a concise persisted plan. A standalone design artifact is optional.
- Structural, uncertain, multi-phase, or high-risk work uses specialist evidence and a standalone design artifact where appropriate.

## Retained roles and decisions

### Cross-cutting primitives

- `handoff` is the canonical exceptional-handoff skill, in write and resume modes.
- `myflow stage` (`stage-boundary.mjs`) records stage facts with `enter`, `accept`, `exit`, and optional `correct --action note`; no skill assembles journal events or keys. It records history, not permitted stage moves.
- `technical-writing` is the cross-cutting documentation skill, used by Close.
- `diagnosing-bugs` is the canonical evidence-first debugging skill; `systematic-debugging` is retired.
- `tdd` is the canonical TDD skill. It primarily shapes Plan/design test seams and the verification map; implementation re-invokes it only for uncovered behavior or a revealed design gap.
- `domain-modeling` is a cross-cutting specialist when domain language or boundaries are unclear or changing.
- `codebase-design` provides shared deep-module vocabulary; it is not a stage.
- Verify bounds loop-backs (MF-2, decided 2026-12-28). A confirmed P0/P1 blocks only with a trace; the rest become tracker follow-ups. The third loop-back pauses the workstream on a decision request to the decision owner the repository map names, and only a recorded decision unblocks it. The `verify` skill is the authority.
- Scope tiers acceptance criteria (MF-3, decided 2026-12-27). Must criteria block; Should criteria are checked, and a missed one is a follow-up unless another trace holds; Explicitly deferred items name a ticket or `none yet`. Plan carries the tiers, and a tier change returns to Scope. Untiered alignments count every criterion as Must. The `scope` skill is the authority.
- Cloudless inputs, tracked follow-ups, and no artifact sync (MF-8, decided 2026-12-28):
  - Onboarding asks for the project's Cloudless Workspace, tracker, alignment-document home and UI-mock-up home, and records each answer, or `none`, in the repository map.
  - Scope adopts or creates a shared alignment document for collaborators: a `cloudless://` document link or a mapped file path, recorded as `alignment_document` in `workstream.md`. The Scope record stays in the artifact store, links the document and records the accepted version. Without a reference, stages read the alignment in `scope/`, so existing workstreams still run. The contract's alignment document reference rule is the authority.
  - Scope records the workstream `ticket` and whether the work changes UI. A UI change needs a mock-up link before Implement; Plan and Implement enforce the gate. Close offers to close the ticket.
  - Verify proposes a disposition for each follow-up, and the decision owner confirms dismiss, group, or individual. Tracked follow-ups are tickets, and Close accepts only ticket destinations for them. This replaces automatic filing; the MF-2 loop-back policy is unchanged.
  - No mapped tracker is an exception: onboarding and Scope warn prominently, and Verify keeps report-only follow-ups only with the decision owner's explicit approval.
  - The `myflow` command no longer runs Git against the MyFlow home, and no longer pushes, pulls or configures a remote. `artifacts` is `init|import|status`; `sync`, `pull`, `--remote` and `--no-remote` are usage errors. Stage receipts carry no sync result. The developer syncs the MyFlow home with their own tool; the store's `.gitignore` allowlist stays. This is a breaking change.
- Stage boundaries no longer ask or record feedback (MF-1). Older workstreams keep their `feedback/` folder and `feedback.*` journal events as history; the lifecycle journal is the process record.

### Layered specialist families

- `grill-me` is the model-invocable decision-tree technique and the stage-agnostic entry point. For a repository-scoped decision it supplements, never replaces, the alignment artifact.
- `discover` is the deeper requirements branch Scope selects when the concept is still fuzzy. It questions in `grill-me` rounds and returns to Scope.
- `research`, `prototype`, `domain-modeling`, and `tdd` are the remaining specialists. Scope selects only the ones the work needs.

## Alignment inventory

| Area | Target contract | Status / next action |
|---|---|---|
| Onboarding | Resolver-selected repository map, run report, evaluation record; no assumed local-only filename | **Phase 1 aligned.** Validate global and local compatibility in real repositories. |
| Scope | Code-light, right-sized alignment; establish workstream ID; select specialists rather than force research; offer worktree/trunk path | **Aligned initial version.** Pilot and refine its worktree and depth decisions. |
| Research / discover | Optional Scope specialists with discoverable evidence and explicit return to Scope/Plan | **Research aligned initial version.** `discover` still needs its interface review. |
| Design / Plan | Design disposition always; lightweight plan path; full design only when structural; plan is executable authority | **Aligned initial version.** Pilot the lightweight and structural paths; refine templates from evidence. |
| Implement | Consume accepted plan; resolver-aware checkpoint and commit each green phase; expose manual verification; automatic same-parent Verify transition; bounded corrective phase from linked findings after failed Verify | **Aligned with automatic Verify transition and corrective-phase contract.** |
| Verify | Validation, immediate sibling-skill code review with three fresh-context lanes (Correctness and Risk, Standards and Maintainability, Spec Fidelity), independent P0/P1 verification, exact implementation scope (range or commit-list), durable review provenance, conditional manual-verification brief; corrective loops to owner; traced gate and bounded loop-backs | **Aligned with executable three-lane review composition, commit-list scope, and the MF-2 loop-back policy.** |
| Close | Require valid linked review evidence with matching plan and exact scope provenance; right-sized closeout, final closeout commit, delivery status, follow-up disposition | **Aligned with review-evidence gate and scope-provenance check.** |
| Architecture specialists and recovery/learning | Resolver-aware sources, reusable artifacts, design handoff, proportionate recovery | **Aligned initial sweep.** |
| Artifact store and stage boundary | User-configured artifact location; MyFlow writes files only, and the developer's own tool syncs the store (MF-8); one boundary command per stage edge; host and session recorded only where the environment names them | **Aligned.** Confirmed host rows are added as each agent is smoke-tested. |
| Packaging | One skill tree, one documented install step per agent, no per-agent skill copies; a Cloudless skill set released from the repository, with `setup` and `doctor` | **Aligned.** Revision 4 (release `d1fba73`) is published. Setup and doctor ran on Linux and macOS, and Claude Code, Codex and Pi list all 21 skills on both. A full workstream through the skill set and the team-edit round trip are still to be tried. |
| Documentation | README/public overview agrees with active workflow | **Aligned with desk scenarios.** |

## Ordered work

1. **Repository-map resolver and canonical discovery migration** — a tested resolver selects local/origin/common-Git-dir/override maps; canonical early-stage skills and templates record resolved paths. **Complete.**
2. **Workstream artifact layout and Scope → Plan slice** — establish the workstream ID/layout and retain the aligned optional-specialist/design-disposition/Plan interface. **Initial implementation complete.** This was documentation and skill-instruction work, not a pilot in another repository.
3. **Implement → Verify, Close, and retained-skill slices** — resolver-aware checkpoints, automatic Verify transition, three-lane code review with independent P0/P1 verification, exact-scope commit-list support, review-evidence Close gate, corrective-phase contract, proportionate closeout, and initial retained-skill sweep. **Complete** (delivered by proactive-code-review workstream; 9 commits; 93 contract tests).
4. **Public documentation and scenario testing** — README/contract/status coherence plus trivial, medium, and structural desk scenarios. **Complete.**
5. **Real end-to-end pilot** — the first bounded product workstream completed and produced the initial observation and report contract. **Complete.**
6. **Portable core** — slim the package to agent-neutral skills, move workstream artifacts into a user-configured store with an optional private remote, record every stage edge through one boundary command, and ship one documented install step per agent. **Complete, pending per-agent install smoke tests.**
7. **Cloudless skill set release channel** — the `myflow` command, `setup`, `doctor`, `release`, `intake` and `skillset status`, the onboarding pointer, and the documentation for them. **Complete** (cloudless-skill-set workstream; 11 phase commits; 338 tests). Follow-ups: intake's link check inside the clone, `doctor` remembering `--agent` choices, two unclear intake messages and small tidy-ups.
8. **Next action: install smoke tests and comparative pilots** — install the package in each agent the developer runs, confirm the user-only skills and the session variables, then use workstream observations to test whether the recorded improvement hypotheses recur.

## Operating rule

Do not treat this as a one-time specification exercise. Each aligned slice should be tried in real work, evaluated, and revised when evidence shows friction or ambiguity. The contract gives the workflow a stable interface; the skills remain deliberately iterative.
