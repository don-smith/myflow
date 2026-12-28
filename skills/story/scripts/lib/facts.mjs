import { readdir, readFile, stat } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { digest, sha256 } from './digest.mjs';

const MAX_READ = 512 * 1024;
const EXCLUDED = /^(?:evidence|prototype|automated-logs[^/]*)$/i;
const VALID_VERDICTS = new Set(['pass', 'fail', 'blocked']);
const EVENT_KINDS = new Set(['stage.entered', 'stage.completed', 'activity.entered', 'activity.completed', 'verification.completed', 'workstream.closed']);
const iso = value => {
  if (typeof value !== 'string') return null;
  let text = value.trim().replace(/^['"]|['"]$/g, '');
  if (/^\d{8}T\d{6}Z$/.test(text)) text = text.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z');
  if (/^\d{4}-\d{2}-\d{2}T\d{6}[+-]\d{4}$/.test(text)) text = text.replace(/T(\d{2})(\d{2})(\d{2})([+-]\d{2})(\d{2})$/, 'T$1:$2:$3$4:$5');
  if (/^\d{4}-\d{2}-\d{2}_\d{6}$/.test(text)) text = text.replace(/_(\d{2})(\d{2})(\d{2})$/, 'T$1:$2:$3Z');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z$/.test(text)) text = text.replace(/T(\d{2})-(\d{2})-(\d{2})Z$/, 'T$1:$2:$3Z');
  if (!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(text)) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};
const fact = (value, tier, path, line) => value == null ? null : { value, tier, path, ...(line ? { line } : {}) };
const filenameDate = name => {
  const prefix = name.match(/(?:^|[^\d])(\d{8}T\d{6}Z|\d{4}-\d{2}-\d{2}(?:T\d{2}-\d{2}-\d{2}Z|_\d{6})?)/)?.[1];
  return iso(prefix);
};
const lines = text => text.split(/\r?\n/);
function frontmatter(text) {
  const result = {};
  const rows = lines(text);
  if (rows[0]?.trim() !== '---') return result;
  const end = rows.indexOf('---', 1);
  if (end < 0) return result;
  for (let i = 1; i < end; i++) {
    const match = rows[i].match(/^([\w-]+):\s*(.*?)\s*$/);
    if (match) result[match[1]] = { value: match[2].replace(/^['"]|['"]$/g, ''), line: i + 1 };
  }
  return result;
}
const timestamp = (meta, name, path) => fact(iso(meta.created_at?.value ?? meta.date?.value ?? ''), 'frontmatter', path, meta.created_at?.line ?? meta.date?.line) ?? fact(filenameDate(name), 'filename', path);
function verdict(value) {
  const normalized = ({ passed: 'pass', failed: 'fail' })[value?.toLowerCase()] ?? value?.toLowerCase();
  return VALID_VERDICTS.has(normalized) ? normalized : null;
}
async function safeRead(root, path) {
  try {
    const file = join(root, ...path.split('/'));
    const info = await stat(file);
    if (!info.isFile() || info.size > MAX_READ) return null;
    const bytes = await readFile(file);
    if (bytes.includes(0)) return null;
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch { return null; }
}
async function files(root, base) {
  const result = [];
  async function visit(dir) {
    let entries;
    try { entries = await readdir(join(root, ...dir.split('/')), { withFileTypes: true }); } catch { return; }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
      if (EXCLUDED.test(entry.name) || entry.name.startsWith('.')) continue;
      const path = posix.join(dir, entry.name);
      if (entry.isDirectory()) await visit(path);
      else if (entry.isFile() && entry.name.endsWith('.md')) result.push(path);
    }
  }
  await visit(base);
  return result.sort();
}
function artifact(path, text) {
  const meta = frontmatter(text);
  const name = posix.basename(path);
  const kind = name === 'workstream.md' ? 'manifest' : path.split('/').at(-2) ?? 'legacy';
  return { path, kind, timestamp: timestamp(meta, name, path), tier: 'prose', sha256: sha256(text) };
}
async function journal(root, id) {
  const path = `workstreams/${id}/lifecycle/events.jsonl`;
  const text = await safeRead(root, path);
  if (text === null) return [];
  const result = [];
  for (const [index, row] of lines(text).entries()) {
    try {
      const event = JSON.parse(row);
      if (!/^myflow-lifecycle\/v[123]$/.test(event.schemaVersion) || !event.kind) continue;
      const at = fact(iso(event.occurredAt), 'journal', path, index + 1);
      if (at) result.push({ ...event, at, path, line: index + 1 });
    } catch { /* Tolerate truncated and malformed rows. */ }
  }
  return result;
}
async function feedback(root, id) {
  const records = new Map();
  for (const [path, tier] of [[`workstreams/${id}/feedback/events.jsonl`, 'journal'], [`observations/${id}/stage-feedback/events.jsonl`, 'observation']]) {
    const text = await safeRead(root, path);
    if (text === null) continue;
    for (const [index, row] of lines(text).entries()) {
      try {
        const item = JSON.parse(row);
        if (!item.recordId || records.has(item.recordId) || !item.rating) continue;
        records.set(item.recordId, { recordId: item.recordId, rating: item.rating, stage: item.canonicalStage ?? null, timestamp: fact(iso(item.recordedAt), tier, path, index + 1), tier, path, line: index + 1 });
      } catch { /* Ignore malformed feedback lines. */ }
    }
  }
  const entries = [...records.values()].sort((a, b) => a.recordId.localeCompare(b.recordId));
  const byRating = {}, byStage = {}, byTier = {};
  const sourceCounts = new Map();
  for (const item of entries) {
    const key = JSON.stringify([item.rating, item.stage, item.tier, item.path]);
    const count = sourceCounts.get(key) ?? { rating: item.rating, stage: item.stage, tier: item.tier, path: item.path, count: 0 };
    count.count++;
    sourceCounts.set(key, count);
    byRating[item.rating] = (byRating[item.rating] ?? 0) + 1;
    const stage = byStage[item.stage ?? 'unknown'] ??= {};
    stage[item.rating] = (stage[item.rating] ?? 0) + 1;
    const tier = byTier[item.tier] ??= {};
    tier[item.rating] = (tier[item.rating] ?? 0) + 1;
  }
  return { entries, byRating, byStage, byTier, counts: [...sourceCounts.values()].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) };
}
function bodyStage(text, path) {
  const rows = lines(text);
  const index = rows.findIndex(row => /^\s*-\s*Current stage:\s*/i.test(row));
  return index < 0 ? null : fact(rows[index].replace(/^.*?Current stage:\s*/i, '').match(/`([^`]+)`/)?.[1] ?? rows[index].replace(/^.*?Current stage:\s*/i, '').match(/^([\w-]+)/)?.[1], 'prose', path, index + 1);
}
function related(text) {
  const section = text.match(/^## Related Artifacts\s*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m)?.[1] ?? '';
  return [...section.matchAll(/`([^`]+)`/g)].map(match => match[1]);
}
function reviewVerdict(text, path) {
  const meta = frontmatter(text);
  const rows = lines(text);
  const heading = rows.findIndex(row => /^## Verdict\b/i.test(row));
  let body = null;
  let bodyRaw = null;
  if (heading >= 0) {
    const offset = rows.slice(heading + 1).findIndex(row => /^## /i.test(row));
    const block = rows.slice(heading + 1, offset < 0 ? undefined : heading + 1 + offset);
    const token = block.join('\n').match(/`([^`]+)`/);
    if (token) {
      bodyRaw = fact(token[1], 'prose', path, heading + 2 + block.join('\n').slice(0, token.index).split('\n').length - 1);
      body = fact(verdict(token[1]), 'prose', path, bodyRaw.line);
    }
  }
  const fieldRaw = meta.review_verdict ? fact(meta.review_verdict.value, 'frontmatter', path, meta.review_verdict.line) : null;
  return { primary: fieldRaw ? fact(verdict(fieldRaw.value), 'frontmatter', path, fieldRaw.line) : body, variants: fieldRaw?.value && bodyRaw?.value && verdict(fieldRaw.value) && verdict(bodyRaw.value) && fieldRaw.value.toLowerCase() !== bodyRaw.value.toLowerCase() ? [fieldRaw, bodyRaw] : null, meta };
}
function counts(meta) {
  const raw = meta.findings?.value;
  if (!raw) return null;
  const result = {};
  for (const key of ['p0', 'p1', 'p2']) {
    const value = raw.match(new RegExp(`\\b${key}:\\s*(\\d+)`));
    if (!value) return null;
    result[key] = Number(value[1]);
  }
  return result;
}
async function workstream(root, id) {
  const paths = await files(root, `workstreams/${id}`);
  const read = new Map();
  for (const path of paths) {
    const text = await safeRead(root, path);
    if (text !== null) read.set(path, text);
  }
  const artifacts = [...read].map(([path, text]) => artifact(path, text));
  const manifestPath = `workstreams/${id}/workstream.md`;
  const manifest = read.get(manifestPath);
  const meta = manifest ? frontmatter(manifest) : {};
  const events = await journal(root, id);
  const journalPath = `workstreams/${id}/lifecycle/events.jsonl`;
  const journalText = await safeRead(root, journalPath);
  if (journalText !== null) artifacts.push({ path: journalPath, kind: 'journal', timestamp: events.map(e => e.at).sort((a, b) => a.value.localeCompare(b.value)).at(-1) ?? null, tier: 'journal', sha256: sha256(journalText) });
  for (const [path, tier] of [[`workstreams/${id}/feedback/events.jsonl`, 'journal'], [`observations/${id}/stage-feedback/events.jsonl`, 'observation']]) {
    const text = await safeRead(root, path);
    if (text !== null) artifacts.push({ path, kind: 'feedback', timestamp: null, tier, sha256: sha256(text) });
  }
  artifacts.sort((a, b) => a.path.localeCompare(b.path));
  const generation = journalText !== null ? 'journaled' : manifest ? 'manifest-only' : 'legacy-only';
  const timeline = events.filter(e => /^(stage|activity)\.(entered|completed)$/.test(e.kind)).map(e => ({ kind: e.kind, stage: e.canonicalStage ?? null, activity: e.owningActivity ?? null, attemptOrdinal: e.attemptOrdinal ?? null, terminalReason: e.terminalReason ?? null, timestamp: e.at, tier: 'journal', path: e.path, line: e.line }));
  const verifyRuns = [];
  const conflicts = [];
  const reviewPaths = paths.filter(path => /\/verify\/[^/]+(?:_code-review|-review(?:-\d+)?)\.md$/.test(path));
  if (journalText !== null) {
    const lastCompletion = new Map();
    const accepted = new Map();
    const validationPath = ref => {
      const path = ref?.path;
      if (typeof path !== 'string' || !/^verify\/[a-zA-Z0-9_./-]*validation(?:-\d+)?\.md$/.test(path) || path.split('/').includes('..')) return null;
      const full = `workstreams/${id}/${path}`;
      const text = read.get(full);
      if (text === undefined || (ref.digest && sha256(text) !== ref.digest)) return null;
      return full;
    };
    for (const event of events) {
      const attempt = event.attemptId;
      if (event.kind === 'artifact.accepted' && attempt) {
        const path = validationPath(event.artifactRef);
        if (path) accepted.set(attempt, [...(accepted.get(attempt) ?? []), { path, line: event.line }]);
      }
      if (event.kind !== 'verification.completed') continue;
      const value = verdict(event.verificationStatus);
      const prior = lastCompletion.get(attempt) ?? 0;
      const candidates = (accepted.get(attempt) ?? []).filter(item => item.line > prior && item.line < event.line);
      const direct = validationPath(event.artifactRef);
      // A direct reference to an accepted report from another run is not evidence for this run.
      const acceptedElsewhere = [...accepted.values()].flat().some(item => item.path === direct && !candidates.includes(item));
      const report = direct && !acceptedElsewhere ? direct : candidates.at(-1)?.path;
      if (value) verifyRuns.push({ verdict: value, timestamp: event.at, tier: 'journal', path: event.path, line: event.line, attemptOrdinal: event.attemptOrdinal ?? null, ...(report ? { validationPath: report } : {}) });
      if (attempt) lastCompletion.set(attempt, event.line);
    }
  } else {
    for (const path of reviewPaths) {
      const text = read.get(path);
      if (text === undefined) continue;
      const { primary, variants, meta: reviewMeta } = reviewVerdict(text, path);
      const match = posix.basename(path).match(/^(\d{8}T\d{6}Z|\d{4}-\d{2}-\d{2}_\d{6})/);
      const paired = match ? paths.find(p => p !== path && p.startsWith(posix.dirname(path) + '/' + match[1]) && /(?:_validation|-validation(?:-\d+)?)\.md$/.test(p)) : null;
      if (primary?.value) verifyRuns.push({ verdict: primary.value, findings: counts(reviewMeta), timestamp: timestamp(reviewMeta, posix.basename(path), path), tier: primary.tier, path, ...(paired ? { validationPath: paired } : {}) });
      if (variants) conflicts.push({ kind: 'verdict-word-variant', sides: variants });
    }
  }
  for (const path of reviewPaths) {
    const text = read.get(path);
    if (text !== undefined && journalText !== null) {
      const { variants } = reviewVerdict(text, path);
      if (variants) conflicts.push({ kind: 'verdict-word-variant', sides: variants });
    }
  }
  if (manifest) {
    const relatedPaths = related(manifest);
    const relatedLine = lines(manifest).findIndex(row => /^## Related Artifacts\s*$/.test(row)) + 1;
    for (const path of paths.filter(p => p.startsWith(`workstreams/${id}/verify/`) && /(?:_validation|_code-review|-validation(?:-\d+)?|-review(?:-\d+)?)\.md$/.test(p))) {
      if (!read.has(path) || relatedPaths.some(ref => ref.endsWith(path.slice(`workstreams/${id}/`.length)))) continue;
      conflicts.push({ kind: 'omitted-verify-artifact', sides: [fact(path, 'filename', path), fact('omitted from related artifacts', 'prose', manifestPath, relatedLine)] });
    }
  }
  const stage = meta.current_stage ? fact(meta.current_stage.value, 'frontmatter', manifestPath, meta.current_stage.line) : null;
  const body = manifest ? bodyStage(manifest, manifestPath) : null;
  const lastStage = [...events].reverse().find(e => e.kind === 'stage.entered');
  if (stage && lastStage?.canonicalStage && stage.value !== lastStage.canonicalStage) conflicts.push({ kind: 'manifest-journal-stage', sides: [stage, fact(lastStage.canonicalStage, 'journal', journalPath, lastStage.line)] });
  if (stage && body?.value && stage.value !== body.value) conflicts.push({ kind: 'manifest-body-stage', sides: [stage, body] });
  const journalReadThrough = events.map(e => e.at).sort((a, b) => a.value.localeCompare(b.value)).at(-1) ?? null;
  const changes = events.filter(e => /^(return|correction)\./.test(e.kind) || e.kind === 'action.observed').map(e => ({ kind: e.kind, episodeId: e.episodeId ?? null, finding: e.actualFinding ?? null, timestamp: e.at, tier: 'journal', path: e.path, line: e.line }));
  const returnEpisodeCount = new Set(changes.filter(e => e.kind.startsWith('return.') && e.episodeId).map(e => e.episodeId)).size;
  const data = { id, journalReadThrough, returnEpisodeCount, title: meta.title ? fact(meta.title.value, 'frontmatter', manifestPath, meta.title.line) : manifest ? fact(lines(manifest).find(row => row.startsWith('# '))?.slice(2) ?? id, 'prose', manifestPath) : fact(id, 'filename', `workstreams/${id}`), generation, stage, timeline, verifyRuns, returns: changes.filter(e => e.kind.startsWith('return.') || e.kind === 'action.observed'), corrections: changes.filter(e => e.kind.startsWith('correction.')), feedback: await feedback(root, id), close: { artifacts: artifacts.filter(a => a.path.startsWith(`workstreams/${id}/close/`)).map(a => a.path), event: events.find(e => e.kind === 'workstream.closed')?.at ?? null }, artifacts, conflicts };
  return { ...data, digest: digest(data) };
}
export async function extractFacts(root) {
  let ids = [];
  try { ids = (await readdir(join(root, 'workstreams'), { withFileTypes: true })).filter(entry => entry.isDirectory() && !entry.name.startsWith('.')).map(entry => entry.name).sort(); } catch { /* Empty corpus. */ }
  const workstreams = await Promise.all(ids.map(id => workstream(root, id)));
  const legacyArtifacts = (await files(root, 'legacy-artifacts')).map(path => ({ path }));
  const onboarding = (await files(root, 'onboarding')).map(path => ({ path }));
  for (const group of [legacyArtifacts, onboarding]) {
    for (const item of group) {
      const text = await safeRead(root, item.path);
      if (text === null) continue;
      Object.assign(item, artifact(item.path, text));
      const heading = lines(text).findIndex(row => /^#\s+\S/.test(row));
      item.title = heading < 0 ? null : fact(lines(text)[heading].replace(/^#\s+/, ''), 'prose', item.path, heading + 1);
    }
    // Unreadable entries cannot contribute facts.
    for (let i = group.length - 1; i >= 0; i--) if (!group[i].sha256) group.splice(i, 1);
  }
  const timestamps = [...workstreams.flatMap(w => [...w.timeline.map(x => x.timestamp), ...w.verifyRuns.map(x => x.timestamp), ...w.artifacts.map(x => x.timestamp), w.journalReadThrough, ...w.feedback.entries.map(x => x.timestamp)]), ...legacyArtifacts.map(x => x.timestamp), ...onboarding.map(x => x.timestamp)].filter(x => x?.value).sort((a, b) => a.value.localeCompare(b.value));
  const dated = workstreams.map(w => ({ id: w.id, date: [...w.artifacts.map(a => a.timestamp?.value), ...w.timeline.map(x => x.timestamp?.value)].filter(Boolean).sort()[0] })).filter(x => x.date).sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const eras = [];
  for (const item of dated) {
    const previous = eras.at(-1);
    if (!previous || new Date(item.date) - new Date(previous.end) >= 7 * 86400000) eras.push({ start: item.date, end: item.date, workstreams: [item.id] });
    else { previous.end = item.date; previous.workstreams.push(item.id); }
  }
  const data = { schemaVersion: 'myflow-story-facts/v1', workstreams, legacyArtifacts, onboarding, readThrough: timestamps.at(-1) ?? null, eras };
  return { ...data, digest: digest(data) };
}
