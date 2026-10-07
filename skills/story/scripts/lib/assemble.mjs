import { readFile, writeFile, mkdir, readdir, realpath } from 'node:fs/promises';
import { join, resolve, relative, dirname, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { sha256 } from './digest.mjs';
import { fileURLToPath } from 'node:url';
import { extractFacts } from './facts.mjs';
import { stable, digest } from './digest.mjs';
import { loadState, lenses, lensInputs, pageInputs, exists, status } from './state.mjs';
import { render, document, escape } from './render.mjs';

const cssPath = fileURLToPath(new URL('../../assets/story.css', import.meta.url));
const allowed = new Set(['p', 'ul', 'ol', 'li', 'strong', 'em', 'code', 'a', 'blockquote', 'h3']);
const keyPattern = /^[a-z0-9]+(?:[-_a-z0-9]*[a-z0-9])?$/i;
const inside = (root, path) => { const rel = relative(root, path); return rel && rel !== '..' && !rel.startsWith(`..${sep}`) && !rel.startsWith(sep); };
function destination(source, story) {
  if (source.kind === 'main' && source.key === 'main') return join(story, 'index.html');
  if (!keyPattern.test(source.key)) throw new Error('Invalid page key');
  if (source.kind === 'workstream') return join(story, 'workstreams', `${source.key}.html`);
  if (source.kind === 'chapter' && /^\d{8}T\d{6}Z_[a-z0-9]+(?:-[a-z0-9]+)*$/.test(source.key)) return join(story, 'chapters', `${source.key}.html`);
  throw new Error('Invalid page kind or chapter key');
}
function storyPath(output, store) {
  const rel = relative(join(store, 'repositories'), output).split(sep);
  const index = rel.indexOf('story');
  if (index < 0) throw new Error('Output outside story');
  return join(store, 'repositories', ...rel.slice(0, index), 'story');
}
async function narrative(html, output, store, label) {
  if (typeof html !== 'string' || /<\s*\/?\s*(?:script|style)\b/i.test(html) || /--story-[\w-]+\s*:/i.test(html)) throw new Error(`Invalid narrative: ${label}`);
  let rest = html;
  let citations = 0;
  const tag = /<([^<>]*)>/g;
  let match;
  while ((match = tag.exec(html))) {
    rest = rest.replace(match[0], '');
    const parts = match[1].match(/^\s*(\/?)\s*([a-z][a-z0-9]*)\b([\s\S]*?)\s*$/i);
    if (!parts || !allowed.has(parts[2].toLowerCase())) throw new Error(`Disallowed narrative tag: ${label}`);
    const attrs = parts[3];
    if (parts[1] && attrs.trim()) throw new Error(`Invalid closing tag: ${label}`);
    if (parts[2].toLowerCase() !== 'a' && attrs.trim()) throw new Error(`Disallowed narrative attribute: ${label}`);
    if (!parts[1] && parts[2].toLowerCase() === 'a') {
      let tail = attrs;
      const parsed = {};
      while (tail.trim()) {
        const attr = tail.match(/^\s+(href|title)\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        if (!attr || Object.hasOwn(parsed, attr[1].toLowerCase())) throw new Error(`Disallowed narrative attribute: ${label}`);
        parsed[attr[1].toLowerCase()] = attr[2] ?? attr[3];
        tail = tail.slice(attr[0].length);
      }
      const href = parsed.href;
      if (!href || /[&#?\\]/.test(href) || href.startsWith('/') || /^[a-z][\w+.-]*:/i.test(href) || href.startsWith('//')) throw new Error(`Invalid citation link: ${label}`);
      const target = resolve(dirname(output), href.split('#')[0]);
      const repository = dirname(storyPath(output, store));
      const repositoryRelative = relative(repository, target).split(sep).join('/');
      if (!/^(?:workstreams|onboarding|legacy-artifacts)\/[^?#]+\.md$/.test(repositoryRelative) || repositoryRelative.split('/').some(part => part === '..' || part === '.' || part.startsWith('.'))) throw new Error(`Unsynced or non-Markdown citation: ${href}`);
      if (!inside(store, target) || !await exists(target) || !inside(await realpath(repository), await realpath(target))) throw new Error(`Missing or unsafe citation target: ${href}`);
      citations++;
    }
  }
  if (/[<>]/.test(rest) || !citations) throw new Error(`Narrative requires valid citation: ${label}`);
}
function blocks(source) {
  const result = [];
  if (source.bottomLine !== undefined) result.push(['bottomLine', source.bottomLine]);
  if (source.eraNotes !== undefined) result.push(['eraNotes', source.eraNotes]);
  if (source.sections !== undefined) {
    if (!Array.isArray(source.sections)) throw new Error('Sections must be an array');
    source.sections.forEach((section, i) => {
      if (!section || typeof section.question !== 'string' || !section.question.trim()) throw new Error('Section needs a question');
      result.push([`section ${i}`, section.body]);
    });
  }
  if (source.kind === 'main') {
    if (!source.lenses || typeof source.lenses !== 'object' || Array.isArray(source.lenses)) throw new Error('Main page needs lens panels');
    for (const [name, panel] of Object.entries(source.lenses)) result.push([`lens ${name}`, typeof panel === 'string' ? panel : panel?.body]);
  }
  return result;
}
// One-time originating-workstream migration. Historical store commit retains the old bytes.
const pilotChapterHashes = {
  '20261006T231701Z_september-pressure': { source: '02e54138f21626c90a2bd552fc8fd4ce4df03b99a2518aa5d41427518cf5fba1', html: '0298e468212cf995f39bce7c101c519a9d5e656167471715c807d3ba8a3a644e' },
  '20261006T231702Z_october-recorder': { source: '204158216727a76dd4947cd73d60f02cba68ab9acce8bea13ab86923e9fac425', html: 'd565181168cfcc318de77f007cdc2806eed80483c3b8099d158cec3e337be602' }
};
const pilotHistory = '1f098203a6b58c6a2c7af90735640ee5a12c9686';
const repairAuthorization = Symbol('originating-workstream-chapter-repair');
export async function repairCurrentChapter(src, repository, store) {
  const source = JSON.parse(await readFile(src, 'utf8'));
  const hashes = pilotChapterHashes[source.key];
  const identity = relative(join(store, 'repositories'), repository).split(sep).join('/');
  if (identity !== 'github.com/don-smith/myflow' || source.kind !== 'chapter' || !hashes) throw new Error('Chapter is not in the authorized originating-workstream repair');
  const story = join(repository, 'story');
  const output = destination(source, story);
  const copy = join(story, 'src', `${source.key}.json`);
  if (sha256(await readFile(output)) !== hashes.html || sha256(await readFile(copy)) !== hashes.source) throw new Error('Original chapter hashes differ or repair already applied');
  for (const [path, hash] of [[output, hashes.html], [copy, hashes.source]]) {
    const historicalPath = relative(store, path).split(sep).join('/');
    const previous = execFileSync('git', ['-C', store, 'show', `${pilotHistory}:${historicalPath}`]);
    if (sha256(previous) !== hash) throw new Error('Published original not present in remote history');
  }
  const state = await loadState(story);
  if (state?.chapters?.filter(chapter => chapter.key === source.key).length !== 1) throw new Error('Repair requires exactly one existing ledger entry');
  return assemble(src, repository, store, repairAuthorization);
}
export async function assemble(src, repository, store, authorization = null) {
  const story = join(repository, 'story');
  if (!inside(join(store, 'repositories'), repository)) throw new Error('Repository must be under store repositories');
  const source = JSON.parse(await readFile(src, 'utf8'));
  if (source.schemaVersion !== 'myflow-story-page/v1' || !['main', 'workstream', 'chapter'].includes(source.kind) || typeof source.key !== 'string' || typeof source.title !== 'string' || !source.title.trim()) throw new Error('Invalid page source');
  if (/--story-[\w-]+["']?\s*:/.test(JSON.stringify(source)) || /<\s*\/?\s*(?:script|style)\b/i.test(JSON.stringify(source))) throw new Error('Page source contains a forbidden property or element');
  const output = destination(source, story);
  const sourceCopy = join(story, 'src', `${source.key}.json`);
  if (source.kind === 'chapter') {
    if (!source.question || !source.lens || !/^\d{4}-\d{2}-\d{2}$/.test(source.asked) || new Date(`${source.asked}T00:00:00Z`).toISOString().slice(0, 10) !== source.asked || !source.summary || source.summary.includes('\n')) throw new Error('Chapter needs question, lens, asked date, and one-line summary');
    if (authorization !== repairAuthorization && (await exists(output) || await exists(sourceCopy))) throw new Error(`Chapter already exists: ${source.key}`);
  }
  const facts = await extractFacts(repository);
  const lensDigests = await lensInputs(story);
  const names = Object.keys(lensDigests);
  const state = await loadState(story) ?? { schemaVersion: 'myflow-story-state/v1', pages: {}, chapters: [], eras: facts.eras, lenses: names, panels: [] };
  if (source.kind === 'workstream' && !facts.workstreams.some(w => w.id === source.key)) throw new Error(`Unknown workstream: ${source.key}`);
  if (source.kind === 'workstream' || source.kind === 'chapter') {
    if (typeof source.bottomLine !== 'string' || !Array.isArray(source.sections)) throw new Error('Page requires bottomLine and sections');
  }
  if (source.kind === 'main') {
    if (Object.keys(source.lenses ?? {}).some(name => !names.includes(name))) throw new Error('Unknown lens panel');
    if (names.some(name => !Object.hasOwn(source.lenses ?? {}, name))) throw new Error('Missing lens panel');
  }
  // Validate every narrative block and chapter immutability before any output or state write.
  for (const [label, html] of blocks(source)) await narrative(html, output, store, label);
  if (authorization === repairAuthorization) state.chapters = state.chapters.filter(chapter => chapter.key !== source.key);
  if (source.kind === 'chapter') state.chapters.push({ key: source.key, path: `story/chapters/${source.key}.html`, question: source.question, lens: source.lens, asked: source.asked, summary: source.summary, readThrough: facts.readThrough?.value ?? null });
  state.chapters.sort((a, b) => a.key.localeCompare(b.key));
  state.eras = source.kind === 'main' && source.eras ? source.eras : state.eras?.length ? state.eras : facts.eras;
  state.lenses = names;
  if (source.kind === 'main') state.panels = Object.keys(source.lenses).sort();
  const path = relative(repository, output).split(sep).join('/');
  const inputs = pageInputs(source, facts, lensDigests, state.chapters);
  state.pages[path] = { inputDigest: digest(inputs), inputs, title: source.title };
  state.readThrough = facts.readThrough?.value ?? null;
  state.title = source.kind === 'main' ? source.title : state.title ?? null;
  const css = await readFile(cssPath, 'utf8');
  const html = render(source, facts, state, names, css, output, repository, store);
  await mkdir(dirname(output), { recursive: true });
  await mkdir(dirname(sourceCopy), { recursive: true });
  await writeFile(output, html);
  await writeFile(sourceCopy, `${JSON.stringify(stable(source), null, 2)}\n`);
  await writeFile(join(story, 'state.json'), `${JSON.stringify(stable(state), null, 2)}\n`);
  return { path, statePath: 'story/state.json' };
}
export async function storyStatus(repository) { return status(join(repository, 'story'), await extractFacts(repository)); }
export async function index(store) {
  const repositories = join(store, 'repositories');
  const entries = [];
  async function visit(dir, depth) {
    if (depth > 3) return;
    let items = [];
    try { items = await readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const item of items.sort((a, b) => a.name.localeCompare(b.name))) {
      if (!item.isDirectory() || item.name.startsWith('.')) continue;
      const path = join(dir, item.name);
      if (depth >= 1) {
        const state = await loadState(join(path, 'story'));
        if (state?.pages?.['story/index.html'] && await exists(join(path, 'story/index.html'))) {
          entries.push({ name: relative(repositories, path).split(sep).join('/'), readThrough: state.readThrough, path: `${relative(repositories, path).split(sep).join('/')}/story/index.html` });
          continue;
        }
      }
      await visit(path, depth + 1);
    }
  }
  await visit(repositories, 0);
  const css = await readFile(cssPath, 'utf8');
  const body = `<div class="page corpus-index"><h1>Repositories</h1><ul>${entries.map(entry => `<li><a href="${escape(entry.path)}">${escape(entry.name)}</a>${entry.readThrough ? ` · ${escape(entry.readThrough.slice(0, 10))}` : ''}</li>`).join('')}</ul></div>`;
  await mkdir(repositories, { recursive: true });
  await writeFile(join(repositories, 'index.html'), document('Repositories', css, body));
  return { path: 'repositories/index.html', repositories: entries.length };
}
