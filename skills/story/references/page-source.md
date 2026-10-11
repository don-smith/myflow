# Page-source contract

`story assemble` reads a JSON source (`myflow-story-page/v1`), validates narrative before writing, renders facts-derived components and copies the source into `story/src/<key>.json`. Facts are recomputed, not stored. Use `story status` to find pages needing revision. Assemble chapters before the main page so the ledger includes them; an existing chapter source or output cannot be overwritten by ordinary assembly. The one-time originating-workstream migration has been retired after the authorized pilot repairs; ordinary chapter assembly remains write-once. This is an accidental agent-overwrite guard, not a promise that existing published chapters cannot be edited.

| Field | Main | Workstream | Chapter |
|---|---|---|---|
| `schemaVersion` | `myflow-story-page/v1` | same | same |
| `kind`, `key`, `title` | `main`, `main`, title | `workstream`, workstream ID, title | `chapter`, `YYYYMMDDTHHMMSSZ_slug`, title |
| `bottomLine`, `sections` | optional | required | required |
| `lenses` | panel for every shipped and repository lens | — | — |
| `question`, `lens`, `asked`, `summary` | — | — | question, lens name, `YYYY-MM-DD`, one-line summary |
| `eraNotes`, `eras` | optional cited narrative and optional era grouping | — | — |

Each `sections` item is `{ "question": "…", "body": "…" }`. Each `lenses` value is an HTML string or `{ "body": "…" }`. `bottomLine`, `eraNotes`, section bodies, and lens panels are narrative HTML. Every one must include a citation link. The assembler checks that each narrative citation points to existing, regular (not symlinked at any path component), synced Markdown evidence (`workstreams/`, `onboarding/`, or `legacy-artifacts/`) inside the narrated repository and is relative to the **output page**, not to the source JSON. Story navigation and generated run-ledger links are separate from narrative citations; raw observations and JSONL are not valid narrative citations. For a main page at `story/index.html`, a manifest link is `../workstreams/<id>/workstream.md`; for a workstream or chapter page it is `../../workstreams/<id>/workstream.md`. A link to a Markdown artifact opens in the reader's default Markdown handler. Use a title or label for line numbers; a `.md` URL cannot target a line.

Allowed narrative tags: `p`, `ul`, `ol`, `li`, `strong`, `em`, `code`, `a`, `blockquote`, `h3`. Only `href` and `title` attributes on `a` are permitted. No scripts, styles, `--story-*` declarations, absolute/external links, schemes, query strings or HTML entities in links. Cite every factual claim, not just once per section; the per-block citation check is a minimum, not a substitute for reading evidence. If artifacts disagree, quote and cite both sides. Keep the wording no stronger than its source.

Example workstream source (replace the ID, title and claims with the actual record):

```json
{
  "schemaVersion": "myflow-story-page/v1",
  "kind": "workstream",
  "key": "example",
  "title": "Example",
  "bottomLine": "<p>The scope set a narrow goal <a href=\"../../workstreams/example/scope/20261006_goal.md\">[scope]</a>.</p>",
  "sections": [
    { "question": "What changed?", "body": "<p>The plan revised the route <a href=\"../../workstreams/example/plan/20261007_plan.md\">[plan]</a>.</p>" }
  ]
}
```

For an intentional revision (including an older workstream's chapter), first pull, compare local source and HTML with the remote: pull restores missing files but does not overwrite existing local files, and edits to existing remote files use last-push-wins. Review the changed claims and Markdown evidence, search inbound links across the story to the chapter and its headings/anchors, retain or update those anchors and navigation, then check all affected links after rendering. Ordinary assemble cannot overwrite: use a one-off checked migration that verifies the current source/HTML, removes only the intended local pair and its one ledger entry, assembles the revised source, and checks the resulting pair and unique ledger entry before sync. Git history in the private artifact store retains published versions. For intentional supersession/removal, update the main ledger and all incoming links, validate remaining Markdown citations and links, then remove the local pair. In one `artifacts sync` invocation, pass a separate `--path` for the updated `story/index.html`, its `story/src/main.json` source, `story/state.json`, both deleted chapter paths (`story/chapters/<key>.html` and `story/src/<key>.json`), and **every changed inbound HTML page and its source** (`story/workstreams/<id>.html` with `story/src/<id>.json`, or another affected story page pair). Check the sync receipt and remote links and ledger together; do not omit an inbound page that was updated locally. A whole-story sync deliberately refuses a missing remote chapter. Do not use path-scoped deletion to work around an unreconciled stale home.

For a chapter, add `question`, `lens`, `asked`, and `summary`, and choose a unique timestamped key. For a main page, use `kind: "main"`, `key: "main"`, and three named panels (`investment-priority`, `friction-rework`, `decisions-reversals`), plus panels for any repository lenses. A repository file under `story/lenses/<name>.md` with `name`, `title`, and the same four sections as a shipped lens adds or overrides that panel without code changes.
