# MyFlow

MyFlow is an artifact-led development workflow for coding agents. It carries work through five stages, **Scope → Plan → Implement → Verify → Close**, and writes a durable artifact at each one, so a fresh session can pick up the work without conversation history.

This is the team's MyFlow skill set in Cloudless. It is for everyone on the team who works on code with a coding agent, such as Claude Code, Codex or Pi. Cloudless keeps everyone's copy at the same revision.

For the whole workflow on one page, see [don-smith.github.io/myflow](https://don-smith.github.io/myflow/).

## Set up your machine

You need Node.js 24 or later and Git, on macOS or Linux.

1. In Cloudless, open **Skill Sets** and join MyFlow into an empty folder on your computer, such as `~/cloudless/skillsets/myflow`.
2. Run setup once, with the folder you joined into:

   ```bash
   node <skill set folder>/skills/myflow/scripts/cli.mjs setup
   ```

3. Run the readiness check, and apply each fix it reports:

   ```bash
   myflow doctor
   ```

4. Run `myflow doctor` again until no check is `fail`.

Setup does four things, and prints each action as JSON:

- It links every folder under `skills/` into `~/.claude/skills` for Claude Code and into `~/.agents/skills` for Codex and Pi. Each link is a whole skill folder, never a copy.
- It writes the `myflow` command to `~/.local/bin/myflow`. The command runs this skill set's `skills/myflow/scripts/cli.mjs`.
- It records this skill set's folder in `~/.myflow/config/myflow.json`, and keeps every other setting in that file.
- It offers to let Claude Code and Codex write to `~/.myflow`, and changes their settings only after your yes. See [Let your agent reach the artifact store](#let-your-agent-reach-the-artifact-store).

Setup never replaces a file or link that it did not make. If a skill name or `myflow` is already taken, setup reports a conflict, leaves the entry as it is and exits with status 1. To see what setup would do without writing anything, add `--dry-run`. To link into one agent folder only, add `--agent claude` or `--agent agents`. To write `myflow` to another folder, add `--bin <folder>`.

Your agent reads the skills through the links, so a new revision reaches every agent as soon as Cloudless applies it. You do not run setup again for a new revision.

If an agent also has MyFlow installed as a plugin or a package, it loads every skill twice. `doctor` reports this under `installs.claude`, `installs.pi` and `installs.codex`. Remove the plugin or the package, then run `myflow doctor` again.

Setup repoints a link into another MyFlow folder's `skills/<name>`, such as one it made earlier into an old plugin version, to this skill set. It also repoints a link that ends in `skills/<name>` but no longer resolves. Setup cannot tell whether it made such a link, so it reports each repoint, and `--dry-run` lists them first. Any other entry with a skill's name stays a conflict.

### Move the skill set folder

Cloudless joins a skill set only into an empty folder. To move MyFlow to another folder:

1. In Cloudless, leave the skill set at the old folder and join it into the new, empty folder.
2. Run setup again from the new folder:

   ```bash
   node <new skill set folder>/skills/myflow/scripts/cli.mjs setup
   ```

3. Run `myflow doctor`.

Until you run setup again, `myflow` fails, because it runs the old folder's `cli.mjs`, and your agents find no MyFlow skills, because their links lead to the old folder. Setup repoints each of those links to the new folder, rewrites `myflow` and records the new folder. Add `--dry-run` to see each repoint first.

### Read the doctor report

`myflow doctor` prints one JSON report and exits with status 1 when any check is `fail`. Each check has an `id`, a `status` (`ok`, `warn`, `fail` or `unknown`), a `detail` and a `fix`.

| Check | What it looks at |
|---|---|
| `runtime.node`, `runtime.git` | Node.js 24 or later, and Git on the PATH |
| `command.wrapper`, `command.path` | `myflow` runs this skill set, and its folder is on the PATH |
| `links.claude`, `links.agents` | Every skill is linked into each agent folder in use, with no conflicts and no stale links |
| `installs.claude`, `installs.pi`, `installs.codex` | No agent loads MyFlow both through these links and from a plugin or package install |
| `config.file` | `~/.myflow/config/myflow.json` exists and records this skill set |
| `store.writable` | The artifact store resolves and is writable |
| `access.claude`, `access.codex`, `access.other` | Each agent may reach the MyFlow home |
| `version` | The installed release, and any edits made since it |
| `repository.map` | The repository has a map, when you run doctor in a repository or with `--cwd <repository>` |

If `command.path` fails, setup has written `myflow` to a folder that is not on your PATH. The fix gives the line to add to your shell profile.

### Let your agent reach the artifact store

MyFlow keeps workstream artifacts outside the repository by default, under `~/.myflow`. Each agent needs permission to write there. `doctor` checks this for Claude Code and Codex, and gives the exact setting to add.

Setup offers to add both settings. In a terminal, it shows each change and asks before it writes, because each one gives an agent write access. Anything but `y` or `yes` changes nothing. With no terminal to ask in, setup lists the changes in its report and writes none of them. To say yes to every change without being asked, add `--grant-access`. Setup keeps every other setting. If it cannot edit a file safely, it leaves the file alone and reports the manual step.

- **Claude Code** (`access.claude`) writes there without asking only when you allow it. Setup adds this to `~/.claude/settings.json`, or you can add it by hand:

  ```json
  { "permissions": { "additionalDirectories": ["~/.myflow"] } }
  ```

- **Codex** (`access.codex`): its `workspace-write` sandbox blocks writes outside the workspace. MyFlow notices, stores artifacts in the checkout and says so. To let it use the store, setup adds your MyFlow home to `writable_roots` in `~/.codex/config.toml`, or you can add it by hand:

  ```toml
  sandbox_mode = "workspace-write"

  [sandbox_workspace_write]
  writable_roots = ["/absolute/path/to/your/home/.myflow"]
  ```

  If `~/.myflow` is a link to another folder, use the real path of that folder. Codex's sandbox does not start with a linked writable root.

- **Pi and other agents** (`access.other`) keep no setting that `doctor` can read, so the check is always `unknown`. If an agent asks before it writes outside the repository, allow `~/.myflow` in that agent's own settings.

## First use in a repository

1. Start your agent in the repository.
2. Run the `onboard` skill. It runs `myflow doctor` and finds or creates the repository map. It asks for the project's Cloudless Workspace, its tracker, and where alignment documents and UI mock-ups go, then asks where your workstream artifacts go. It can also add a short MyFlow section to the repository's `AGENTS.md`, so the next person knows to join this skill set.
3. Start work with the `scope` skill and a rough idea.
4. Follow each artifact's next action.

## Skills

| Stage | Skill | Output |
|---|---|---|
| Onboarding | `onboard` | Repository map, discovery report and evaluation record |
| Scope | `scope` | Shared alignment document, and a Scope record with the risk and depth decision and selected specialists |
| Plan | `plan` | Lightweight or full executable plan with a verification map |
| Implement | `implement` | Green phase commits and an implementation checkpoint |
| Verify | `verify` | Validation report, review evidence, a manual-verification brief and the follow-up tickets you keep |
| Close | `close` | Documentation, delivery, learning and closeout |

When a workstream changes UI, Plan won't mark the plan ready and Implement won't start until a UI mock-up is linked. When the workstream implements a ticket, Close offers to set it to done, and acts only on your yes.

Skills a stage selects only when the work needs them:

- `design`: material structural decisions, before the plan.
- `research`, `prototype`, `discover`, `domain-modeling` and `tdd`: specialists that Scope chooses.
- `code-review`: the review lanes that Verify runs.
- `diagnosing-bugs`, `codebase-design`, `grill-me`, `technical-writing` and `commit`: support for any stage.
- `handoff`: a short pause-and-resume note when a session must stop mid-stage.
- `story`: tells a repository's story from its artifacts, as offline HTML.
- `myflow`: the workflow itself and the `myflow` command that the other skills run.

`implement` and `close` change the repository and end the workstream, so you start them, not the model. Claude Code, Cursor and Pi respect `disable-model-invocation: true` in their frontmatter, and Codex respects `agents/openai.yaml`. Kilo Code and OpenCode have no such control.

## Where artifacts live

Where artifacts go is your own configuration, in `~/.myflow/config/myflow.json`. `onboard` sets it up. There are two choices:

| Configuration | Artifacts live in | Use it when |
|---|---|---|
| Home | `~/.myflow/repositories/<host>/<owner>/<repo>/workstreams/` | You want artifacts outside the code. This is the default. |
| Checkout | `<repo>/.myflow/workstreams/`, ignored by Git | Your agent can't reach your home folder, or you want artifacts beside the code. |

MyFlow only writes files. It does not push, pull or back up artifacts. To use them on another machine, sync `~/.myflow` with your own tool, for example a folder-sync tool such as Cloudless Markdown Artifacts. The store's `.gitignore` keeps `config/` and `observations/` on the machine for a tool that honours it. **Keep wherever you sync the store private.** Artifacts quote code and record decisions.

To manage the store by hand, run `myflow artifacts <init|import|status>` from inside the code repository. Each command prints one JSON object. `artifacts sync`, `artifacts pull` and `--remote` were removed.

The rules for paths, the artifact format and stage boundaries are in [the artifact and stage-boundary contract](skills/myflow/references/artifact-and-stage-boundary-contract.md).

## Change the skill set

The MyFlow repository is the source of this skill set. A maintainer releases the repository into the skill set with `myflow release`, and publishes each release as a revision. The release writes `skills/myflow/release.json`, which records the version, the commit and a digest of every released file.

You can still edit the files in your folder and publish a revision from the Skill Sets page, with a one-line summary. Until you publish, your copy shows as edited, and new revisions from others wait for you to decide.

Edits made here reach the repository through a maintainer:

1. After your revision is published, `myflow doctor` reports the edited files under `version` on every machine.
2. A maintainer runs `myflow intake` in a MyFlow clone. Intake brings the edits into the clone for review, and never commits them.
3. The maintainer reviews, commits and releases again.

A release never overwrites edits that intake has not brought in. If the skill set holds such edits, `myflow release` refuses and lists them. To list them yourself, run `myflow skillset status`.

Keep each skill's scripts, references and assets inside its own folder. A skill can refer to another skill as `../<skill>/…`, but never to a folder that isn't a skill.

MyFlow's source, tests and plugin manifests live in the MyFlow repository, not in this skill set.

## License

MIT
