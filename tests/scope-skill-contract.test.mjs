import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(path, "utf8");

/** The leading `---` block's flat `key: value` pairs, comments dropped. */
const parseFrontmatter = (document) => {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(document)[1];
  const entries = block
    .split("\n")
    .map((line) => /^([A-Za-z0-9_-]+):\s?(.*?)(?:\s+#.*)?$/.exec(line))
    .filter(Boolean)
    .map(([, key, value]) => [key, value.replace(/^"(.*)"$/, "$1")]);
  return { keys: entries.map(([key]) => key), values: Object.fromEntries(entries) };
};
const CONTRACT = "skills/myflow/references/artifact-and-stage-boundary-contract.md";
// A phrase only the read rule uses. The rule is stated once, in the contract; skills point to it.
const READ_RULE = "whose frontmatter has `workstream: <id>`";

const occurrences = (text, phrase) => text.split(phrase).length - 1;
const headings = (document) => [...document.matchAll(/^#{2,3} (.+)$/gm)].map((match) => match[1]);

test("the contract states the alignment-reference read rule once", async () => {
  const contract = await read(CONTRACT);
  assert.equal(occurrences(contract, "### Alignment document reference"), 1);
  assert.equal(occurrences(contract, READ_RULE), 1);

  const rule = contract.slice(contract.indexOf("### Alignment document reference"));
  const section = rule.slice(0, rule.indexOf("\n## ", 1) === -1 ? undefined : rule.indexOf("\n## ", 1));
  assert.match(section, /`alignment_document`/);
  assert.match(section, /`cloudless:\/\/` document link[^\n]*`cloudless` skill[^\n]*Workspace the repository map names/);
  assert.match(section, /file path[^\n]*read[^\n]*as a file/);
  assert.match(section, /When `alignment_document` is absent, empty or `none`[^\n]*`scope\/`/);
  assert.match(section, /file path[^\n]*absolute or relative to the repository root/);
  assert.match(section, /while `ui_mockup` is empty or `none`/);
  assert.match(section, /cannot be read[^\n]*stop[^\n]*nam[^\n]*reference/i);
  assert.match(section, /later digest mismatch is not an error/i);
});

test("Scope points to the read rule without restating it", async () => {
  const scope = await read("skills/scope/SKILL.md");
  assert.match(scope, /`\.\.\/myflow\/references\/artifact-and-stage-boundary-contract\.md`/);
  assert.match(scope, /alignment document reference/i);
  assert.equal(occurrences(scope, READ_RULE), 0);
});

test("the shared alignment document holds only the shared sections and four frontmatter keys", async () => {
  const shared = await read("skills/scope/templates/alignment-document.md");
  assert.deepEqual(parseFrontmatter(shared).keys, ["workstream", "ticket", "ui_changes", "ui_mockup"]);
  assert.match(shared, /^ui_changes: no # yes \| no$/m);
  assert.deepEqual(headings(shared), [
    "Intent and Beneficiary",
    "Desired Outcome",
    "Non-Goals",
    "Acceptance Criteria",
    "Must",
    "Should",
    "Explicitly deferred",
    "Appetite",
    "Links",
  ]);
  assert.match(shared, /^- \[ \] M1 — /m);
  assert.match(shared, /^- \[ \] S1 — /m);
  assert.match(shared, /^- \[ \] \{Wanted later[^\n]*\} — \{ticket reference, or `none yet`\}$/m);
  assert.match(shared, /\[Ticket\]\(\{ticket link\}\)/);
  assert.match(shared, /\[UI mock-up\]\(\{mock-up link\}\)/);
  assert.match(shared, /inline links only/i);
  assert.match(shared, /human-readable title/i);
  assert.match(shared, /no timestamp in the file name/i);
  for (const agentFacing of [/Classification and Risk/, /Selected Specialists/, /Context Checkpoint/, /Rehydration/, /decision:/]) {
    assert.doesNotMatch(shared, agentFacing);
  }
});

test("the Scope record links the shared document and keeps the agent-facing sections", async () => {
  const record = await read("skills/scope/templates/alignment.md");
  const frontmatter = parseFrontmatter(record);
  assert.equal(frontmatter.values.kind, "myflow-alignment");
  assert.ok(frontmatter.keys.includes("alignment_document"));
  assert.match(record, /^- Accepted shared document: `\{Cloudless document version \| file SHA-256\}` at `\{iso_timestamp\}`$/m);
  assert.match(record, /no external shared document[^\n]*shared sections[^\n]*stay in this record/i);
  for (const heading of [
    "Classification and Risk",
    "Selected Workflow Depth",
    "Selected Specialists",
    "Decisions",
    "Open Questions and Blockers",
    "Suggested Next Action",
    "Context Checkpoint",
    "Rehydration Manifest",
  ]) {
    assert.ok(headings(record).includes(heading), `Scope record keeps ${heading}`);
  }
});

test("the workstream manifest records the ticket and the alignment document", async () => {
  const workstream = await read("skills/myflow/templates/workstream.md");
  const { keys } = parseFrontmatter(workstream);
  assert.ok(keys.includes("ticket"));
  assert.ok(keys.includes("alignment_document"));
  assert.match(workstream, /^ticket: [^\n]*# [^\n]*cloudless:\/\/[^\n]*none/m);
  assert.match(workstream, /^alignment_document: [^\n]*# [^\n]*cloudless:\/\/[^\n]*file path/m);
});

test("Scope warns when no tracker is mapped", async () => {
  const scope = await read("skills/scope/SKILL.md");
  const readContext = scope.slice(scope.indexOf("## 1. Read repository context"), scope.indexOf("## 2. Frame the request"));
  assert.match(readContext, /`Tracker`[^\n]*`none` or missing[^\n]*prominent warning/);
  assert.match(readContext, /won't be tracked/);
  assert.match(readContext, /Verify will ask for approval before keeping them only in its report/);
});

test("Scope asks for an existing alignment document, a ticket and whether the work changes UI", async () => {
  const scope = await read("skills/scope/SKILL.md");
  const frame = scope.slice(scope.indexOf("## 2. Frame the request"), scope.indexOf("## 3. Establish"));
  assert.match(frame, /alignment document already exists[^\n]*`cloudless:\/\/`[^\n]*mapped file path/);
  assert.match(frame, /implements a ticket/);
  assert.match(frame, /changes UI[^\n]*`ui_changes`/);
});

test("Scope writes the shared document, the Scope record and the manifest references", async () => {
  const scope = await read("skills/scope/SKILL.md");
  const write = scope.slice(scope.indexOf("## 6. Write durable state"), scope.indexOf("## Stage boundary"));
  assert.match(write, /`templates\/alignment-document\.md`/);
  assert.match(write, /`templates\/alignment\.md`/);
  assert.match(write, /adopt/i);
  assert.match(write, /alignment-document home[^\n]*`cloudless` skill[^\n]*Collection[^\n]*mapped folder/);
  assert.match(write, /no alignment home[^\n]*`none`[^\n]*shared sections in the Scope record[^\n]*say so/i);
  assert.match(write, /Always write the Scope record/);
  assert.match(write, /Accepted shared document/);
  assert.match(write, /`alignment_document` and `ticket` in `workstream\.md`/);
  assert.match(write, /The shared alignment document must include:[^\n]*intent[^\n]*Must, Should, and Explicitly deferred tiers[^\n]*ticket[^\n]*mock-up/);
  assert.match(write, /The Scope record must include:[^\n]*`alignment_document`[^\n]*accepted version[^\n]*risk/);
});

test("Scope records UI changes and offers a mock-up when the work changes UI", async () => {
  const scope = await read("skills/scope/SKILL.md");
  assert.match(scope, /`ui_changes: yes`[^\n]*existing mock-up link[^\n]*offer to create one through the `cloudless` skill/);
  assert.match(scope, /Exhibits Draft[^\n]*publish[^\n]*Port is enabled[^\n]*Exhibits UI/);
  assert.match(scope, /Plan won't hand off to Implement while `ui_changes: yes` and no mock-up is linked/);
});

test("Scope's accept usage names the Scope record with its stage and activity", async () => {
  const scope = await read("skills/scope/SKILL.md");
  assert.match(
    scope,
    /`accept --stage Scope --activity scope --artifact scope\/<record>\.md --workstream <workstream-id> --repository-root <git-root>`/,
  );
  assert.match(scope, /workstream-relative path/);
  assert.doesNotMatch(scope, /syncs the workstream/);
});

test("Scope names the Scope record or the shared alignment document, never an ambiguous alignment artifact", async () => {
  const scope = await read("skills/scope/SKILL.md");
  const body = scope.slice(scope.indexOf("\n---\n", 4));
  assert.doesNotMatch(body, /alignment artifact/i);
  assert.match(
    scope,
    /record the finding and affected criteria in the shared alignment document, or in the Scope record when there is none, and in the manifest/,
  );
});

test("Scope starts from the mapped project context and reads only what the work touches", async () => {
  const scope = await read("skills/scope/SKILL.md");
  const readContext = scope.slice(scope.indexOf("## 1. Read repository context"), scope.indexOf("## 2. Frame the request"));
  assert.match(readContext, /\*\*Project context\*\* start page[^\n]*only the requirements, terms, and decisions/);
  assert.match(readContext, /map names none, skip/);
  assert.match(await read("skills/onboard/templates/repository-map.md"), /^- Project context: /m);
  assert.match(await read("skills/scope/templates/alignment.md"), /^## Project Context$/m);
});

test("a brief shared by several tickets is the alignment document, with this workstream's criteria in the Scope record", async () => {
  const scope = await read("skills/scope/SKILL.md");
  assert.match(scope, /\*\*Use the brief\*\*[^\n]*create no second document[^\n]*criteria in the Scope record/);
  assert.match(await read(CONTRACT), /\*\*brief\*\* that several tickets share[^\n]*tiers and IDs from the Scope record/);
  assert.match(await read(CONTRACT), /Scope record when there is none or it is a brief, also carries `ticket`, `ui_changes` and `ui_mockup`/);
  assert.match(await read("skills/plan/SKILL.md"), /document is a brief, read both from the Scope record/);
  assert.match(await read("skills/verify/SKILL.md"), /document is a brief, compare the Scope record's Must criteria instead/);
});
