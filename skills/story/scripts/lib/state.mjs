import { readFile, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from './digest.mjs';
import { digest } from './digest.mjs';

export const shippedLenses = ['decisions-reversals', 'friction-rework', 'investment-priority'];
export async function lenses(story) {
  let entries = [];
  try { entries = await readdir(join(story, 'lenses')); } catch { /* No custom lenses. */ }
  return [...new Set([...shippedLenses, ...entries.filter(name => /^[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.test(name)).map(name => name.slice(0, -3))])].sort();
}
export async function loadState(story) {
  try {
    const state = JSON.parse(await readFile(join(story, 'state.json'), 'utf8'));
    if (state.schemaVersion !== 'myflow-story-state/v1') throw new Error('Unsupported story state');
    return state;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}
const lensDir = fileURLToPath(new URL('../../lenses/', import.meta.url));
export async function lensInputs(story) {
  const names = await lenses(story);
  return Object.fromEntries(await Promise.all(names.map(async name => {
    const override = join(story, 'lenses', `${name}.md`);
    const path = await exists(override) ? override : join(lensDir, `${name}.md`);
    return [name, sha256(await readFile(path))];
  })));
}
export function pageInputs(source, facts, lensDigests, chapters) {
  if (source.kind === 'workstream') {
    const workstream = facts.workstreams.find(w => w.id === source.key);
    if (!workstream) throw new Error(`Unknown workstream: ${source.key}`);
    return { workstream: workstream.digest };
  }
  return { workstreams: Object.fromEntries(facts.workstreams.map(w => [w.id, w.digest])), repositoryArtifacts: [...facts.legacyArtifacts, ...facts.onboarding].map(({ path, sha256 }) => ({ path, sha256 })), readThrough: facts.readThrough?.value ?? null, lenses: lensDigests, chapters: chapters.map(({ key, path, question, lens, asked, summary, readThrough }) => ({ key, path, question, lens, asked, summary, readThrough })) };
}
export async function status(story, facts) {
  const state = await loadState(story);
  const lensDigests = await lensInputs(story);
  const names = Object.keys(lensDigests);
  const missingLenses = names.filter(name => !state?.panels?.includes(name));
  const stalePages = [];
  const missingWorkstreamPages = [];
  if (state) {
    const chapterList = state.chapters ?? [];
    const expected = digest(pageInputs({ kind: 'main' }, facts, lensDigests, chapterList));
    const main = state.pages?.['story/index.html'];
    if (!main || main.inputDigest !== expected || missingLenses.length || !await exists(join(story, 'index.html'))) stalePages.push('story/index.html');
    for (const w of facts.workstreams) {
      const path = `story/workstreams/${w.id}.html`;
      const missing = !await exists(join(story, 'workstreams', `${w.id}.html`));
      if (missing) missingWorkstreamPages.push(path);
      if (state.pages?.[path]?.inputDigest !== digest({ workstream: w.digest }) || missing) stalePages.push(path);
    }
  }
  return { schemaVersion: 'myflow-story-status/v1', neverNarrated: !state, stalePages, missingWorkstreamPages, missingLenses };
}
export async function exists(path) { try { return (await stat(path)).isFile(); } catch { return false; } }
