import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, cp, readFile, writeFile, readdir, rm, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const fixture = resolve('tests/fixtures/story/repository');
const cli = resolve('skills/story/scripts/story.mjs');
async function corpus(t) {
  const root = await mkdtemp(join(tmpdir(), 'story-facts-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(fixture, root, { recursive: true });
  return root;
}
function facts(root) {
  const run = spawnSync(process.execPath, [cli, 'facts', '--repository-dir', root], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return [JSON.parse(run.stdout), run.stdout];
}

test('manifest-only Verify runs read review_verdict and never status', async t => {
  const [data] = facts(await corpus(t));
  assert.equal(data.schemaVersion, 'myflow-story-facts/v1');
  assert.deepEqual(data.workstreams.find(w => w.id === 'manifest-only').verifyRuns.map(r => r.verdict), ['fail', 'blocked', 'pass']);
  assert.deepEqual(data.workstreams.find(w => w.id === 'manifest-only').verifyRuns[0].findings, { p0: 0, p1: 2, p2: 1 });
});
test('journal verification and feedback are read and normalized', async t => {
  const [data] = facts(await corpus(t));
  const w = data.workstreams.find(w => w.id === 'journaled');
  assert.deepEqual(w.verifyRuns.map(r => r.verdict), ['fail', 'pass']);
  assert.equal(w.feedback.byRating.smooth, 1);
  assert.equal(w.feedback.byStage.Plan['some-friction'], 1);
  assert.equal(w.feedback.byTier.observation['some-friction'], 1);
  assert.equal(w.corrections.length, 1);
});
test('journal Verify reports pair by explicit reference or accepted validation within the same attempt and run', async t => {
  const root = await corpus(t);
  const dir = join(root, 'workstreams/journaled');
  await mkdir(join(dir, 'verify'));
  for (const name of ['first-validation.md', 'second-validation.md', 'other-validation.md']) await writeFile(join(dir, 'verify', name), '# Validation\n');
  await mkdir(join(root, 'workstreams/other/verify'), { recursive: true });
  await writeFile(join(root, 'workstreams/other/verify/foreign-validation.md'), '# Foreign\n');
  const event = (kind, at, attemptId, rest = {}) => ({ schemaVersion: 'myflow-lifecycle/v1', kind, occurredAt: `2026-10-02T12:${at}:00Z`, attemptId, ...rest });
  const ref = path => ({ path });
  const rows = [
    event('artifact.accepted', '00', 'a', { artifactRef: ref('verify/first-validation.md') }),
    event('verification.completed', '01', 'a', { verificationStatus: 'failed' }),
    event('artifact.accepted', '02', 'a', { artifactRef: ref('verify/second-validation.md') }),
    event('artifact.accepted', '03', 'b', { artifactRef: ref('verify/other-validation.md') }),
    event('verification.completed', '04', 'a', { verificationStatus: 'passed' }),
    event('verification.completed', '05', 'b', { verificationStatus: 'failed', artifactRef: ref('verify/second-validation.md') }),
    event('verification.completed', '06', 'b', { verificationStatus: 'blocked', artifactRef: ref('../other/verify/foreign-validation.md') }),
    event('verification.completed', '07', 'b', { verificationStatus: 'failed', artifactRef: ref('verify/missing-validation.md') }),
  ];
  await writeFile(join(dir, 'lifecycle/events.jsonl'), rows.map(row => JSON.stringify(row)).join('\n') + '\n');
  const runs = facts(root)[0].workstreams.find(w => w.id === 'journaled').verifyRuns;
  assert.deepEqual(runs.map(run => run.validationPath ?? null), [
    'workstreams/journaled/verify/first-validation.md', 'workstreams/journaled/verify/second-validation.md', 'workstreams/journaled/verify/other-validation.md', null, null,
  ]);
  assert.deepEqual(runs.map(run => run.verdict), ['fail', 'pass', 'fail', 'blocked', 'fail']);
  assert.ok(runs.every(run => run.path.endsWith('events.jsonl') && run.line));
});
test('manifest-journal stage conflict carries both sides with tiers', async t => {
  const [data] = facts(await corpus(t));
  const conflicts = data.workstreams.find(w => w.id === 'journaled').conflicts;
  assert.deepEqual(conflicts.find(c => c.kind === 'manifest-journal-stage').sides.map(s => [s.value, s.tier]), [['Plan','frontmatter'], ['Verify','journal']]);
  assert.ok(conflicts.some(c => c.kind === 'manifest-body-stage'));
  assert.ok(data.workstreams.find(w => w.id === 'manifest-only').conflicts.some(c => c.kind === 'omitted-verify-artifact'));
});
test('timestamps parse every known format and never use git dates', async t => {
  const root = await corpus(t);
  spawnSync('git', ['init', '-q', root]);
  spawnSync('git', ['-C', root, 'add', '.']);
  spawnSync('git', ['-C', root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'fixture'], { env: { ...process.env, GIT_AUTHOR_DATE:'2000-01-01T00:00:00Z', GIT_COMMITTER_DATE:'2000-01-01T00:00:00Z' } });
  const [data] = facts(root);
  assert.equal(data.workstreams.find(w => w.id === 'journaled').artifacts.find(a => a.kind === 'manifest').timestamp.value, '2026-10-01T12:00:00.000Z');
  assert.equal(data.workstreams.find(w => w.id === 'manifest-only').artifacts.find(a => a.kind === 'manifest').timestamp.value, '2026-10-03T00:00:00.000Z');
  assert.ok(data.readThrough.value.startsWith('2026-10-'));
});
test('unchanged corpus gives byte-identical facts', async t => {
  const root = await corpus(t);
  const [, first] = facts(root);
  const other = await mkdtemp(join(tmpdir(), 'story-facts-reordered-'));
  t.after(() => rm(other, { recursive: true, force: true }));
  await cp(fixture, other, { recursive: true });
  await rm(join(other, 'workstreams'), { recursive: true });
  await mkdir(join(other, 'workstreams'));
  for (const id of (await readdir(join(fixture, 'workstreams'))).reverse()) {
    await cp(join(fixture, 'workstreams', id), join(other, 'workstreams', id), { recursive: true });
  }
  assert.equal(facts(root)[1], first);
  assert.equal(facts(other)[1], first);
});
test('changing one artifact changes only that workstream digest and repository digest', async t => {
  const root = await corpus(t);
  const [before] = facts(root);
  const path = join(root, 'workstreams/journaled/workstream.md');
  await writeFile(path, `${await readFile(path, 'utf8')}\nNew prose.\n`);
  const [after] = facts(root);
  assert.notEqual(after.digest, before.digest);
  assert.notEqual(after.workstreams[0].digest, before.workstreams[0].digest);
  assert.equal(after.workstreams[1].digest, before.workstreams[1].digest);
});
test('legacy-only and missing files yield absent facts, not errors', async t => {
  const root = await corpus(t);
  await rm(join(root, 'workstreams/legacy-only/scope.md'));
  const [data] = facts(root);
  assert.equal(data.workstreams.find(w => w.id === 'legacy-only').generation, 'legacy-only');
  assert.equal(data.workstreams.find(w => w.id === 'legacy-only').verifyRuns.length, 0);
  assert.ok(data.legacyArtifacts.length && data.onboarding.length);
});
test('eras split on a gap of 7 days or more', async t => {
  const root = await corpus(t);
  await mkdir(join(root, 'workstreams/later'));
  await writeFile(join(root, 'workstreams/later/workstream.md'), '---\ncreated_at: 2026-10-10\n---\n# Later\n');
  const [data] = facts(root);
  assert.ok(data.eras.some(e => e.workstreams.includes('later') && !e.workstreams.includes('journaled')));
});
test('body verdict fallback, variant conflicts, and filename dates have sources', async t => {
  const root = await corpus(t);
  const path = join(root, 'workstreams/manifest-only/verify/20261003T130000Z_code-review.md');
  await writeFile(path, '---\nstatus: ready\n---\n## Verdict\n\n`blocked`\n');
  const changed = join(root, 'workstreams/manifest-only/verify/20261003T140000Z_code-review.md');
  await writeFile(changed, (await readFile(changed, 'utf8')).replace('`pass`', '`failed`'));
  const [data] = facts(root);
  const w = data.workstreams.find(x => x.id === 'manifest-only');
  assert.equal(w.verifyRuns[1].tier, 'prose');
  assert.equal(w.verifyRuns[1].timestamp.tier, 'filename');
  assert.equal(w.verifyRuns[1].timestamp.value, '2026-10-03T13:00:00.000Z');
  assert.deepEqual(w.conflicts.find(c => c.kind === 'verdict-word-variant').sides.map(s => [s.value, s.tier]), [['pass', 'frontmatter'], ['failed', 'prose']]);
  await writeFile(changed, (await readFile(changed, 'utf8')).replace('`failed`', '`passed`'));
  assert.ok(facts(root)[0].workstreams.find(x => x.id === 'manifest-only').conflicts.some(c => c.kind === 'verdict-word-variant' && c.sides[1].value === 'passed'));
});
test('skips excluded directories, binaries, oversized files and unrelated JSONL', async t => {
  const root = await corpus(t);
  const dir = join(root, 'workstreams/legacy-only');
  await mkdir(join(dir, 'evidence'));
  await writeFile(join(dir, 'evidence/private.md'), '# Secret');
  await mkdir(join(dir, 'automated-logs-1'));
  await writeFile(join(dir, 'automated-logs-1/log.md'), '# Log');
  await mkdir(join(dir, 'prototype'));
  await writeFile(join(dir, 'prototype/page.md'), '# Prototype');
  await writeFile(join(dir, 'large.md'), 'a'.repeat(512 * 1024 + 1));
  await writeFile(join(dir, 'binary.md'), Buffer.from([0, 1, 2]));
  await writeFile(join(dir, 'other.jsonl'), '{"kind":"verification.completed","verificationStatus":"failed"}\n');
  const [data] = facts(root);
  assert.deepEqual(data.workstreams.find(w => w.id === 'legacy-only').artifacts.map(a => a.path), ['workstreams/legacy-only/scope.md']);
});
test('CLI rejects malformed usage without writing facts', () => {
  const run = spawnSync(process.execPath, [cli, 'facts', '--unknown', 'x'], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.equal(run.stdout, '');
});
test('return episodes count openings while preserving transition events and feedback source counts', async t => {
  const root = await corpus(t);
  const path = join(root, 'workstreams/journaled/lifecycle/events.jsonl');
  await writeFile(path, `${await readFile(path, 'utf8')}{"schemaVersion":"myflow-lifecycle/v3","kind":"return.routed","episodeId":"ep-1","occurredAt":"2026-10-02T12:05:00Z"}\n{"schemaVersion":"myflow-lifecycle/v3","kind":"action.observed","episodeId":"ep-1","occurredAt":"2026-10-02T12:06:00Z"}\n{"schemaVersion":"myflow-lifecycle/v3","kind":"return.opened","episodeId":"ep-2","occurredAt":"2026-10-02T12:07:00Z"}\n{"schemaVersion":"myflow-lifecycle/v3","kind":"artifact.accepted","occurredAt":"2026-10-09T12:07:00Z"}\n`);
  const [data] = facts(root);
  const w = data.workstreams.find(w => w.id === 'journaled');
  assert.equal(w.returnEpisodeCount, 2);
  assert.equal(w.returns.length, 3);
  assert.equal(data.readThrough.value, '2026-10-09T12:07:00.000Z');
  assert.ok(w.feedback.counts.some(c => c.tier === 'observation'));
  assert.ok(w.feedback.counts.some(c => c.tier === 'journal'));
});
test('a dot-prefixed folder in workstreams, such as an import staging folder, is not a workstream', async t => {
  const root = await corpus(t);
  await mkdir(join(root, 'workstreams/.import-journaled-abc123/journaled/scope'), { recursive: true });
  await writeFile(join(root, 'workstreams/.import-journaled-abc123/journaled/scope/scope.md'), '# Staged\n');
  const [data] = facts(root);
  assert.ok(data.workstreams.every(w => !w.id.startsWith('.')), JSON.stringify(data.workstreams.map(w => w.id)));
});
