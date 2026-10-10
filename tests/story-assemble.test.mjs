import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, mkdir, readFile, writeFile, rm, stat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';

const fixture = resolve('tests/fixtures/story/repository');
const cli = resolve('skills/story/scripts/story.mjs');
const lenses = ['investment-priority', 'friction-rework', 'decisions-reversals'];
async function setup(t, identity = 'github.com/don-smith/myflow') {
  const root = await mkdtemp(join(tmpdir(), 'story-assemble-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const repository = join(root, 'repositories', identity);
  await mkdir(repository, { recursive: true });
  await cp(fixture, repository, { recursive: true });
  const story = join(repository, 'story');
  await mkdir(story, { recursive: true });
  const src = join(root, 'page.json');
  const args = ['--repository-dir', repository, '--store-root', root];
  function run(command, ...rest) { return spawnSync(process.execPath, [cli, command, ...rest, ...args], { encoding: 'utf8' }); }
  async function assemble(source) {
    await writeFile(src, JSON.stringify(source));
    return run('assemble', '--src', src);
  }
  const workstream = JSON.parse(await readFile(resolve('tests/fixtures/story/pages/workstream.json'), 'utf8'));
  const main = JSON.parse(await readFile(resolve('tests/fixtures/story/pages/main.json'), 'utf8'));
  const section = workstream.sections[0];
  return { root, repository, story, run, assemble, src, section, workstream, main };
}
const ok = result => assert.equal(result.status, 0, `${result.stderr}\n${result.stdout}`);

test('rejects an uncited section, a missing link target, an external link, a disallowed tag, and a --story-* declaration', async t => {
  const x = await setup(t);
  for (const body of ['<p>No citation.</p>', '<p><a href="../missing.md">missing</a></p>', '<p><a href="https://example.com">offsite</a></p>', '<img src="x"> <a href="../../workstreams/journaled/workstream.md">citation</a>', '<style>--story-background: red</style><a href="../../workstreams/journaled/workstream.md">citation</a>', '<p style="--story-text:red"><a href="../../workstreams/journaled/workstream.md">citation</a></p>']) {
    const result = await x.assemble({ ...x.workstream, sections: [{ question: 'Why?', body }] });
    assert.notEqual(result.status, 0, body);
    await assert.rejects(stat(join(x.story, 'state.json')));
  }
  assert.notEqual((await x.assemble({ ...x.workstream, '--story-background': 'red' })).status, 0);
  await assert.rejects(stat(join(x.story, 'state.json')));
});
test('chapters are written once; a second assemble of the same chapter fails', async t => {
  const x = await setup(t);
  const chapter = { ...x.workstream, kind: 'chapter', key: '20261006T120000Z_turn', question: 'What changed?', lens: 'friction-rework', asked: '2026-10-06', summary: 'A change', readThrough: '2026-10-06', title: 'A turn' };
  chapter.sections = [{ question: 'Evidence?', body: '<p><a href="../../workstreams/journaled/workstream.md">record</a></p>' }];
  ok(await x.assemble(chapter));
  const html = await readFile(join(x.story, 'chapters', `${chapter.key}.html`), 'utf8');
  assert.notEqual((await x.assemble(chapter)).status, 0);
  assert.equal(await readFile(join(x.story, 'chapters', `${chapter.key}.html`), 'utf8'), html);
  const state = JSON.parse(await readFile(join(x.story, 'state.json'), 'utf8'));
  assert.equal(state.chapters[0].question, 'What changed?');
});
test('assembled pages inline CSS, load no external resource, and declare no --story-* property', async t => {
  const x = await setup(t);
  ok(await x.assemble(x.workstream));
  const html = await readFile(join(x.story, 'workstreams/journaled.html'), 'utf8');
  assert.match(html, /<style>/);
  assert.match(html, /var\(--story-background,/);
  assert.match(html, /\.briefing, \.chapter \{ max-width: var\(--measure\)/);
  assert.doesNotMatch(html, /--story-[\w-]+\s*:/);
  assert.doesNotMatch(html, /<link\b|<script\s+src=|@import/i);
});
test('every page links back to the corpus index at the right depth for host and local identities', async t => {
  for (const [identity, depth] of [['github.com/don-smith/myflow', 4], ['local/abc123', 3]]) {
    const x = await setup(t, identity);
    ok(await x.assemble(x.workstream));
    const html = await readFile(join(x.story, 'workstreams/journaled.html'), 'utf8');
    assert.match(html, new RegExp(`href="${'../'.repeat(depth + 1)}index.html"`));
  }
});
test('run ledger appears only for repeated Verify runs or returns', async t => {
  const x = await setup(t);
  ok(await x.assemble({ ...x.workstream, key: 'legacy-only', title: 'Legacy', bottomLine: '<p><a href="../../workstreams/legacy-only/scope.md">scope</a></p>', sections: [{ question: 'What?', body: '<p><a href="../../workstreams/legacy-only/scope.md">scope</a></p>' }] }));
  assert.doesNotMatch(await readFile(join(x.story, 'workstreams/legacy-only.html'), 'utf8'), /Run by run/);
  ok(await x.assemble(x.workstream));
  assert.match(await readFile(join(x.story, 'workstreams/journaled.html'), 'utf8'), /Run by run/);
});
test('status reports exactly the edited workstream page and the main page after one artifact changes', async t => {
  const x = await setup(t);
  for (const w of ['journaled', 'legacy-only', 'manifest-only']) {
    const source = { ...x.workstream, key: w, title: w, bottomLine: `<p><a href="../../workstreams/${w}/${w === 'legacy-only' ? 'scope.md' : 'workstream.md'}">artifact</a></p>`, sections: [] };
    ok(await x.assemble(source));
  }
  ok(await x.assemble(x.main));
  assert.deepEqual(JSON.parse(x.run('status').stdout).stalePages, []);
  assert.deepEqual(JSON.parse(x.run('status').stdout).missingWorkstreamPages, []);
  const artifact = join(x.repository, 'workstreams/journaled/workstream.md');
  await writeFile(artifact, `${await readFile(artifact, 'utf8')}\nChange.\n`);
  assert.deepEqual(JSON.parse(x.run('status').stdout).stalePages, ['story/index.html', 'story/workstreams/journaled.html']);
  assert.deepEqual(JSON.parse(x.run('status').stdout).missingWorkstreamPages, []);
});
test('status distinguishes never narrated and missing workstream pages', async t => {
  const x = await setup(t);
  assert.equal(JSON.parse(x.run('status').stdout).neverNarrated, true);
  ok(await x.assemble(x.main));
  const status = JSON.parse(x.run('status').stdout);
  assert.equal(status.neverNarrated, false);
  assert.deepEqual(status.missingWorkstreamPages, ['story/workstreams/journaled.html', 'story/workstreams/legacy-only.html', 'story/workstreams/manifest-only.html']);
});
test('a chapter updates the ledger and makes only the main page stale', async t => {
  const x = await setup(t);
  for (const w of ['journaled', 'legacy-only', 'manifest-only']) ok(await x.assemble({ ...x.workstream, key: w, sections: [] }));
  ok(await x.assemble(x.main));
  const chapter = { ...x.workstream, kind: 'chapter', key: '20261006T120000Z_turn', title: 'Turn', question: 'Why?', lens: 'friction-rework', asked: '2026-10-06', summary: 'A turn', sections: [] };
  ok(await x.assemble(chapter));
  assert.deepEqual(JSON.parse(x.run('status').stdout).stalePages, ['story/index.html']);
  ok(await x.assemble(x.main));
  const html = await readFile(join(x.story, 'index.html'), 'utf8');
  assert.match(html, /chapters\/20261006T120000Z_turn\.html/);
  assert.deepEqual(JSON.parse(x.run('status').stdout).stalePages, []);
});
test('a repository lens file adds a tab and makes the main page stale until narrated', async t => {
  const x = await setup(t);
  for (const w of ['journaled', 'legacy-only', 'manifest-only']) ok(await x.assemble({ ...x.workstream, key: w, sections: [] }));
  ok(await x.assemble(x.main));
  await mkdir(join(x.story, 'lenses'));
  await writeFile(join(x.story, 'lenses/new-view.md'), '---\nname: new-view\ntitle: New view\n---\n');
  const status = JSON.parse(x.run('status').stdout);
  assert.deepEqual(status.missingLenses, ['new-view']);
  assert.deepEqual(status.stalePages, ['story/index.html']);
  ok(await x.assemble({ ...x.main, lenses: { ...x.main.lenses, 'new-view': '<p><a href="../workstreams/journaled/workstream.md">Evidence</a></p>' } }));
  assert.match(await readFile(join(x.story, 'index.html'), 'utf8'), /id="lens-new-view"/);
});
test('Friction shows linked stage attempts distinct from Verify runs and labels missing journals', async t => {
  const x = await setup(t);
  const journal = join(x.repository, 'workstreams/journaled/lifecycle/events.jsonl');
  await writeFile(journal, [
    { schemaVersion: 'myflow-lifecycle/v1', kind: 'stage.entered', canonicalStage: 'Implement', attemptOrdinal: 1, occurredAt: '2026-10-01T12:00:00Z' },
    { schemaVersion: 'myflow-lifecycle/v1', kind: 'stage.entered', canonicalStage: 'Implement', attemptOrdinal: 2, occurredAt: '2026-10-02T12:00:00Z' },
    { schemaVersion: 'myflow-lifecycle/v1', kind: 'verification.completed', verificationStatus: 'passed', occurredAt: '2026-10-03T12:00:00Z' },
  ].map(event => JSON.stringify(event)).join('\n') + '\n');
  for (const w of ['journaled', 'legacy-only', 'manifest-only']) ok(await x.assemble({ ...x.workstream, key: w, sections: [] }));
  ok(await x.assemble({ ...x.workstream, kind: 'chapter', key: '20261006T120000Z_attempts', title: 'Attempts', question: 'Why?', lens: 'friction-rework', asked: '2026-10-06', summary: 'Attempts', sections: [] }));
  ok(await x.assemble(x.main));
  ok(spawnSync(process.execPath, [cli, 'index', '--store-root', x.root], { encoding: 'utf8' }));
  const html = await readFile(join(x.story, 'index.html'), 'utf8');
  assert.match(html, /<th>Verify runs<\/th><th>Attempts<\/th><th>Returns<\/th>.*<th>Feedback ratings<\/th>/);
  const row = html.match(/<tr><th><a[^>]*>Journal example<\/a><\/th>(.*?)<\/tr>/)?.[1];
  assert.ok(row);
  assert.equal((row.match(/class="chip pass"/g) ?? []).length, 1, 'one Verify run');
  assert.match(row, /Implement 1.*Implement 2/);
  const attemptsCell = row.match(/<td>(.*?)<\/td><td>(.*?)<\/td>/)?.[2];
  assert.equal((attemptsCell.match(/journal journal-only/g) ?? []).length, 2);
  assert.doesNotMatch(html, /href="[^"]*\.jsonl"/);
  assert.match(html, /<th><a[^>]*>Manifest example<\/a><\/th>.*?attempts unavailable \(no journal\)/);
  assert.match(html, /<th><a[^>]*>legacy-only<\/a><\/th>.*?attempts unavailable \(no journal\)/);
  for (const href of html.matchAll(/href="([^"#]+)"/g)) {
    if (/^[a-z]+:/i.test(href[1])) continue;
    await stat(resolve(x.story, href[1]));
  }
});
test('journal-only outcomes are labelled, accepted Markdown reports are linked across all views', async t => {
  const x = await setup(t);
  const dir = join(x.repository, 'workstreams/journaled');
  await mkdir(join(dir, 'verify'));
  await writeFile(join(dir, 'verify/run-validation.md'), '# Report\n');
  const events = [
    { kind: 'artifact.accepted', attemptId: 'a', artifactRef: { path: 'verify/run-validation.md' } },
    { kind: 'verification.completed', attemptId: 'a', verificationStatus: 'failed' },
    { kind: 'verification.completed', attemptId: 'a', verificationStatus: 'passed' },
    { kind: 'return.opened', episodeId: 'ep', actualFinding: 'Returned for review' },
  ].map((e, i) => JSON.stringify({ schemaVersion: 'myflow-lifecycle/v1', occurredAt: `2026-10-02T12:0${i}:00Z`, ...e })).join('\n');
  await writeFile(join(dir, 'lifecycle/events.jsonl'), events + '\n');
  ok(await x.assemble(x.workstream));
  ok(await x.assemble(x.main));
  for (const path of ['workstreams/journaled.html', 'index.html']) {
    const html = await readFile(join(x.story, path), 'utf8');
    assert.match(html, /href="[^\"]*journaled\/verify\/run-validation\.md"/);
    assert.match(html, /journal-only/);
    assert.doesNotMatch(html, /href="[^"]*\.jsonl"/);
  }
  assert.match(await readFile(join(x.story, 'workstreams/journaled.html'), 'utf8'), /Returned for review/);
});
test('main uses dated swimlanes, one workstream route per lane and semantic switchable tabs', async t => {
  const x = await setup(t);
  ok(await x.assemble(x.main));
  const html = await readFile(join(x.story, 'index.html'), 'utf8');
  assert.match(html, /class="map-axis"/);
  assert.match(html, /class="map-track"/);
  assert.match(html, /style="left:[\d.]+%;/);
  assert.equal((html.match(/href="workstreams\/journaled\.html"/g) ?? []).length, 2, 'map and Friction table, no second sidebar list');
  assert.doesNotMatch(html, /<h2>Workstreams<\/h2>/);
  assert.match(html, /role="tablist"/);
  assert.equal((html.match(/<button type="button" role="tab"/g) ?? []).length, 3);
  assert.match(html, /addEventListener\('click'/);
  assert.match(html, /addEventListener\('keydown'/);
  assert.match(html, /text-decoration: none/);
});
test('tab controls switch on clicks and arrows even when hashchange is not dispatched', async t => {
  const x = await setup(t);
  ok(await x.assemble(x.main));
  const html = await readFile(join(x.story, 'index.html'), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  const handlers = {};
  const buttons = lenses.map(id => ({ dataset: { lens: `lens-${id}` }, listeners: {}, setAttribute(name, value) { this[name] = value; }, addEventListener(name, callback) { this.listeners[name] = callback; }, focus() { this.focused = true; } }));
  const panels = lenses.map(id => ({ id: `lens-${id}` }));
  const location = { hash: '#lens-investment-priority' };
  runInNewContext(script, { document: { querySelector: () => ({ querySelectorAll: () => buttons }), querySelectorAll: () => panels }, location, addEventListener: (name, cb) => { handlers[name] = cb; } });
  assert.equal(panels.find(p => p.id === location.hash.slice(1)).hidden, false);
  buttons[1].listeners.click();
  assert.equal(panels[1].hidden, false);
  assert.equal(buttons[1]['aria-selected'], 'true');
  assert.equal(location.hash, 'lens-friction-rework');
  buttons[1].listeners.keydown({ key: 'ArrowRight', preventDefault() {} });
  assert.equal(panels[2].hidden, false);
  assert.equal(buttons[2].focused, true);
  location.hash = '#lens-investment-priority'; handlers.hashchange();
  assert.equal(panels[0].hidden, false);
});
test('Friction table shows ratings beside Verify runs and corrections', async t => {
  const x = await setup(t);
  ok(await x.assemble(x.main));
  const html = await readFile(join(x.story, 'index.html'), 'utf8');
  assert.match(html, /Friction &amp; rework/);
  assert.match(html, /some-friction/);
  assert.match(html, /Corrections/);
  assert.match(html, /Verify runs/);
});
test('index lists each narrated repository and tells no story', async t => {
  const x = await setup(t);
  ok(await x.assemble(x.main));
  // Same store root, separate narrated identity.
  const second = join(x.root, 'repositories/local/abcdef/story');
  await mkdir(second, { recursive: true });
  await cp(join(x.story, 'state.json'), join(second, 'state.json'));
  await cp(join(x.story, 'index.html'), join(second, 'index.html'));
  ok(spawnSync(process.execPath, [cli, 'index', '--store-root', x.root], { encoding: 'utf8' }));
  const html = await readFile(join(x.root, 'repositories/index.html'), 'utf8');
  assert.match(html, /github.com\/don-smith\/myflow/);
  assert.match(html, /local\/abcdef/);
  assert.doesNotMatch(html, /Verify runs|Friction &amp; rework|journaled|A repository/);
  assert.match(html, /href="github.com\/don-smith\/myflow\/story\/index.html"/);
});
test('narrative citations require synced repository Markdown, not store config, observations or JSONL', async t => {
  const x = await setup(t);
  await mkdir(join(x.root, 'config'), { recursive: true });
  await writeFile(join(x.root, 'config/private.md'), 'private');
  await mkdir(join(x.repository, 'observations'), { recursive: true });
  await writeFile(join(x.repository, 'observations/private.md'), 'private');
  for (const href of ['../../../../config/private.md', '../../observations/private.md', '../../workstreams/journaled/lifecycle/events.jsonl', '../../workstreams/journaled/workstream.md']) {
    const result = await x.assemble({ ...x.workstream, bottomLine: `<p><a href="${href}">record</a></p>` });
    if (href.endsWith('/workstream.md')) ok(result); else assert.notEqual(result.status, 0, href);
  }
});
test('symlinked Markdown evidence or an ancestor is not a syncable citation', async t => {
  const x = await setup(t);
  const workstreams = join(x.repository, 'workstreams');
  await symlink('journaled/workstream.md', join(workstreams, 'linked.md'));
  await symlink('journaled', join(workstreams, 'linked-directory'));
  for (const href of ['../../workstreams/linked.md', '../../workstreams/linked-directory/workstream.md']) {
    const result = await x.assemble({ ...x.workstream, bottomLine: `<p><a href="${href}">evidence</a></p>` });
    assert.notEqual(result.status, 0, href);
    await assert.rejects(stat(join(x.story, 'state.json')));
  }
  ok(await x.assemble(x.workstream));
});
test('repository evidence and effective lens edits stale only main', async t => {
  const x = await setup(t);
  for (const w of ['journaled', 'legacy-only', 'manifest-only']) ok(await x.assemble({ ...x.workstream, key: w, sections: [] }));
  ok(await x.assemble(x.main));
  for (const file of ['legacy-artifacts/reports/report-2026-09-20.md', 'onboarding/runs/2026-09-21_run.md']) {
    const path = join(x.repository, file);
    await writeFile(path, `${await readFile(path, 'utf8')}\nUpdated.\n`);
    assert.deepEqual(JSON.parse(x.run('status').stdout).stalePages, ['story/index.html']);
    ok(await x.assemble(x.main));
  }
  await mkdir(join(x.story, 'lenses'));
  const lens = join(x.story, 'lenses/friction-rework.md');
  await writeFile(lens, '# Override\n');
  assert.deepEqual(JSON.parse(x.run('status').stdout).stalePages, ['story/index.html']);
  ok(await x.assemble(x.main));
  await writeFile(lens, '# Revised override\n');
  assert.deepEqual(JSON.parse(x.run('status').stdout).stalePages, ['story/index.html']);
  ok(await x.assemble(x.main));
  assert.deepEqual(JSON.parse(x.run('status').stdout).stalePages, []);
});
test('Friction ratings link synced feedback and label local observations', async t => {
  const x = await setup(t);
  ok(await x.assemble(x.main));
  const html = await readFile(join(x.story, 'index.html'), 'utf8');
  assert.match(html, /some-friction 1.*unavailable remotely/);
  assert.match(html, /smooth 1 <span class="journal-only">journal-only<\/span>/);
});
test('ordinary chapter assembly cannot replace an existing or completed-workstream chapter; retired repair cannot authorize overwrite', async t => {
  const x = await setup(t);
  const chapter = { ...x.workstream, kind: 'chapter', key: '20261006T231701Z_september-pressure', question: 'Why?', lens: 'friction-rework', asked: '2026-10-06', summary: 'A navigation label' };
  ok(await x.assemble(chapter));
  assert.notEqual((await x.assemble(chapter)).status, 0);
  const repair = resolve('skills/story/scripts/repair-current-chapters.mjs');
  assert.notEqual(spawnSync(process.execPath, [repair, x.src, x.repository, x.root], { encoding: 'utf8' }).status, 0);
  const state = JSON.parse(await readFile(join(x.story, 'state.json'), 'utf8'));
  assert.equal(state.chapters.filter(c => c.key === chapter.key).length, 1);
  assert.notEqual(spawnSync(process.execPath, [repair, x.src, x.repository.replace('myflow', 'other'), x.root], { encoding: 'utf8' }).status, 0);
});
test('a stale original local chapter cannot replay a retired migration after remote correction', async t => {
  const x = await setup(t);
  const chapter = { ...x.workstream, kind: 'chapter', key: '20261006T231701Z_september-pressure', question: 'Why?', lens: 'friction-rework', asked: '2026-10-06', summary: 'A navigation label' };
  ok(await x.assemble(chapter));
  const before = await readFile(join(x.story, 'chapters', `${chapter.key}.html`));
  const remote = join(x.root, 'remote-corrected');
  await mkdir(remote);
  await writeFile(join(remote, `${chapter.key}.html`), 'remote corrected chapter');
  const repair = resolve('skills/story/scripts/repair-current-chapters.mjs');
  await assert.rejects(stat(repair), { code: 'ENOENT' });
  assert.notEqual(spawnSync(process.execPath, [repair, x.src, x.repository, x.root], { encoding: 'utf8' }).status, 0);
  assert.notEqual((await x.assemble(chapter)).status, 0);
  assert.deepEqual(await readFile(join(x.story, 'chapters', `${chapter.key}.html`)), before);
  assert.equal(await readFile(join(remote, `${chapter.key}.html`), 'utf8'), 'remote corrected chapter');
});
