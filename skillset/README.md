# MyFlow

MyFlow is an artifact-led development workflow for coding agents. It carries work through five stages, **Scope → Plan → Implement → Verify → Close**, and writes a durable artifact at each one, so a fresh session can pick up the work without conversation history.

This is the team's MyFlow skill set in Cloudless. It is for everyone on the team who works on code with a coding agent, such as Claude Code, Codex, Cursor or Pi. Cloudless keeps everyone's copy at the same revision.

For the whole workflow on one page, see [don-smith.github.io/myflow](https://don-smith.github.io/myflow/).

## Use it with your coding agent

1. In Cloudless, open **Skill Sets** and join MyFlow into a folder on your computer.
2. Ask your coding agent to install the MyFlow skill set in its harness. It follows the Skill Sets guide: it links each folder under `skills/` into its own skill folder, and never copies one.
3. Your agent reads the skills from that folder. New revisions arrive there when Cloudless applies them.

Link every skill, not a selection. Many skills run scripts in the `myflow` skill through `../myflow/…`, so `myflow` must be linked next to them, under its own name.

If you already have MyFlow installed as a plugin, don't link this skill set into the same agent too. You would get every skill twice.

### Let your agent reach the artifact store

MyFlow keeps workstream artifacts outside the repository by default, under `~/.myflow`.

- **Claude Code** reads and writes there only when you allow it. Add this to `~/.claude/settings.json` once:

  ```json
  { "permissions": { "additionalDirectories": ["~/.myflow"] } }
  ```

- **Codex**'s `workspace-write` sandbox blocks writes outside the workspace and blocks the network. MyFlow notices, stores artifacts in the checkout and says so. To let it use the store, allow your MyFlow home and the network in `~/.codex/config.toml`:

  ```toml
  sandbox_mode = "workspace-write"

  [sandbox_workspace_write]
  writable_roots = ["/absolute/path/to/your/home/.myflow"]
  network_access = true
  ```

## First use in a repository

1. Start your agent in the repository.
2. Run the `onboard` skill. It finds or creates the repository map, then asks where your workstream artifacts go.
3. Start work with the `scope` skill and a rough idea.
4. Follow each artifact's next action.

## Skills

| Stage | Skill | Output |
|---|---|---|
| Onboarding | `onboard` | Repository map, discovery report and evaluation record |
| Scope | `scope` | Alignment artifact, risk and depth decision, selected specialists |
| Plan | `plan` | Lightweight or full executable plan with a verification map |
| Implement | `implement` | Green phase commits and an implementation checkpoint |
| Verify | `verify` | Validation report, review evidence and a manual-verification brief |
| Close | `close` | Documentation, delivery, learning and closeout |

Skills a stage selects only when the work needs them:

- `design`: material structural decisions, before the plan.
- `research`, `prototype`, `discover`, `domain-modeling` and `tdd`: specialists that Scope chooses.
- `code-review`: the review lanes that Verify runs.
- `diagnosing-bugs`, `codebase-design`, `grill-me`, `technical-writing` and `commit`: support for any stage.
- `handoff`: a short pause-and-resume note when a session must stop mid-stage.
- `story`: tells a repository's story from its artifacts, as offline HTML.
- `myflow`: the workflow itself and the scripts the other skills call.

`implement` and `close` change the repository and end the workstream, so you start them, not the model. Claude Code, Cursor and Pi respect `disable-model-invocation: true` in their frontmatter, and Codex respects `agents/openai.yaml`. Kilo Code and OpenCode have no such control.

## Where artifacts live

Where artifacts go is your own configuration, in `~/.myflow/config/myflow.json`. `onboard` sets it up. There are three choices:

| Configuration | Artifacts live in | Use it when |
|---|---|---|
| Home, no remote | `~/.myflow/repositories/<host>/<owner>/<repo>/workstreams/` | You work on one machine. |
| Home, with a private remote | The same folder, pushed to a Git repository you own | You work on more than one machine, or want a backup. |
| Checkout | `<repo>/.myflow/workstreams/`, ignored by Git | Your agent can't reach your home folder, or you want artifacts beside the code. |

**Keep the remote private.** Artifacts quote code and record decisions.

To manage the store by hand, run the CLI from inside the code repository: `node <skill set folder>/skills/myflow/scripts/cli.mjs artifacts <status|sync|import|pull>`. Each command prints one JSON object.

The rules for paths, the artifact format and stage boundaries are in [the artifact and stage-boundary contract](skills/myflow/references/artifact-and-stage-boundary-contract.md).

## Change the skill set

Edit the files in your folder, then publish a revision from the Skill Sets page with a one-line summary. Until you publish, your copy shows as edited, and new revisions from others wait for you to decide.

Keep each skill's scripts, references and assets inside its own folder. A skill can refer to another skill as `../<skill>/…`, but never to a folder that isn't a skill.

MyFlow's source, tests and plugin manifests live in the MyFlow repository, not in this skill set.

## License

MIT
