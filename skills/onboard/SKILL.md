---
name: onboard
description: Use when introducing MyFlow to a repository, refreshing repository workflow knowledge, or when a MyFlow skill lacks a required repository path or convention.
argument-hint: "[initial | refresh | missing requirement]"
---

# Onboard

Check the install first. Then create or refresh compact repository knowledge through the shipped resolver, never an assumed local path:

```text
myflow doctor --cwd <git-root>
myflow map discover --cwd <git-root>
myflow map target --cwd <git-root>
```

`discover` selects an explicit override, an existing repository-local map, or an existing personal global map. `target` names the preferred writable **personal global** map for an origin-backed repository or a no-origin common-Git-directory identity. The resolver emits metadata only; read map contents only after it selects a path.

## Outcomes

An onboarding run writes or updates the resolved repository map and, for a personal global map, evidence-led records beside it:

```text
<map-parent>/onboarding/runs/<timestamp>_<initial|refresh>.md
<map-parent>/onboarding/evaluations/<timestamp>_<initial|refresh>.md
```

A repository-local map remains authoritative and compatible. Follow its tracking/retention policy for its run and evaluation records. Workstream artifacts go wherever the developer's artifact storage settings put them (step 6); never move them without `myflow artifacts import`.

## Flow

1. Check the install → 2. Resolve/preserve the map → 3. Inspect before asking → 4. Ask for the Cloudless inputs and the tracker → 5. Confirm material unknowns → 6. Settle artifact storage → 7. Write map/report → 8. Prepare evaluation → 9. Offer the repository pointer → 10. State readiness

### 1. Check the install

Run `myflow doctor --cwd <git-root>` before any other MyFlow command. It prints one JSON report. Each check has an `id`, a `status` (`ok`, `warn`, `fail` or `unknown`), a `detail` and a `fix`.

- If the shell cannot find `myflow`, or `myflow` cannot start because the folder it ran from is gone (as after a plugin update), run `node <myflow skill folder>/scripts/cli.mjs setup` once. `<myflow skill folder>` is the installed `myflow` skill folder, beside this skill. When that folder belongs to a plugin or package install rather than a skill set, add `--no-links`: the plugin or package already gives the agent its skills, so setup writes only the `myflow` command and the configuration. Setup lists agent access settings as `offer-access` and does not write them. Show the person each one, and add `--grant-access` only after they say yes to all of them. Then run `myflow doctor` again.
- If `myflow` is still not found, run `node <myflow skill folder>/scripts/cli.mjs doctor` instead. Give the person the fix from its `command.path` check: setup has written the command, and only the PATH is missing.
- For each `fail` check, show the person its `detail` and `fix`, and ask them to apply the fix. Do not apply a fix that changes their agent settings or shell profile yourself.
- Report each `warn` check and continue. A `warn` from `repository.map` is expected when this repository has no map yet.

Do not run `setup` when `myflow` already runs. Setup links skill folders into agent folders. A person who installs MyFlow another way decides whether they want that. After a plugin update, `myflow` runs the old version until setup runs again from the new folder. While the old folder is still there, `command.wrapper` warns, and its fix reruns setup from the new folder, with `--no-links` when setup ran that way before.

### 2. Resolve and preserve existing knowledge

Start at the Git root and run `discover`. Record its selected path in all frontmatter. If `found`, read that map and every named applicable instruction file. Preserve confirmed entries; correct only evidence-disproved entries.

A project copy of the skills (skill folders copied into the repository) runs the same global `myflow` command, so its artifacts go to the home store like any other install. If the person wants them in the checkout, run `myflow artifacts init --location checkout --cwd <git-root>` in step 6.

If no map exists, run `target`. Use its `mapPath` as the preferred writable location; create its parent only after discovery and developer decisions are complete. Do not create a tracked local map merely because `.myflow/` is available. The exception is a repository-only install: when `discover` reports `storeMode: "checkout"` with `storeFallback: false` and MyFlow's scripts live inside this repository, offer to write the map at `.myflow/repository-map.md` so it travels with the repository. The explicit `--map <path>` option is only for approved exceptional locations. A non-Git or malformed-origin diagnostic is actionable: ask for a valid repository or an explicit override; do not invent a fallback.

### 3. Inspect before asking

Inspect applicable instruction files, manifests/task runners, CI, documentation, status/changelog/runbook locations, the ticket tracker, ADR/glossary candidates, local skills/templates, and Git delivery conventions. Record each source and what it establishes. Note any Cloudless Workspace, tracker, and document or mock-up locations you find; step 4 offers them as suggested answers. When the project has a page that leads to its requirements, glossary and decisions, record it as `Project context` in the map's `Cloudless` section; otherwise record `none`. Scope starts from that page, and Close keeps the pages it leads to current. This is discovery, not an architecture review; recommend a dedicated assessment only when evidence warrants it.

### 4. Ask for the Cloudless inputs and the tracker

Ask the person these questions one at a time, even when inspection found an answer. Show what inspection found as the suggested answer. `none` is a valid answer. Record each answer in the map: the first, third and fourth in its `Cloudless` section, the tracker in its `Tracker` row.

1. **Cloudless Workspace.** Which Cloudless Workspace does this project use (name and ID)? The other answers point into it.
2. **Tracker.** Where do tickets go (tracker, and project or epic), who may create and assign tickets, and who is the decision owner? Verify files tracked follow-ups as tickets there and sends decision requests to the decision owner.
3. **Alignment documents.** Where do shared alignment documents go: a Collection and folder in the Workspace, a mapped folder path, `decide per workstream`, or `none`? Scope adopts or creates the workstream's shared alignment document there.
4. **UI mock-ups.** Where do UI mock-ups go: Exhibits in the Workspace, `decide per workstream`, or `none`? Plan requires a UI mock-up before Implement when the work changes UI.

When the tracker answer is `none`, or there is no answer, give a prominent warning in the conversation and in the onboarding report: follow-ups will not be tracked, and Verify will ask for approval before keeping them only in its report.

### 5. Ask only material unresolved questions

Ask only where an answer changes operation: required checks/manual verification; documentation and delivery policy; glossary/ADR sources; artifact retention; local capabilities; approvals and sensitive-data constraints. **Unknown** is valid. Do not invent commands, policies, or paths.

### 6. Settle artifact storage

Run `myflow artifacts status --cwd <git-root>`. When it reports `configured: false`, ask the developer: should workstream artifacts be kept outside this repository, in their MyFlow home? (`home`, recommended when MyFlow is installed globally) Or next to the code in the checkout, ignored by Git? (`checkout`)

Then run `myflow artifacts init --location <home|checkout>` and report its result. Syncing the MyFlow home across devices is the person's own choice of tool, outside MyFlow. These settings are personal configuration in `<MYFLOW_HOME>/config/myflow.json`; never write them into the repository map or name a particular artifact repository in repository files. If `status` lists `needsImport`, offer `artifacts import`. If the developer declines to decide, leave the configuration absent; MyFlow then follows the install location.

### 7. Write the map and report

Read `templates/repository-map.md` and `templates/onboarding-report.md`. Fill them from evidence. The map points to authoritative sources rather than copying policy; those sources win on conflict. Use a punctuation-safe ISO timestamp and record the **resolved repository-map path** in the map, report, and evaluation frontmatter.

Include **MyFlow capability gaps** in the report for needs no current skill handles. Do not expand this run to solve them.

### 8. Prepare evaluation and telemetry handoff

Read `templates/onboarding-evaluation.md`; write its pending record beside the report and link all three records. Telemetry is optional. Never send source, credentials, tokens, personal data, sensitive repository identifiers, or the original remote URL without explicit approval.

### 9. Offer the repository pointer

Offer to add a short MyFlow section to the repository's agent instructions file, so any agent that opens the repository knows where MyFlow comes from. Use `AGENTS.md`. If the repository keeps its agent instructions in `CLAUDE.md` and has no `AGENTS.md`, use `CLAUDE.md`. Do not create a second instructions file.

Read `templates/repository-pointer.md`. Ask the person for the name of the Cloudless Workspace that provides the MyFlow skill set, and put it in place of `<Cloudless Workspace>`. Do not guess the name. If they decline, or the repository does not get MyFlow from a Cloudless Workspace, skip this step.

The section names the Cloudless Workspace and the MyFlow skill set, and says to run `myflow doctor`. It names no agent and no artifact repository: agent choice and artifact storage are each person's own configuration. If the file already has a MyFlow section, update it in place. Show the person the change; never commit it for them.

### 10. Present readiness

Report the `doctor` checks that are not `ok`; the resolved map, report, and evaluation paths; whether the repository pointer was added; the artifact store mode and workstream root; the Cloudless Workspace, alignment and mock-up answers; the tracker answer, repeating the no-tracker warning when it applies; confirmed sources/material unknowns; `ready`, `provisional`, or `blocked` status; next safe action; and any specialist recommendation. A missing map alone does not block ordinary low-risk Scope work once onboarding has written its target.

## Consumer contract

A skill needing repository-specific information must run `myflow map discover`, read its selected map when `found`, follow mapped sources, and record a missing/stale gap for `onboard`. Do not hard-code `.myflow/repository-map.md` as the only supported source.

## Guardrails

- Do not replace repository policy with MyFlow defaults or bulk-migrate legacy local maps/flat artifacts.
- Do not read map contents in the resolver or emit remote credentials/URLs.
- Do not require a rigid schema, a glossary, ADR directory, changelog, architecture assessment, or telemetry setup.
- Do not report success solely because files exist: a fresh session must be able to resolve and use the map.
