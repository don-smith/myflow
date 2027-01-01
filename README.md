# MyFlow

MyFlow is an artifact-led development workflow packaged as a set of agent skills. It carries work through five stages, **Scope → Plan → Implement → Verify → Close**, and writes a durable artifact at each one, so a fresh session can pick the work up without conversation history.

One skill tree serves every agent. There is no per-agent copy to keep in step.

For the whole workflow on one page — the chain of artifacts, the stage gates, and every skill — see [don-smith.github.io/myflow](https://don-smith.github.io/myflow/).

## Install

MyFlow needs Node.js 24 or later and Git. Its scripts stop with a clear message on an older Node.js.

There are two ways to install MyFlow. A team that uses Cloudless joins the MyFlow skill set, which serves Claude Code, Codex and Pi from one folder. Anyone else installs the plugin or package for their agent. Pick one way per agent: an agent that has both loads every skill twice. Then read [First use in a repository](#first-use-in-a-repository).

### Cloudless skill set

The skill set is a release of this repository, kept in a Cloudless Workspace. Cloudless keeps everyone's copy at the same revision, and a new revision reaches every agent with no reinstall.

1. In Cloudless, open **Skill Sets** and join MyFlow into an empty folder on your computer, such as `~/cloudless/skillsets/myflow`.
2. Run setup once:

   ```bash
   node <skill set folder>/skills/myflow/scripts/cli.mjs setup
   ```

3. Run `myflow doctor`, and apply each fix it reports until no check is `fail`.

Setup links every skill folder into `~/.claude/skills` and `~/.agents/skills`, writes the `myflow` command to `~/.local/bin/myflow`, and records the skill set folder in `~/.myflow/config/myflow.json`. It then offers to let Claude Code and Codex write to `~/.myflow`, and changes their settings only after your yes. It never replaces a file or link that it did not make. If you move the skill set folder later, run setup again from the new folder. The skill set's own [README](skillset/README.md) covers each step, the `doctor` checks and the agent access settings.

For a plugin or package install, pick the section for your agent. Every command below is taken from that host's own documentation. Installing into Claude Code, Codex, Cursor, and Pi has been confirmed by a real install; Kilo Code and OpenCode have not. The Claude Code manifests are additionally machine-checked (`claude plugin validate .`).

### Claude Code

```text
/plugin marketplace add don-smith/myflow
/plugin install myflow@myflow
```

MyFlow keeps your workstream artifacts outside the repository by default, under `~/.myflow`. Claude Code will not read or write there unless you say so, so say yes when [setup](#let-your-agent-reach-the-artifact-store) offers it, or add it once in `~/.claude/settings.json`:

```json
{
  "permissions": {
    "additionalDirectories": ["~/.myflow"]
  }
}
```

Skills then appear as `/myflow:scope`, `/myflow:plan`, and so on.

### Codex

```bash
codex plugin marketplace add don-smith/myflow
```

Then install MyFlow from `/plugins` in the Codex CLI, or from the Plugins tab in the ChatGPT desktop app. The repository ships both the portable Agent Plugins manifest (`plugin.json`) and the marketplace catalog Codex reads (`.agents/plugins/marketplace.json`). Skills are invoked as `$scope`, `$plan`, and so on.

Codex's `workspace-write` sandbox blocks writes outside the workspace. MyFlow notices, falls back to storing artifacts in the checkout, and says so. That still works, but the artifacts stay in the checkout until you import them. To let MyFlow use the store directly, say yes when [setup](#let-your-agent-reach-the-artifact-store) offers it, or make your MyFlow home writable in `~/.codex/config.toml`. `myflow doctor` checks this setting under `access.codex`:

```toml
sandbox_mode = "workspace-write"

[sandbox_workspace_write]
writable_roots = ["/absolute/path/to/your/home/.myflow"]
```

If `~/.myflow` is a link to another folder, use the real path of that folder. Codex's sandbox does not start with a linked writable root.

Without that, nothing is lost: run `myflow artifacts import` later from a session that can write the store.

### Cursor

Cursor reads the portable Agent Plugins manifest (`plugin.json`) at the repository root, so MyFlow installs as one plugin through a marketplace. Add a marketplace pointing at `github.com/don-smith/myflow`, then install MyFlow from the plugin list it produces. Skills are invoked as `/scope`, `/plan`, and so on.

`.cursor-plugin/marketplace.json` is Cursor's manifest for a repository that ships several plugins at once. MyFlow is a single plugin, so it does not need one.

To skip the marketplace, copy the skills you want from `skills/` into `.cursor/skills/` in your project instead. A project copy runs the global `myflow` command, so its artifacts go to the home store. To keep them in the checkout, run `myflow artifacts init --location checkout` in that repository.

### Pi

```bash
pi install git:github.com/don-smith/myflow
```

Restart Pi afterwards. Pi reads the skills from `package.json`.

The package declares no Pi extension, so nothing here executes code in your Pi session. Use `pi list` to inspect installed packages and `pi remove <source>` to unregister.

Where a skill would rather ask a structured question than a plain-text one, it asks through whatever structured question facility the host provides, and falls back to plain text when there is none. That is host-neutral: MyFlow ships no question UI of its own.

To load a local checkout for one session instead, run `pi -e .` from the repository root.

### Kilo Code and OpenCode

Neither ships its own skill installer. Both read a plain `skills/` tree, so the community `skills` CLI works:

```bash
npx skills add don-smith/myflow
```

That CLI is third party. To avoid it, copy the skill directories by hand instead: into `.kilo/skills/` or `~/.kilo/skills/` for Kilo Code, or into `~/.config/opencode/skills/` or the project's `.opencode/skills/` for OpenCode. Both also read `.agents/skills/`, so one copy there serves them together. A copy inside a project runs the global `myflow` command, so its artifacts go to the home store. To keep them in the checkout, run `myflow artifacts init --location checkout` in that repository.

Kilo Code invokes a skill by name; OpenCode uses `/scope`.

### Put `myflow` on the PATH after a plugin or package install

Skills run MyFlow's shared scripts through the `myflow` command, so the command must be on the PATH. A Cloudless skill set install gets it from setup. After a plugin or package install, run setup with `--no-links` from the folder the plugin or package was installed into:

```bash
node <install folder>/skills/myflow/scripts/cli.mjs setup --no-links
myflow doctor
```

`--no-links` writes only the `myflow` command and the configuration, and offers the [agent access settings](#let-your-agent-reach-the-artifact-store). The plugin or package already gives your agent the skills, so setup links nothing into `~/.claude/skills` or `~/.agents/skills`, and your agent loads each skill once. Setup records the choice in `~/.myflow/config/myflow.json`. `doctor` then reports `links.*` as `ok` for an agent that has a MyFlow plugin or package, and as `unknown` for one where it finds none. Setup does not record a plugin or package folder as the skill set folder, and it removes one that an earlier setup recorded.

A Claude Code plugin moves to a new folder with each plugin version. After each plugin update, run the same setup command again from the new folder. Until you do, the `myflow` command runs the old version. While the old folder is still there, `myflow doctor` warns under `command.wrapper` and its fix names the new folder. Once Claude Code removes the old folder, `myflow` stops working; run `node <new plugin folder>/skills/myflow/scripts/cli.mjs setup --no-links` to restore it. If you ran setup without `--no-links` before, the rerun repoints the links into the old folder to the new one, and `doctor` warns under `installs.*` that the agent loads MyFlow twice; its fix is to remove those links. Setup repoints any link into another MyFlow folder's `skills/<name>`, and any link ending in `skills/<name>` that no longer resolves, because it cannot tell whether it made that link; `--dry-run` lists each repoint first. An `npm install -g` of this package also puts `myflow` on the PATH, through `package.json` `bin`.

Add `--dry-run` to see what setup would write before it writes anything.

## First use in a repository

1. Start your agent in the target repository.
2. Run the `onboard` skill. It runs `myflow doctor` first and resolves or creates the repository map. It asks for the project's Cloudless Workspace, its tracker, and where alignment documents and UI mock-ups go, then asks where your workstream artifacts should live. It can also add a short MyFlow section to the repository's `AGENTS.md`, or to `CLAUDE.md` when the repository uses that file instead. The section names the Cloudless Workspace that provides MyFlow and tells the next person to run `myflow doctor`. It names no agent and no artifact repository.
3. Start work with the `scope` skill and a rough idea.
4. Follow each artifact's recommended next action.

Scope can offer an isolated branch or worktree where repository policy permits, or stay in the current checkout for trunk-based repositories.

## Where artifacts live

Workstream artifacts are evidence about your work, not product source, so MyFlow keeps them out of the product repository by default. Where they go is your configuration, held in `~/.myflow/config/myflow.json`. There are two shapes:

| Configuration | Artifacts live in | Use it when |
|---|---|---|
| Home | `~/.myflow/repositories/<host>/<owner>/<repo>/workstreams/` | You want artifacts to survive worktree removal. An installed MyFlow uses it by default. |
| Checkout | `<repo>/.myflow/workstreams/`, ignored by Git | Your agent is sandboxed away from your home directory, or you want artifacts beside the code. |

`onboard` asks which one you want and runs the command for you. To set it up by hand:

```bash
myflow artifacts init --location home
myflow artifacts init --location checkout
```

MyFlow only writes files. It runs no Git command in the store, and it does not push, pull or back up anything. To use your artifacts on another machine, or to keep a backup, sync the MyFlow home (`~/.myflow`) with your own tool, for example a folder-sync tool such as Cloudless Markdown Artifacts.

For `home`, `init` writes a `.gitignore` allowlist to the MyFlow home when there is none. It allows per-repository workstreams, repository maps, onboarding records, legacy artifacts, and `story/**` pages, plus the corpus entry page at `repositories/index.html`. It keeps `config/` and raw `observations/` on the machine for a sync tool that honours `.gitignore`. Artifacts and story pages quote code and record decisions, so **keep wherever you sync the store private.**

| Command | What it does |
|---|---|
| `myflow artifacts init [--location home\|checkout]` | Records the artifact location. For `home`, creates the MyFlow home and writes the `.gitignore` allowlist when it is missing. |
| `myflow artifacts import [--workstream <id>]` | Copies checkout workstreams into the home store, then removes each checkout copy. A workstream already in the store is refused and stays where it is. |
| `myflow artifacts status` | Reports the store mode and the checkout workstreams that still need importing. |

Run them as `myflow artifacts <command>` after installing, or `node skills/myflow/scripts/cli.mjs artifacts <command>` from a checkout. Every command prints one JSON object.

### Upgrading from artifact sync

Earlier releases kept the MyFlow home in a Git repository and pushed it to a private remote. That is gone, and it is a breaking change:

- `myflow artifacts sync`, `myflow artifacts pull`, and the `--remote` and `--no-remote` options of `init` were removed. They now exit with status 2 and say that sync was removed.
- `myflow stage` writes files only. Its receipts no longer report a sync result.
- A stored `artifacts.remote` setting is ignored. `myflow doctor` warns about it under `config.file`. An existing `~/.myflow/.git` is left as it is, and MyFlow no longer commits to it.

To keep artifacts on more than one machine, set up your own sync for `~/.myflow`.

### Let your agent reach the artifact store

The home store is under `~/.myflow`, outside the repository, so each agent needs permission to write there. `myflow doctor` checks this under `access.claude` and `access.codex`, and gives the exact setting to add.

Setup offers to add both settings. In a terminal, it shows each change and asks before it writes, because each one gives an agent write access. Anything but `y` or `yes` changes nothing. With no terminal to ask in, setup lists the changes in its report and writes none of them. To say yes to every change without being asked, add `--grant-access`. Setup keeps every other setting. If it cannot edit a file safely, it leaves the file alone and reports the manual step.

- **Claude Code** (`access.claude`): add `~/.myflow` to `permissions.additionalDirectories` in `~/.claude/settings.json`, as in [Claude Code](#claude-code).
- **Codex** (`access.codex`): make your MyFlow home writable in `~/.codex/config.toml`, as in [Codex](#codex).
- **Pi and other agents** (`access.other`) keep no setting that `doctor` can read, so the check is always `unknown`. If an agent asks before it writes outside the repository, allow `~/.myflow` in that agent's own settings.

## Repository stories

Ask the `story` skill to tell a repository’s story or answer a question with a dated chapter. It reads the artifact record, writes cited narrative through validated page sources, and assembles offline HTML with three linkable lens tabs. The entry page at `repositories/index.html` lists narrated repositories; each story links back to it. The skill writes the story folder and the entry page to the artifact store, and your own sync tool carries them to other machines. Story pages quote artifacts, so keep wherever you sync the store private. Follow `skills/story/references/authoring-checklist.md` to check evidence, chapter revisions, links and reader behavior before delivery. See `skills/story/references/styling.md` for reader theme overrides.

## Workflow

```text
Onboard repository (when needed)
  → Scope → Plan → Implement → Verify → Close
```

| Stage | Skill | Output |
|---|---|---|
| Onboarding | `onboard` | Repository map, discovery report, and evaluation record |
| Scope | `scope` | Shared alignment document with Must, Should, and Explicitly deferred criteria and an optional appetite; Scope record with the risk and depth decision and selected specialists |
| Plan | `plan` | Lightweight or full executable plan with a verification map that carries each criterion's tier |
| Implement | `implement` | Green phase commits and an implementation checkpoint |
| Verify | `verify` | Validation report, linked review evidence, and a manual-verification brief |
| Close | `close` | Evidence-gated documentation, delivery, learning, and closeout |

After the final green phase, the same parent session loads the installed `verify` skill and executes it immediately. Invoking `verify` by hand is recovery/rehydration guidance only, not a command the developer has to remember. Verify loads and executes the sibling `code-review` skill with the exact implementation scope and accepted plan. Its fresh review lanes cover Correctness and Risk, Standards and Maintainability, and Spec Fidelity. A confirmed P0/P1 finding blocks only when it traces to a Must criterion, an ADR or architectural rule, or a golden-path correctness, data-integrity, or security failure. Untraced P0/P1 findings and unfixed P2 findings are follow-ups, and the decision owner chooses each one's disposition; P2 does not block. After a failed review, re-review covers only the fix, unless the plan changed or a fix decision restarted the count. On the second loop-back, a finding blocks only with executed evidence and a root-cause tag. The third loop-back is a decision request: the workstream pauses, blocked, until the decision owner decides fix (the count resets), defer, or cut. Running out of loop-backs is never a pass. The `verify` skill holds the details. Close inspects linked passing review evidence and matching provenance instead of trusting only a top-level validation pass.

When work needs correction, record the finding and enter the owning stage. Return as often as needed. The journal records what happened; it never authorizes the move. If a journal write fails, keep the workstream artifact current and retry the write later without inventing history. After any correction or planned slice, run fresh Verify and review before Close. Close reports unresolved audit entries honestly; they do not veto verified work.

`design` is a collaborative Plan step for material structural decisions; it is not mandatory for lightweight work. `research`, `prototype`, `domain-modeling`, `discover`, and `tdd` are selected only when the work needs them.

A fresh session runs the repository-map resolver, `myflow map discover --cwd <git-root>`, reads the map it selects, then reads `workstream.md` and the authoritative stage artifact. Small work uses the lightweight path; structural work adds Design and a full plan.

Every stage edge (entered, accepted, completed) is recorded by one command, `myflow stage`, which writes the lifecycle journal and nothing else. Recording is non-blocking: a failed journal write is reported for repair and never stops the work.

### Cloudless inputs and tickets

Onboarding records the project's Cloudless Workspace, its tracker, and where alignment documents and UI mock-ups go. Each answer can be `none`. The stages then use them:

- **Shared alignment document.** Scope adopts an alignment document you name, as a Cloudless document link or a file path in a mapped folder, or creates one in the alignment home. It holds what collaborators shape: intent, outcome, non-goals, tiered acceptance criteria, appetite, and the ticket and mock-up links. `workstream.md` records the reference as `alignment_document`. Scope's own record stays in the artifact store, links the document, and notes the version it accepted. With no alignment home, the alignment stays in the Scope record, and Scope says so.
- **UI mock-up gate.** Scope records whether the work changes UI. When it does, a UI mock-up link, such as a Cloudless exhibit, is required before Implement: Plan does not mark the plan `ready` and Implement does not start without it.
- **Workstream ticket.** Scope records the ticket the work implements in `workstream.md`. Close offers to close it, and acts only on your yes.
- **Follow-up dispositions.** At Verify, the decision owner confirms or changes a proposed disposition for each follow-up: **dismiss**, **group** (several findings in one ticket), or **individual** (one ticket each). Tracked follow-ups are always tickets, and the report lists each ticket reference.
- **No tracker.** A repository with no tracker is an exception, and MyFlow says so loudly: onboarding and Scope warn, and Verify keeps follow-ups only in its report with the decision owner's explicit approval.
- **Project context.** When the map names a start page for the project's requirements, glossary and decisions, Scope reads it and opens only the pages the work touches. Close names each page it updated, or says that none needed it.
- **Briefs.** When a ticket links to a brief that several tickets share, Scope uses the brief as the shared alignment document and keeps this workstream's own criteria in the Scope record.

The [contract](skills/myflow/references/artifact-and-stage-boundary-contract.md#alignment-document-reference) states how stages read the alignment document reference. The `scope`, `verify` and `close` skills hold the rest.

The normative details live in:

- [Artifact and stage-boundary contract](skills/myflow/references/artifact-and-stage-boundary-contract.md)
- [Workflow status and alignment](docs/myflow-workflow-status-and-alignment.md)

### Invoking a skill

MyFlow writes a next action as "the `plan` skill with `<path>`", because each agent spells the invocation differently:

| Agent | Invocation |
|---|---|
| Claude Code | `/myflow:<skill>` |
| Codex | `$<skill>` |
| Cursor, OpenCode | `/<skill>` |
| Pi | `/skill:<skill>` |
| Kilo Code | name the skill |

### Skills only you start

`implement` and `close` change the repository and end the workstream, so they are yours to start, not the model's. There is no portable way to say so, because the Agent Skills specification has no such field, so the package ships each host's own mechanism:

| Host | Mechanism | What it gives you |
|---|---|---|
| Claude Code | `disable-model-invocation: true` in the skill's frontmatter | The description never enters the model's context, so the skill cannot be discovered or implicitly invoked. |
| Cursor | the same frontmatter key | The skill is included only when you type `/implement` or `/close`. |
| Pi | the same frontmatter key | The skill is hidden from the system prompt; you invoke it by name. |
| Codex | `agents/openai.yaml` with `policy.allow_implicit_invocation: false` | Codex will not invoke the skill from a prompt; `$implement` still works. |
| Kilo Code | none | Their documented frontmatter has no invocation-control field. The skill's description is the only signal. |
| OpenCode | none that ships with the package | Unknown frontmatter fields are ignored. Set it yourself in `opencode.json`: `{"permission": {"skill": {"implement": "ask", "close": "ask"}}}`. |

The last two rows are a real limitation, not an oversight. If you run Kilo Code or OpenCode, expect to say no occasionally.

## The `myflow` command

`myflow` is MyFlow's single entry point. It runs `skills/myflow/scripts/cli.mjs` and works from any folder. Commands that act on a repository take `--cwd <directory>` or `--repository-root <git-root>`. Every command prints JSON, except `help` and usage errors. A usage error exits with status 2. Run a command group with no arguments to see its own usage.

| Command | What it does |
|---|---|
| `myflow map discover\|target [--cwd <directory>] [--map <path>]` | Selects the repository map, and reports the artifact store's `workstreamRoot`, `storeMode` and `storeFallback`. |
| `myflow stage <subcommand> …` | Records a stage edge in the lifecycle journal. |
| `myflow journal <validate\|event command> …` | Validates a lifecycle journal, or records the events `stage` does not own. |
| `myflow artifacts <init\|import\|status> …` | Manages the artifact store. See [Where artifacts live](#where-artifacts-live). |
| `myflow version` | Prints the installed version and commit, and whether the release was edited. |
| `myflow setup [--bin <directory>] [--agent claude\|agents]... [--no-links] [--grant-access] [--dry-run]` | Links the skills into agent folders, writes the `myflow` command, records the skill set folder and offers the agent access settings. `--no-links` skips the links, for a plugin or package install. `--grant-access` says yes to every access setting. |
| `myflow doctor [--cwd <directory>]` | Reports whether this machine is ready, with a fix for each problem. Exits with status 1 when a check fails. |
| `myflow release --to <skill set folder> [--cwd <clone>]` | Releases a clone into a skill set folder. |
| `myflow intake --from <skill set folder> [--base <commit>] [--cwd <clone>]` | Brings skill set edits into a clone for review. |
| `myflow skillset status [--from <skill set folder>]` | Lists the skill set's edits since its last release. |

The version comes from `skills/myflow/release.json` in a skill set. In a clone or a plugin install, it comes from `package.json` and `git rev-parse HEAD`. `doctor` and the stage-boundary receipts report the same version.

## Maintain the skill set

This section is for maintainers. The repository is the source of the Cloudless skill set, and the skill set is a release channel: tests, manifests and development files stay here. Three commands carry MyFlow between a clone and the folder Cloudless maps for the skill set.

Run them in a clean clone, or pass `--cwd <clone>`. They act on the clone that holds the working folder, not on the copy of `cli.mjs` that runs them, so the `myflow` command on your PATH works from any clone.

The skill set folder has no link to the repository. A team member's machine needs only the folder that Cloudless keeps in step. A maintainer's machine also has a clone. The commands run in the clone, and you name the folder with `--to` or `--from`. The skill set records its last release in `skills/myflow/release.json`, and Cloudless syncs that file with the rest. So any machine that has a clone and a joined skill set folder can release, whichever machine released or published before.

To release a new version:

1. Bring the clone up to date, for example with `git pull`. A release copies the clone as it is, so a clone that is behind rolls the skill set back.
2. Run `myflow skillset status`. If it lists edits, bring them in first. See [Bring team edits into the clone](#bring-team-edits-into-the-clone).
3. Run `myflow release --to <skill set folder>`.
4. On the Skill Sets page, review the change and publish a revision.

### Release the clone into the skill set

```bash
myflow release --to <skill set folder>
```

Release needs a clean working tree. It copies every tracked file under `skills/`, except tests (`*.test.*`), and copies `skillset/README.md` to the skill set's `README.md`. It deletes the files the previous release carried that this release does not, and nothing else: a test file someone put in the skill set stays. It writes each file to a temporary name and renames it into place. It writes `skills/myflow/release.json`:

```json
{
	"schemaVersion": "myflow-release/v1",
	"version": "<package.json version>",
	"commit": "<clone HEAD>",
	"releasedAt": "<ISO time>",
	"files": { "<path>": "<sha256>" }
}
```

`files` lists `README.md` and every released file under `skills/`, except `release.json` itself. Release never reads or writes `skillset.json`, or any file outside `skills/` and `README.md`. Its JSON result names the `basis` it accepted, the `changed` and `deleted` files and the manifest. Publishing stays your decision: review the change on the Skill Sets page, then publish a revision.

A release never overwrites edits that intake has not brought in. Release goes ahead only when the skill set's released files match, by digest, one of these:

- the files in its `release.json` (`basis: manifest`);
- nothing, in an empty folder (`basis: empty`);
- exactly what this release would write, when the skill set has no `release.json` (`basis: matches-release`);
- the files the last `myflow intake` from that folder read, when that intake ran at `HEAD` or an ancestor of it (`basis: intake`).

Otherwise release refuses with status 1, lists the files and names the `intake` command to run. Nothing is written.

Release and intake never follow a link in the skill set. A link, or any entry that is not a regular file or folder, counts as an edit. Intake lists it under `conflicted` and does not read it. Release refuses with `NOT_REGULAR` until the entry is replaced or removed, because writing there could reach outside the skill set. Release and intake also refuse with `NOT_REGULAR` when the clone tracks a link or a submodule under `skills/` or at `skillset/README.md`: commit a regular file there instead.

If the skill set was released from a commit that is not an ancestor of the clone's `HEAD`, release still goes ahead, and warns in `warnings` and on stderr: the clone may be behind, and the release may roll back changes. Check that the clone is up to date.

### Bring team edits into the clone

```bash
myflow skillset status [--from <skill set folder>]
myflow intake --from <skill set folder>
```

`skillset status` lists the files changed, added or removed since the last release, with no Git access. `--from` defaults to the skill set folder that setup recorded. `doctor` reports the same edits under `version`.

Intake needs a clean working tree, and it never commits. Its base is the commit in the skill set's `release.json`. For each file, it compares the base, the clone and the skill set:

- If only the clone changed the file, intake skips it.
- If only the skill set changed it, intake takes the skill set's version, including additions and deletions.
- If both changed it, intake runs `git merge-file`. Overlapping changes leave conflict markers labelled `clone`, `base` and `skill set`.

Intake writes a file the clone does not track only when nothing is at that path and its folder is inside the clone. Otherwise, such as when an ignored link is in the way, it lists the file under `conflicted` and does not write it. To keep that file, move what is in the way and run intake again. If you release without doing so, the release removes the file from the skill set.

The JSON result lists `taken`, `merged`, `conflicted`, `ignored` and a `skipped` count. `ignored` names skill set files that a release never carries, such as tests. They are not edits, and release leaves them in place. Review the result with `git diff`, resolve any conflicts and run `npm test`. To decline a taken or merged file, restore it with `git restore <path>`. To decline a file intake added, delete it. Commit what you keep, then release again.

Intake records the skill set files it read in the clone's Git folder, at `$(git rev-parse --git-path myflow-intake.json)`. That record is what lets release accept a skill set whose edits you merged, reworked or declined. Release removes the record after use. Any change to the skill set after intake makes the record stale, and release refuses again. The record stays in the clone where intake ran, so run intake and the release after it in the same clone.

### Release a skill set for the first time

A skill set made before releases existed has no `release.json`, so intake has no base. Pass the commit the skill set was made from:

```bash
myflow intake --from <skill set folder> --base <commit>
```

Review and commit the result as above, then run `myflow release`. Use `--base` only for a skill set with no `release.json`. If the skill set has one, a `--base` that disagrees with it is a usage error.

## What ships

The core skills, including `story`, the `myflow` command and the scripts behind it, and two documents: the one-page overview (`docs/index.html`) and the workflow status record. The artifact and stage-boundary contract ships inside the `myflow` skill. Four manifests describe the same `skills/` tree to four ecosystems:

| Manifest | Read by |
|---|---|
| `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json` | Claude Code |
| `plugin.json` (Agent Plugins 1.0.0) | Codex and Cursor, and other clients of the portable format |
| `.agents/plugins/marketplace.json` | Codex, as the catalog `codex plugin marketplace add` reads |
| `package.json` (`pi`, `bin`, `files`) | Pi, and `npm`/`npx` |

MyFlow has no runtime dependencies. Every script under `skills/` imports only Node builtins and its own siblings, so a clone installs with any package manager and needs no install step at all. The scripts need Node.js 24 or later.

The npm package ships no tests and no `skills/myflow/release.json`. Of `docs/`, it ships `docs/index.html` and `docs/myflow-workflow-status-and-alignment.md`. The contract ships with the skills, at `skills/myflow/references/artifact-and-stage-boundary-contract.md`. The skill set README's source is `skillset/README.md`, which only `myflow release` ships.

## Development

```bash
bun run test           # the test suite
npm pack --dry-run     # what the package ships
claude plugin validate .
```

## License

MIT
