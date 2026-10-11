import assert from "node:assert/strict";
import { execFile as execFileCallback } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import {
  STORE_GITIGNORE,
  importWorkstreams,
  init,
  isAllowlistedStorePath,
  pull,
  resolveWorkstreamRoot,
  status,
  sync,
} from "../skills/myflow/scripts/lib/artifact-store.mjs";
import { recordStageFeedback } from "../skills/myflow/scripts/record-stage-feedback.mjs";

const execFile = promisify(execFileCallback);
const cli = new URL("../skills/myflow/scripts/cli.mjs", import.meta.url).pathname;
const resolver = new URL("../skills/myflow/scripts/resolve-repository-map.mjs", import.meta.url).pathname;
const scriptsDirectory = new URL("../skills/myflow/scripts/", import.meta.url).pathname;
const IDENTITY = ["github.com", "acme", "widgets"];

async function git(cwd, env, ...args) {
  const { stdout } = await execFile("git", args, { cwd, env });
  return stdout.trim();
}

/** A temporary MyFlow home, product repository, and optional local bare remote. */
async function fixture({ remote = true } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "myflow-artifact-store-")));
  const home = join(root, "myflow-home");
  const globalConfig = join(root, "gitconfig");
  await writeFile(globalConfig, "");
  const env = {
    ...process.env,
    MYFLOW_HOME: home,
    HOME: join(root, "user-home"),
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
  };
  const repo = join(root, "project");
  await mkdir(repo);
  await git(repo, env, "init", "--quiet", "-b", "main");
  await git(repo, env, "remote", "add", "origin", "https://github.com/acme/widgets.git");
  await writeFile(join(repo, "README.md"), "product\n");
  await git(repo, env, "add", "README.md");
  await git(repo, env, "commit", "--quiet", "-m", "initial");

  let remotePath;
  if (remote) {
    remotePath = join(root, "artifacts.git");
    await git(root, env, "init", "--quiet", "--bare", "-b", "main", remotePath);
  }
  const storeRepository = join(home, "repositories", ...IDENTITY);
  const workstreams = join(storeRepository, "workstreams");
  const writeWorkstreamFile = async (id, relativePath, text, base = workstreams) => {
    const path = join(base, id, relativePath);
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, text);
    return path;
  };
  const remoteFiles = async () => {
    try {
      return (await git(root, env, "--git-dir", remotePath, "ls-tree", "-r", "--name-only", "main")).split("\n").filter(Boolean);
    } catch {
      return [];
    }
  };
  return { root, home, env, repo, remotePath, storeRepository, workstreams, writeWorkstreamFile, remoteFiles };
}

const prefix = `repositories/${IDENTITY.join("/")}/workstreams`;
const storyPrefix = `repositories/${IDENTITY.join("/")}/story`;

test("story pages and the corpus index are allowlisted; near-misses are not", () => {
  for (const path of [
    `${storyPrefix}/index.html`,
    `${storyPrefix}/chapters/x.html`,
    `${storyPrefix}/src/main.json`,
    `${storyPrefix}/lenses/a.md`,
    "repositories/local/abc/story/state.json",
    "repositories/index.html",
  ]) assert.equal(isAllowlistedStorePath(path), true, path);
  for (const path of [
    `repositories/${IDENTITY.join("/")}/story-PROTOTYPE/index.html`,
    "repositories/other.html",
    storyPrefix,
    `${storyPrefix}/../observations/x`,
    "index.html",
    `${storyPrefix}/.git/config`,
    `${storyPrefix}/page.tmp/x`,
    `${storyPrefix}/page.lock/x`,
  ]) assert.equal(isAllowlistedStorePath(path), false, path);
  for (const rule of [
    "!/repositories/*/*/*/story/**",
    "!/repositories/local/*/story/**",
    "!/repositories/index.html",
  ]) assert.ok(STORE_GITIGNORE.split("\n").includes(rule), rule);
});

test("init includes existing story paths and corpus index but not prototype paths", async () => {
  const context = await fixture();
  const story = join(context.home, storyPrefix, "index.html");
  const corpusIndex = join(context.home, "repositories", "index.html");
  const prototype = join(context.storeRepository, "story-PROTOTYPE", "index.html");
  for (const path of [story, corpusIndex, prototype]) {
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, "page\n");
  }
  const initialized = await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
  assert.equal(initialized.ok, true, JSON.stringify(initialized));
  const files = await context.remoteFiles();
  assert.ok(files.includes(`${storyPrefix}/index.html`));
  assert.ok(files.includes("repositories/index.html"));
  assert.equal(files.some((path) => path.includes("story-PROTOTYPE/")), false);
});

test("regular Markdown citation target syncs and pull restores its URL; symlink URL is skipped", async () => {
  const context = await fixture();
  await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
  const evidence = await context.writeWorkstreamFile("pilot", "verify/report.md", "verdict: pass\n");
  await symlink("report.md", join(evidence, "..", "shortcut.md"));
  const result = await runCli(context, "sync", "--path", `${prefix}/pilot`);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.ok(result.results[0].warnings.some(w => w.includes('shortcut.md')));
  const files = await context.remoteFiles();
  assert.ok(files.includes(`${prefix}/pilot/verify/report.md`));
  assert.equal(files.includes(`${prefix}/pilot/verify/shortcut.md`), false);
  const otherHome = join(context.root, "other-home");
  await init({ cwd: context.repo, env: { ...context.env, MYFLOW_HOME: otherHome }, location: "home", remote: context.remotePath });
  await rm(join(otherHome, `${prefix}/pilot/verify/report.md`));
  const pulled = await pull({ cwd: context.repo, env: { ...context.env, MYFLOW_HOME: otherHome } });
  assert.ok(pulled.restored.includes(`${prefix}/pilot/verify/report.md`));
  assert.equal(await readFile(join(otherHome, `${prefix}/pilot/verify/report.md`), 'utf8'), 'verdict: pass\n');
});
test("story folder and corpus index sync by path and pull restores them", async () => {
  const context = await fixture();
  await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
  const story = join(context.home, storyPrefix);
  const corpusIndex = join(context.home, "repositories", "index.html");
  await mkdir(join(story, "chapters"), { recursive: true });
  await mkdir(join(story, "pages"), { recursive: true });
  await writeFile(join(story, "index.html"), "story main\n");
  await writeFile(join(story, "pages", "old.html"), "old page\n");
  await writeFile(corpusIndex, "corpus index\n");
  const prototype = join(context.storeRepository, "story-PROTOTYPE", "index.html");
  await mkdir(join(prototype, ".."), { recursive: true });
  await writeFile(prototype, "not synced\n");

  const result = await runCli(context, "sync", "--path", storyPrefix, "--path", "repositories/index.html");
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.results[0].status, "pushed");
  assert.ok((await context.remoteFiles()).includes(`${storyPrefix}/index.html`));
  assert.ok((await context.remoteFiles()).includes("repositories/index.html"));
  assert.equal((await context.remoteFiles()).some((path) => path.includes("story-PROTOTYPE/")), false);

  await rm(join(story, "pages", "old.html"));
  await writeFile(join(story, "chapters", "new.html"), "new chapter\n");
  const updated = await runCli(context, "sync", "--path", storyPrefix, "--path", "repositories/index.html");
  assert.equal(updated.ok, true, JSON.stringify(updated));
  const files = await context.remoteFiles();
  assert.ok(files.includes(`${storyPrefix}/chapters/new.html`));
  assert.equal(files.includes(`${storyPrefix}/pages/old.html`), false);
  assert.ok(files.includes("repositories/index.html"));
  assert.equal(files.some((path) => path.includes("story-PROTOTYPE/")), false);

  const otherHome = join(context.root, "other-home");
  const otherEnv = { ...context.env, MYFLOW_HOME: otherHome };
  await init({ cwd: context.repo, env: otherEnv, location: "home", remote: context.remotePath });
  const localStory = join(otherHome, storyPrefix);
  const localIndex = join(otherHome, "repositories", "index.html");
  await writeFile(join(localStory, "index.html"), "local edit\n");
  await rm(join(localStory, "chapters", "new.html"));
  await rm(localIndex);
  const pulled = await pull({ cwd: context.repo, env: otherEnv });
  assert.ok(pulled.restored.includes(`${storyPrefix}/chapters/new.html`));
  assert.ok(pulled.restored.includes("repositories/index.html"));
  assert.equal(await readFile(join(localStory, "chapters", "new.html"), "utf8"), "new chapter\n");
  assert.equal(await readFile(localIndex, "utf8"), "corpus index\n");
  assert.equal(await readFile(join(localStory, "index.html"), "utf8"), "local edit\n");
  await assert.rejects(stat(join(otherHome, "repositories", ...IDENTITY, "story-PROTOTYPE")), { code: "ENOENT" });
});

test("symlinked story ancestors cannot hide remote chapters during whole-story sync", async () => {
  for (const ancestor of ["story", "chapters", "src"]) {
    const context = await fixture();
    await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
    const story = join(context.home, storyPrefix);
    for (const [path, value] of [["chapters/old.html", "old chapter\n"], ["src/old.json", "old source\n"]]) {
      await mkdir(join(story, path, ".."), { recursive: true });
      await writeFile(join(story, path), value);
    }
    await sync({ cwd: context.repo, env: context.env, paths: [storyPrefix] });
    const otherEnv = { ...context.env, MYFLOW_HOME: join(context.root, "other-home") };
    await init({ cwd: context.repo, env: otherEnv, location: "home", remote: context.remotePath });
    const otherStory = join(otherEnv.MYFLOW_HOME, storyPrefix);
    for (const [path, value] of [["chapters/new.html", "new chapter\n"], ["src/new.json", "new source\n"]]) {
      await writeFile(join(otherStory, path), value);
    }
    await sync({ cwd: context.repo, env: otherEnv, paths: [storyPrefix] });
    // The symlink resolves to regular chapter files, but collection skips the ancestor.
    // Include both old and new pairs to isolate this bypass from ordinary missing files.
    const linked = ancestor === "story" ? story : join(story, ancestor);
    const target = join(context.root, `linked-${ancestor}`);
    await cp(linked, target, { recursive: true });
    for (const [path, value] of [["chapters/new.html", "new chapter\n"], ["src/new.json", "new source\n"]]) {
      if (ancestor !== "story" && !path.startsWith(`${ancestor}/`)) continue;
      const relative = ancestor === "story" ? path : path.slice(ancestor.length + 1);
      await mkdir(join(target, relative, ".."), { recursive: true });
      await writeFile(join(target, relative), value);
    }
    if (ancestor === "chapters") await writeFile(join(story, "src/new.json"), "new source\n");
    if (ancestor === "src") await writeFile(join(story, "chapters/new.html"), "new chapter\n");
    await rm(linked, { recursive: true });
    await symlink(target, linked);
    const remoteBefore = await git(context.root, context.env, "--git-dir", context.remotePath, "rev-parse", "main");
    const refused = await sync({ cwd: context.repo, env: context.env, paths: [storyPrefix] });
    assert.equal(refused.ok, false, `${ancestor}: ${JSON.stringify(refused)}`);
    assert.match(refused.results[0].error, /pull.*reconcile/i);
    for (const path of ancestor === "src" ? ["src/new.json"] : ancestor === "chapters" ? ["chapters/new.html"] : ["chapters/new.html", "src/new.json"]) {
      assert.ok(refused.results[0].error.includes(path), `${ancestor}: ${refused.results[0].error}`);
    }
    assert.equal(await git(context.root, context.env, "--git-dir", context.remotePath, "rev-parse", "main"), remoteBefore, ancestor);
    for (const [path, value] of [["chapters/new.html", "new chapter"], ["src/new.json", "new source"]]) {
      assert.equal(await git(context.root, context.env, "--git-dir", context.remotePath, "show", `main:${storyPrefix}/${path}`), value);
    }
  }
});

test("broad chapter and source subtree sync refuses remote-only chapters before replacing either subtree", async () => {
  for (const subtree of ["chapters", "src"]) {
    const context = await fixture();
    await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
    const story = join(context.home, storyPrefix);
    for (const [path, value] of [["chapters/old.html", "old chapter\n"], ["src/old.json", "old source\n"]]) {
      await mkdir(join(story, path, ".."), { recursive: true });
      await writeFile(join(story, path), value);
    }
    assert.equal((await sync({ cwd: context.repo, env: context.env, paths: [storyPrefix] })).ok, true);

    const otherEnv = { ...context.env, MYFLOW_HOME: join(context.root, "other-home") };
    await init({ cwd: context.repo, env: otherEnv, location: "home", remote: context.remotePath });
    const otherStory = join(otherEnv.MYFLOW_HOME, storyPrefix);
    for (const [path, value] of [["chapters/new.html", "new chapter\n"], ["src/new.json", "new source\n"]]) {
      await writeFile(join(otherStory, path), value);
    }
    assert.equal((await sync({ cwd: context.repo, env: otherEnv, paths: [storyPrefix] })).ok, true);

    await rm(join(story, subtree), { recursive: true });
    const remoteBefore = await git(context.root, context.env, "--git-dir", context.remotePath, "rev-parse", "main");
    const before = await Promise.all(["chapters/old.html", "src/old.json", "chapters/new.html", "src/new.json"]
      .map(path => git(context.root, context.env, "--git-dir", context.remotePath, "show", `main:${storyPrefix}/${path}`)));
    const refused = await sync({ cwd: context.repo, env: context.env, paths: [`${storyPrefix}/${subtree}`] });
    assert.equal(refused.ok, false, `${subtree}: ${JSON.stringify(refused)}`);
    assert.match(refused.results[0].error, /pull.*reconcile/i);
    for (const name of ["old", "new"]) {
      assert.ok(refused.results[0].error.includes(`${storyPrefix}/${subtree}/${name}.${subtree === "src" ? "json" : "html"}`), refused.results[0].error);
    }
    assert.equal(await git(context.root, context.env, "--git-dir", context.remotePath, "rev-parse", "main"), remoteBefore);
    const after = await Promise.all(["chapters/old.html", "src/old.json", "chapters/new.html", "src/new.json"]
      .map(path => git(context.root, context.env, "--git-dir", context.remotePath, "show", `main:${storyPrefix}/${path}`)));
    assert.deepEqual(after, before);
  }
});

test("whole-story sync refuses remote-only chapter paths without mutating remote; pull restores them; exact-path deletion remains possible", async () => {
  const context = await fixture();
  await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
  const story = join(context.home, storyPrefix);
  await mkdir(join(story, "chapters"), { recursive: true });
  await mkdir(join(story, "src"), { recursive: true });
  await writeFile(join(story, "index.html"), "ledger: old\n");
  await mkdir(join(story, "workstreams"), { recursive: true });
  await writeFile(join(story, "src", "main.json"), "old ledger source\n");
  await writeFile(join(story, "state.json"), "old state\n");
  await writeFile(join(story, "workstreams", "pilot.html"), '<a href="../chapters/old.html">old</a>\n');
  await writeFile(join(story, "src", "pilot.json"), "old inbound source\n");
  for (const [path, value] of [["chapters/old.html", "old\n"], ["src/old.json", "old source\n"]]) await writeFile(join(story, path), value);
  await runCli(context, "sync", "--path", storyPrefix);

  const otherHome = join(context.root, "other-home");
  const otherEnv = { ...context.env, MYFLOW_HOME: otherHome };
  await init({ cwd: context.repo, env: otherEnv, location: "home", remote: context.remotePath });
  const otherStory = join(otherHome, storyPrefix);
  for (const [path, value] of [["chapters/new.html", "new chapter\n"], ["src/new.json", "new source\n"]]) await writeFile(join(otherStory, path), value);
  await sync({ cwd: context.repo, env: otherEnv, paths: [storyPrefix] });
  const remoteBefore = await git(context.root, context.env, "--git-dir", context.remotePath, "rev-parse", "main");
  await writeFile(join(story, "index.html"), "stale ledger\n");
  await rm(join(story, "src", "old.json"));
  const refused = await sync({ cwd: context.repo, env: context.env, paths: [storyPrefix] });
  assert.equal(refused.ok, false);
  assert.match(refused.results[0].error, /pull.*reconcile/i);
  assert.match(refused.results[0].error, /chapters\/new\.html/);
  assert.match(refused.results[0].error, /src\/new\.json/);
  assert.match(refused.results[0].error, /src\/old\.json/);
  assert.equal(await git(context.root, context.env, "--git-dir", context.remotePath, "rev-parse", "main"), remoteBefore);
  const restored = await pull({ cwd: context.repo, env: context.env });
  for (const path of ["chapters/new.html", "src/new.json", "src/old.json"]) assert.ok(restored.restored.includes(`${storyPrefix}/${path}`));
  await writeFile(join(story, "chapters", "old.html"), "revised chapter\n");
  const updated = await runCli(context, "sync", "--path", storyPrefix);
  assert.equal(updated.ok, true, JSON.stringify(updated));
  assert.equal(await git(context.root, context.env, "--git-dir", context.remotePath, "show", `main:${storyPrefix}/chapters/old.html`), "revised chapter");

  // After editorial ledger/inbound-link review, explicit paths (not the whole folder) express intent.
  const changedPages = [["index.html", "ledger without old\n"], ["src/main.json", "new ledger source\n"],
    ["state.json", "new state\n"], ["workstreams/pilot.html", '<a href="../chapters/new.html">new</a>\n'],
    ["src/pilot.json", "new inbound source\n"]];
  for (const [path, value] of changedPages) await writeFile(join(story, path), value);
  await rm(join(story, "chapters", "old.html"));
  await rm(join(story, "src", "old.json"));
  const deliberate = await runCli(context, "sync", ...[...changedPages.map(([path]) => path), "chapters/old.html", "src/old.json"]
    .flatMap(path => ["--path", `${storyPrefix}/${path}`]));
  assert.equal(deliberate.ok, true, JSON.stringify(deliberate));
  for (const [path, value] of changedPages) {
    assert.equal(await git(context.root, context.env, "--git-dir", context.remotePath, "show", `main:${storyPrefix}/${path}`), value.trim());
  }
  assert.equal((await context.remoteFiles()).includes(`${storyPrefix}/chapters/old.html`), false);
  assert.equal((await context.remoteFiles()).includes(`${storyPrefix}/src/old.json`), false);
  assert.ok((await context.remoteFiles()).includes(`${storyPrefix}/chapters/new.html`));
  const reference = await readFile(new URL("../skills/story/references/page-source.md", import.meta.url), "utf8");
  const skill = await readFile(new URL("../skills/story/SKILL.md", import.meta.url), "utf8");
  assert.match(reference, /every changed inbound HTML page and its source/);
  assert.match(skill, /inbound HTML pages and their sources/);
});

async function runCli(context, ...args) {
  const { stdout } = await execFile(process.execPath, [cli, "artifacts", ...args, "--cwd", context.repo], { env: context.env });
  return JSON.parse(stdout);
}

test("three concurrent syncs of different workstreams all land on the remote", async () => {
  const context = await fixture();
  await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
  for (const id of ["alpha", "beta", "gamma"]) {
    await context.writeWorkstreamFile(id, "scope/scope.md", `# ${id}\n`);
  }

  const results = await Promise.all(["alpha", "beta", "gamma"].map((id) => runCli(context, "sync", "--workstream", id)));
  for (const result of results) assert.equal(result.ok, true, JSON.stringify(result));

  const files = await context.remoteFiles();
  for (const id of ["alpha", "beta", "gamma"]) assert.ok(files.includes(`${prefix}/${id}/scope/scope.md`), files.join("\n"));
});

test("sync never commits another workstream's unsynced files or config", async () => {
  const context = await fixture();
  await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
  await context.writeWorkstreamFile("alpha", "plan/plan.md", "plan\n");
  await context.writeWorkstreamFile("delta", "scope/draft.md", "in progress\n");
  await stat(join(context.home, "config", "myflow.json"));

  const result = await sync({ cwd: context.repo, env: context.env, workstream: "alpha" });
  assert.equal(result.ok, true);

  const files = await context.remoteFiles();
  assert.ok(files.includes(`${prefix}/alpha/plan/plan.md`));
  assert.equal(files.some((file) => file.includes("/delta/")), false);
  assert.equal(files.some((file) => file.startsWith("config/")), false);
});

test("raw observations are refused while workstream feedback syncs", async () => {
  const context = await fixture();
  await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
  const observation = join(context.storeRepository, "observations", "alpha", "raw", "session.jsonl");
  await mkdir(join(observation, ".."), { recursive: true });
  await writeFile(observation, "{}\n");
  await context.writeWorkstreamFile("alpha", "feedback/events.jsonl", "{}\n");

  await assert.rejects(
    sync({ cwd: context.repo, env: context.env, paths: [`repositories/${IDENTITY.join("/")}/observations/alpha/raw/session.jsonl`] }),
    /not allowlisted/,
  );
  await assert.rejects(sync({ cwd: context.repo, env: context.env, paths: ["config/myflow.json"] }), /not allowlisted/);

  const result = await sync({ cwd: context.repo, env: context.env, workstream: "alpha" });
  assert.equal(result.ok, true);
  const files = await context.remoteFiles();
  assert.ok(files.includes(`${prefix}/alpha/feedback/events.jsonl`));
  assert.equal(files.some((file) => file.includes("/observations/")), false);

  // The store's own .gitignore enforces the same allowlist.
  const ignored = await git(context.home, context.env, "check-ignore", observation);
  assert.equal(ignored, observation);
  assert.equal(await readFile(join(context.home, ".gitignore"), "utf8"), STORE_GITIGNORE);
  assert.equal(isAllowlistedStorePath(`${prefix}/alpha/feedback/events.jsonl`), true);
  assert.equal(isAllowlistedStorePath("repositories/local/abc/workstreams/alpha/scope/a.md"), true);
  assert.equal(isAllowlistedStorePath(`repositories/${IDENTITY.join("/")}/repository-map.md`), true);
  assert.equal(isAllowlistedStorePath("repos/memory.md"), false);
  assert.equal(isAllowlistedStorePath(`repositories/${IDENTITY.join("/")}/observations/alpha/raw.jsonl`), false);
  assert.equal(isAllowlistedStorePath("config/myflow.json"), false);
  assert.equal(isAllowlistedStorePath(`${prefix}/alpha/../../observations/x`), false);
  assert.equal(isAllowlistedStorePath(`${prefix}/alpha/lifecycle/events.jsonl.lock/owner`), false);
});

test("deletions propagate and an unchanged sync is a no-op", async () => {
  const context = await fixture();
  await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
  await context.writeWorkstreamFile("alpha", "scope/keep.md", "keep\n");
  const removed = await context.writeWorkstreamFile("alpha", "scope/remove.md", "remove\n");
  await sync({ cwd: context.repo, env: context.env, workstream: "alpha" });
  assert.ok((await context.remoteFiles()).includes(`${prefix}/alpha/scope/remove.md`));

  await rm(removed);
  const deletion = await sync({ cwd: context.repo, env: context.env, workstream: "alpha" });
  assert.equal(deletion.results[0].status, "pushed");
  const files = await context.remoteFiles();
  assert.ok(files.includes(`${prefix}/alpha/scope/keep.md`));
  assert.equal(files.includes(`${prefix}/alpha/scope/remove.md`), false);

  const head = await git(context.root, context.env, "--git-dir", context.remotePath, "rev-parse", "main");
  const again = await sync({ cwd: context.repo, env: context.env, workstream: "alpha" });
  assert.equal(again.results[0].status, "unchanged");
  assert.equal(await git(context.root, context.env, "--git-dir", context.remotePath, "rev-parse", "main"), head);
  assert.equal(await git(context.home, context.env, "rev-parse", "main"), head);
});

test("without a remote, sync commits locally and pushes nothing", async () => {
  const context = await fixture({ remote: false });
  await init({ cwd: context.repo, env: context.env, location: "home", remote: null });
  await context.writeWorkstreamFile("alpha", "scope/scope.md", "scope\n");

  const result = await sync({ cwd: context.repo, env: context.env, workstream: "alpha" });
  assert.equal(result.results[0].status, "committed");
  assert.equal(await git(context.home, context.env, "remote"), "");
  const tracked = await git(context.home, context.env, "ls-tree", "-r", "--name-only", "main");
  assert.ok(tracked.split("\n").includes(`${prefix}/alpha/scope/scope.md`));
  assert.equal(await git(context.home, context.env, "status", "--porcelain"), "");

  // --all iterates local workstreams; --path syncs another allowlisted subtree.
  await context.writeWorkstreamFile("beta", "plan/plan.md", "plan\n");
  const legacy = join(context.storeRepository, "legacy-artifacts", "plans", "old.md");
  await mkdir(join(legacy, ".."), { recursive: true });
  await writeFile(legacy, "legacy\n");
  const everything = await sync({ cwd: context.repo, env: context.env, all: true });
  assert.deepEqual(everything.results.map(({ workstream, status: result }) => [workstream, result]), [
    ["alpha", "unchanged"],
    ["beta", "committed"],
  ]);
  const legacyResult = await sync({ cwd: context.repo, env: context.env, paths: [`repositories/${IDENTITY.join("/")}/legacy-artifacts`] });
  assert.equal(legacyResult.results[0].status, "committed");
  const all = (await git(context.home, context.env, "ls-tree", "-r", "--name-only", "main")).split("\n");
  assert.ok(all.includes(`repositories/${IDENTITY.join("/")}/legacy-artifacts/plans/old.md`));
  assert.ok(all.includes(`${prefix}/beta/plan/plan.md`));
});

test("pull restores remote-only files and never overwrites a local file", async () => {
  const context = await fixture();
  await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
  await context.writeWorkstreamFile("alpha", "scope/shared.md", "remote version\n");
  await context.writeWorkstreamFile("alpha", "scope/remote-only.md", "from another machine\n");
  await sync({ cwd: context.repo, env: context.env, workstream: "alpha" });

  // A second machine with its own MyFlow home.
  const otherHome = join(context.root, "other-home");
  const otherEnv = { ...context.env, MYFLOW_HOME: otherHome };
  await init({ cwd: context.repo, env: otherEnv, location: "home", remote: context.remotePath });
  const otherWorkstreams = join(otherHome, "repositories", ...IDENTITY, "workstreams");
  assert.equal(await readFile(join(otherWorkstreams, "alpha", "scope", "remote-only.md"), "utf8"), "from another machine\n");

  await rm(join(otherWorkstreams, "alpha", "scope", "remote-only.md"));
  await writeFile(join(otherWorkstreams, "alpha", "scope", "shared.md"), "local edit\n");
  const result = await pull({ cwd: context.repo, env: otherEnv });

  assert.ok(result.restored.includes(`${prefix}/alpha/scope/remote-only.md`));
  assert.equal(await readFile(join(otherWorkstreams, "alpha", "scope", "remote-only.md"), "utf8"), "from another machine\n");
  assert.equal(await readFile(join(otherWorkstreams, "alpha", "scope", "shared.md"), "utf8"), "local edit\n");
});

test("sync warns when the remote changed the same workstream since this machine last synced", async () => {
  const context = await fixture();
  await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
  await context.writeWorkstreamFile("alpha", "scope/scope.md", "v1\n");
  await sync({ cwd: context.repo, env: context.env, workstream: "alpha" });

  const otherEnv = { ...context.env, MYFLOW_HOME: join(context.root, "other-home") };
  await init({ cwd: context.repo, env: otherEnv, location: "home", remote: context.remotePath });
  await writeFile(join(context.root, "other-home", "repositories", ...IDENTITY, "workstreams", "alpha", "scope", "scope.md"), "other\n");
  await sync({ cwd: context.repo, env: otherEnv, workstream: "alpha" });

  await context.writeWorkstreamFile("alpha", "scope/scope.md", "v2\n");
  const result = await sync({ cwd: context.repo, env: context.env, workstream: "alpha" });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.match(result.results[0].warnings.join("\n"), /changed on the remote since the last sync/);
});

test("checkout mode self-ignores workstreams and leaves a committed repository map visible", async () => {
  const context = await fixture({ remote: false });
  await mkdir(join(context.repo, ".myflow"), { recursive: true });
  await writeFile(join(context.repo, ".myflow", "repository-map.md"), "# map\n");
  await git(context.repo, context.env, "add", ".myflow/repository-map.md");
  await git(context.repo, context.env, "commit", "--quiet", "-m", "map");
  await init({ cwd: context.repo, env: context.env, location: "checkout" });

  const resolved = resolveWorkstreamRoot(context.repo, { env: context.env });
  assert.equal(resolved.storeMode, "checkout");
  assert.equal(resolved.storeFallback, false);
  assert.equal(resolved.workstreamRoot, join(context.repo, ".myflow", "workstreams"));
  assert.equal(await readFile(join(context.repo, ".myflow", "workstreams", ".gitignore"), "utf8"), "*\n");

  await context.writeWorkstreamFile("alpha", "scope/scope.md", "scope\n", resolved.workstreamRoot);
  assert.equal(await git(context.repo, context.env, "status", "--porcelain"), "");
  await assert.rejects(git(context.repo, context.env, "check-ignore", ".myflow/repository-map.md"));
  assert.equal(await git(context.repo, context.env, "ls-files", ".myflow"), ".myflow/repository-map.md");

  const skipped = await sync({ cwd: context.repo, env: context.env, workstream: "alpha" });
  assert.equal(skipped.skipped, "checkout");
  await assert.rejects(stat(join(context.home, ".git")), { code: "ENOENT" });
});

test("without configuration, scripts inside the repository resolve checkout and scripts outside resolve home", async () => {
  const context = await fixture({ remote: false });
  const inside = resolveWorkstreamRoot(context.repo, {
    env: context.env,
    invokedPath: join(context.repo, ".agents", "skills", "myflow", "scripts", "cli.mjs"),
  });
  assert.equal(inside.storeMode, "checkout");
  assert.equal(inside.configured, false);

  const outside = resolveWorkstreamRoot(context.repo, { env: context.env, invokedPath: cli });
  assert.equal(outside.storeMode, "home");
  assert.equal(outside.workstreamRoot, context.workstreams);

  // The same through the real resolver, installed once inside the repository and once globally.
  const installed = join(context.repo, ".agents", "skills", "myflow", "scripts");
  await cp(scriptsDirectory, installed, { recursive: true });
  const local = JSON.parse((await execFile(process.execPath, [join(installed, "resolve-repository-map.mjs"), "discover", "--cwd", context.repo], { env: context.env })).stdout);
  assert.equal(local.storeMode, "checkout");
  assert.equal(local.workstreamRoot, join(context.repo, ".myflow", "workstreams"));
  const global = JSON.parse((await execFile(process.execPath, [resolver, "discover", "--cwd", context.repo], { env: context.env })).stdout);
  assert.equal(global.storeMode, "home");
  assert.equal(global.storeFallback, false);
  assert.equal(global.workstreamRoot, context.workstreams);
});

test("stage feedback is written under the workstream feedback folder in both modes", async () => {
  const context = await fixture({ remote: false });
  const feedback = (overrides = {}) => recordStageFeedback({
    repositoryRoot: context.repo,
    env: context.env,
    workstreamId: "alpha",
    attemptId: "attempt_1",
    attemptOrdinal: 1,
    canonicalStage: "Scope",
    status: "recorded",
    rating: "smooth",
    hostCapability: "structured",
    source: "scope",
    idempotencyKey: "feedback-1",
    ...overrides,
  });

  await init({ cwd: context.repo, env: context.env, location: "home", remote: null });
  const home = await feedback();
  assert.equal(home.path, join(context.workstreams, "alpha", "feedback", "events.jsonl"));
  assert.match(home.privateRef, /^feedback\/events\.jsonl#feedback_/);

  await init({ cwd: context.repo, env: context.env, location: "checkout" });
  const checkout = await feedback();
  assert.equal(checkout.path, join(context.repo, ".myflow", "workstreams", "alpha", "feedback", "events.jsonl"));
  assert.match(checkout.privateRef, /^feedback\/events\.jsonl#feedback_/);
});

test("an unwritable home falls back to checkout with storeFallback", { skip: process.getuid?.() === 0 }, async () => {
  const context = await fixture({ remote: false });
  await init({ cwd: context.repo, env: context.env, location: "home", remote: null });
  await chmod(context.home, 0o500);
  try {
    const resolved = resolveWorkstreamRoot(context.repo, { env: context.env });
    assert.equal(resolved.storeMode, "checkout");
    assert.equal(resolved.storeFallback, true);
    assert.equal(resolved.workstreamRoot, join(context.repo, ".myflow", "workstreams"));

    await context.writeWorkstreamFile("alpha", "scope/scope.md", "scope\n", resolved.workstreamRoot);
    const report = await status({ cwd: context.repo, env: context.env });
    assert.equal(report.storeFallback, true);
    assert.deepEqual(report.needsImport, ["alpha"]);
  } finally {
    await chmod(context.home, 0o700);
  }
});

test("import keeps checkout copies when the push fails and removes them after a successful push", async () => {
  const context = await fixture();
  await init({ cwd: context.repo, env: context.env, location: "home", remote: context.remotePath });
  const checkoutRoot = join(context.repo, ".myflow", "workstreams");
  await context.writeWorkstreamFile("alpha", "scope/scope.md", "scope\n", checkoutRoot);
  await context.writeWorkstreamFile("beta", "plan/plan.md", "plan\n", checkoutRoot);

  const before = await status({ cwd: context.repo, env: context.env });
  assert.deepEqual(before.needsImport, ["alpha", "beta"]);

  const hook = join(context.remotePath, "hooks", "pre-receive");
  await writeFile(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const failed = await importWorkstreams({ cwd: context.repo, env: context.env });
  assert.equal(failed.ok, false);
  assert.equal(await readFile(join(checkoutRoot, "alpha", "scope", "scope.md"), "utf8"), "scope\n");
  assert.equal(await readFile(join(checkoutRoot, "beta", "plan", "plan.md"), "utf8"), "plan\n");

  await rm(hook);
  const imported = await importWorkstreams({ cwd: context.repo, env: context.env });
  assert.equal(imported.ok, true, JSON.stringify(imported));
  assert.deepEqual(imported.results.map(({ workstream, status: result }) => [workstream, result]), [
    ["alpha", "imported"],
    ["beta", "imported"],
  ]);
  await assert.rejects(stat(join(checkoutRoot, "alpha")), { code: "ENOENT" });
  await assert.rejects(stat(join(checkoutRoot, "beta")), { code: "ENOENT" });
  const files = await context.remoteFiles();
  assert.ok(files.includes(`${prefix}/alpha/scope/scope.md`));
  assert.ok(files.includes(`${prefix}/beta/plan/plan.md`));

  const after = await status({ cwd: context.repo, env: context.env });
  assert.equal(after.storeMode, "home");
  assert.deepEqual(after.needsImport, []);
  assert.deepEqual(after.unsynced, []);
});

test("a worktree and its main checkout resolve the same workstream root", async () => {
  const context = await fixture({ remote: false });
  await init({ cwd: context.repo, env: context.env, location: "home", remote: null });
  const worktree = join(context.root, "project-worktree");
  await git(context.repo, context.env, "worktree", "add", "--quiet", "-b", "feature", worktree);

  const main = resolveWorkstreamRoot(context.repo, { env: context.env });
  const linked = resolveWorkstreamRoot(worktree, { env: context.env });
  assert.equal(main.workstreamRoot, context.workstreams);
  assert.equal(linked.workstreamRoot, main.workstreamRoot);
  assert.equal(linked.storeMode, "home");
});

test("a global install with no configuration behaves as home without a remote", async () => {
  const context = await fixture({ remote: false });
  const resolved = resolveWorkstreamRoot(context.repo, { env: context.env });
  assert.equal(resolved.configured, false);
  assert.equal(resolved.storeMode, "home");
  assert.equal(resolved.remote, null);

  await context.writeWorkstreamFile("alpha", "scope/scope.md", "scope\n");
  const result = await sync({ cwd: context.repo, env: context.env, workstream: "alpha" });
  assert.equal(result.results[0].status, "committed");
  assert.equal(await git(context.home, context.env, "remote"), "");
  await assert.rejects(stat(join(context.home, "config", "myflow.json")), { code: "ENOENT" });

  const report = await status({ cwd: context.repo, env: context.env });
  assert.equal(report.storeMode, "home");
  assert.equal(report.remote, null);
  assert.deepEqual(report.unsynced, []);
});

test("init archives a foreign store Git directory before adopting the folder", async () => {
  const context = await fixture({ remote: false });
  const legacyArtifacts = `repositories/${IDENTITY.join("/")}/legacy-artifacts`;
  await mkdir(join(context.home, legacyArtifacts), { recursive: true });
  await writeFile(join(context.home, legacyArtifacts, "memory.md"), "memory\n");
  await git(context.home, context.env, "init", "--quiet", "-b", "main");
  await git(context.home, context.env, "add", `${legacyArtifacts}/memory.md`);
  await git(context.home, context.env, "commit", "--quiet", "-m", "safety net");

  const result = await init({
    cwd: context.repo,
    env: context.env,
    location: "home",
    remote: null,
    now: new Date("2026-09-17T12:00:00Z"),
  });
  assert.equal(result.archivedGit, `${context.home}-safety-net-git-2026-09-17.tgz`);
  await stat(result.archivedGit);
  assert.equal(await git(context.home, context.env, "config", "--get", "myflow.store"), "true");
  assert.equal((await git(context.home, context.env, "log", "--format=%s")).includes("safety net"), false);
  assert.ok((await git(context.home, context.env, "ls-tree", "-r", "--name-only", "main")).split("\n").includes(`${legacyArtifacts}/memory.md`));

  // Adopting again is idempotent and does not archive the MyFlow store.
  const again = await init({ cwd: context.repo, env: context.env, location: "home", remote: null });
  assert.equal(again.archivedGit, null);
});

test("sync refuses a foreign store Git directory until init adopts it", async () => {
  const context = await fixture({ remote: false });
  await mkdir(context.home, { recursive: true });
  await git(context.home, context.env, "init", "--quiet", "-b", "main");
  await context.writeWorkstreamFile("alpha", "scope/scope.md", "scope\n");
  const result = await sync({ cwd: context.repo, env: context.env, workstream: "alpha" });
  assert.equal(result.ok, false);
  assert.match(result.results[0].error, /myflow artifacts init/);
});
