import assert from "node:assert/strict";
import { execFile as execFileCallback } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, readFile, readdir, readlink, realpath, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import {
  STORE_GITIGNORE,
  importWorkstreams,
  init,
  resolveWorkstreamRoot,
  status,
} from "../skills/myflow/scripts/lib/artifact-store.mjs";

const execFile = promisify(execFileCallback);
const cli = new URL("../skills/myflow/scripts/cli.mjs", import.meta.url).pathname;
const resolver = new URL("../skills/myflow/scripts/resolve-repository-map.mjs", import.meta.url).pathname;
const scriptsDirectory = new URL("../skills/myflow/scripts/", import.meta.url).pathname;
const IDENTITY = ["github.com", "acme", "widgets"];

async function git(cwd, env, ...args) {
  const { stdout } = await execFile("git", args, { cwd, env });
  return stdout.trim();
}

/** A temporary MyFlow home and product repository. */
async function fixture() {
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

  const storeRepository = join(home, "repositories", ...IDENTITY);
  const workstreams = join(storeRepository, "workstreams");
  const writeWorkstreamFile = async (id, relativePath, text, base = workstreams) => {
    const path = join(base, id, relativePath);
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, text);
    return path;
  };
  const config = async () => JSON.parse(await readFile(join(home, "config", "myflow.json"), "utf8"));
  return { root, home, env, repo, storeRepository, workstreams, writeWorkstreamFile, config };
}

async function runCli(context, ...args) {
  try {
    const { stdout } = await execFile(process.execPath, [cli, "artifacts", ...args, "--cwd", context.repo], { env: context.env });
    return JSON.parse(stdout);
  } catch (error) {
    if (error.stdout) return JSON.parse(error.stdout);
    throw error;
  }
}

test("the store .gitignore keeps its allowlist of paths shared across devices", () => {
  assert.match(STORE_GITIGNORE.split("\n")[0], /paths shared across devices/);
  assert.doesNotMatch(STORE_GITIGNORE, /synced/);
  for (const rule of [
    "*",
    "!/repositories/*/*/*/workstreams/**",
    "!/repositories/*/*/*/story/**",
    "!/repositories/local/*/story/**",
    "!/repositories/index.html",
    "/config/",
    "/repositories/**/observations/",
  ]) assert.ok(STORE_GITIGNORE.split("\n").includes(rule), rule);
});

test("init writes artifacts.location and the store .gitignore, and makes no Git repository", async () => {
  const context = await fixture();
  const initialized = await runCli(context, "init", "--location", "home");
  assert.equal(initialized.ok, true, JSON.stringify(initialized));
  assert.equal(initialized.location, "home");
  assert.equal(initialized.myflowHome, context.home);
  assert.deepEqual(await context.config(), { artifacts: { location: "home" } });
  assert.equal(await readFile(join(context.home, ".gitignore"), "utf8"), STORE_GITIGNORE);
  await assert.rejects(stat(join(context.home, ".git")), { code: "ENOENT" });
  for (const field of ["remote", "archivedGit", "restored", "result"]) assert.ok(!(field in initialized), field);
});

test("init keeps an existing .gitignore, a stored remote, and an existing store .git as they are", async () => {
  const context = await fixture();
  await mkdir(join(context.home, "config"), { recursive: true });
  await writeFile(join(context.home, ".gitignore"), "# mine\n");
  await writeFile(join(context.home, "config", "myflow.json"), JSON.stringify({
    artifacts: { location: "home", remote: "git@example.com:me/artifacts.git" },
    skillSet: { folder: "/skill-set" },
  }));
  await git(context.home, context.env, "init", "--quiet", "-b", "main");
  const head = await readFile(join(context.home, ".git", "HEAD"), "utf8");

  const initialized = await init({ env: context.env, location: "checkout" });
  assert.equal(initialized.ok, true);
  assert.equal(await readFile(join(context.home, ".gitignore"), "utf8"), "# mine\n");
  assert.deepEqual(await context.config(), {
    artifacts: { location: "checkout", remote: "git@example.com:me/artifacts.git" },
    skillSet: { folder: "/skill-set" },
  });

  const home = await init({ env: context.env, location: "home" });
  assert.equal(home.wroteGitignore, false);
  assert.equal(await readFile(join(context.home, ".gitignore"), "utf8"), "# mine\n");
  assert.equal(await readFile(join(context.home, ".git", "HEAD"), "utf8"), head);
  assert.equal((await context.config()).artifacts.remote, "git@example.com:me/artifacts.git");

  const again = await init({ env: context.env });
  assert.equal(again.location, "home", "without --location, init keeps the configured location");
});

test("status reports the store without remote or sync fields", async () => {
  const context = await fixture();
  await init({ env: context.env, location: "home" });
  const report = await runCli(context, "status");
  assert.deepEqual(report, {
    ok: true,
    storeMode: "home",
    storeFallback: false,
    configured: true,
    myflowHome: context.home,
    workstreamRoot: context.workstreams,
    needsImport: [],
  });
});

test("import copies checkout workstreams into the store, then removes the checkout copies", async () => {
  const context = await fixture();
  await init({ env: context.env, location: "home" });
  const checkoutRoot = join(context.repo, ".myflow", "workstreams");
  await context.writeWorkstreamFile("alpha", "scope/scope.md", "scope\n", checkoutRoot);
  await context.writeWorkstreamFile("beta", "plan/plan.md", "plan\n", checkoutRoot);
  assert.deepEqual((await status({ cwd: context.repo, env: context.env })).needsImport, ["alpha", "beta"]);

  const imported = await runCli(context, "import");
  assert.equal(imported.ok, true, JSON.stringify(imported));
  assert.deepEqual(imported.results, [
    { workstream: "alpha", status: "imported", path: join(context.workstreams, "alpha") },
    { workstream: "beta", status: "imported", path: join(context.workstreams, "beta") },
  ]);
  assert.equal(await readFile(join(context.workstreams, "alpha", "scope", "scope.md"), "utf8"), "scope\n");
  assert.equal(await readFile(join(context.workstreams, "beta", "plan", "plan.md"), "utf8"), "plan\n");
  await assert.rejects(stat(join(checkoutRoot, "alpha")), { code: "ENOENT" });
  await assert.rejects(stat(join(checkoutRoot, "beta")), { code: "ENOENT" });
  assert.deepEqual((await status({ cwd: context.repo, env: context.env })).needsImport, []);
  await assert.rejects(stat(join(context.home, ".git")), { code: "ENOENT" });
});

test("import refuses a workstream already in the store and imports the rest", async () => {
  const context = await fixture();
  await init({ env: context.env, location: "home" });
  const checkoutRoot = join(context.repo, ".myflow", "workstreams");
  await context.writeWorkstreamFile("alpha", "scope/scope.md", "checkout\n", checkoutRoot);
  await context.writeWorkstreamFile("beta", "plan/plan.md", "plan\n", checkoutRoot);
  await context.writeWorkstreamFile("alpha", "scope/scope.md", "store\n");

  const imported = await importWorkstreams({ cwd: context.repo, env: context.env });
  assert.equal(imported.ok, false);
  assert.deepEqual(imported.results.map(({ workstream, status: result }) => [workstream, result]), [
    ["alpha", "refused"],
    ["beta", "imported"],
  ]);
  assert.match(imported.results[0].error, /already exists/);
  assert.equal(await readFile(join(checkoutRoot, "alpha", "scope", "scope.md"), "utf8"), "checkout\n");
  assert.equal(await readFile(join(context.workstreams, "alpha", "scope", "scope.md"), "utf8"), "store\n");
  await assert.rejects(stat(join(checkoutRoot, "beta")), { code: "ENOENT" });

  const again = await runCli(context, "import", "--workstream", "alpha");
  assert.equal(again.ok, false);
  assert.equal(again.results[0].status, "refused");
});

test("import keeps a relative symlink inside a workstream relative, so it resolves in the store", async () => {
  const context = await fixture();
  await init({ env: context.env, location: "home" });
  const checkoutRoot = join(context.repo, ".myflow", "workstreams");
  await context.writeWorkstreamFile("alpha", "scope/scope.md", "scope\n", checkoutRoot);
  await mkdir(join(checkoutRoot, "alpha", "plan"), { recursive: true });
  await symlink("../scope/scope.md", join(checkoutRoot, "alpha", "plan", "alignment.md"));

  const imported = await importWorkstreams({ cwd: context.repo, env: context.env });
  assert.equal(imported.ok, true, JSON.stringify(imported));
  const link = join(context.workstreams, "alpha", "plan", "alignment.md");
  assert.equal(await readlink(link), "../scope/scope.md");
  assert.equal(await readFile(link, "utf8"), "scope\n");
});

async function countFiles(path) {
  try {
    return (await readdir(path, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).length;
  } catch (error) {
    if (error.code === "ENOENT") return 0;
    throw error;
  }
}

test("two concurrent imports of one workstream lose no files and leave no staging folder", async () => {
  const context = await fixture();
  await init({ env: context.env, location: "home" });
  const checkoutRoot = join(context.repo, ".myflow", "workstreams");
  const total = 400;
  for (let index = 0; index < total; index += 1) {
    await context.writeWorkstreamFile("alpha", `part-${index % 20}/note-${index}.md`, `note ${index}\n`.repeat(50), checkoutRoot);
  }

  const [first, second] = await Promise.all([
    importWorkstreams({ cwd: context.repo, env: context.env, workstream: "alpha" }),
    importWorkstreams({ cwd: context.repo, env: context.env, workstream: "alpha" }),
  ]);
  const statuses = [first, second].map(({ results }) => results[0].status);
  assert.equal(statuses.filter((result) => result === "imported").length, 1, JSON.stringify([first, second]));
  assert.ok(statuses.every((result) => ["imported", "refused", "failed"].includes(result)), JSON.stringify(statuses));
  assert.equal(await countFiles(join(context.workstreams, "alpha")), total);
  assert.deepEqual(await readdir(context.workstreams), ["alpha"]);
});

const asRoot = process.getuid?.() === 0;

test("a failed copy leaves no partial store copy, so a retry imports it", { skip: asRoot }, async () => {
  const context = await fixture();
  await init({ env: context.env, location: "home" });
  const checkoutRoot = join(context.repo, ".myflow", "workstreams");
  await context.writeWorkstreamFile("alpha", "scope/scope.md", "scope\n", checkoutRoot);
  const unreadable = await context.writeWorkstreamFile("alpha", "scope/zz-unreadable.md", "secret\n", checkoutRoot);
  await context.writeWorkstreamFile("beta", "plan/plan.md", "plan\n", checkoutRoot);
  await chmod(unreadable, 0o000);
  try {
    const failed = await importWorkstreams({ cwd: context.repo, env: context.env });
    assert.equal(failed.ok, false);
    assert.deepEqual(failed.results.map(({ workstream, status: result }) => [workstream, result]), [
      ["alpha", "failed"],
      ["beta", "imported"],
    ]);
    await assert.rejects(stat(join(context.workstreams, "alpha")), { code: "ENOENT" });
    assert.deepEqual(await readdir(context.workstreams), ["beta"]);
    assert.equal(await readFile(join(checkoutRoot, "alpha", "scope", "scope.md"), "utf8"), "scope\n");
  } finally {
    await chmod(unreadable, 0o644);
  }

  const retried = await importWorkstreams({ cwd: context.repo, env: context.env, workstream: "alpha" });
  assert.equal(retried.ok, true, JSON.stringify(retried));
  assert.equal(await readFile(join(context.workstreams, "alpha", "scope", "zz-unreadable.md"), "utf8"), "secret\n");
  assert.deepEqual(await readdir(context.workstreams), ["alpha", "beta"]);
});

test("a checkout copy that cannot be removed is imported with a warning, and the rest continue", { skip: asRoot }, async () => {
  const context = await fixture();
  await init({ env: context.env, location: "home" });
  const checkoutRoot = join(context.repo, ".myflow", "workstreams");
  await context.writeWorkstreamFile("alpha", "scope/scope.md", "scope\n", checkoutRoot);
  await context.writeWorkstreamFile("beta", "plan/plan.md", "plan\n", checkoutRoot);
  const readOnly = join(checkoutRoot, "alpha", "scope");
  await chmod(readOnly, 0o555);
  try {
    const imported = await importWorkstreams({ cwd: context.repo, env: context.env });
    assert.deepEqual(imported.results.map(({ workstream, status: result }) => [workstream, result]), [
      ["alpha", "imported"],
      ["beta", "imported"],
    ]);
    assert.match(imported.results[0].warning, /could not remove the checkout copy/);
    assert.equal(imported.results[1].warning, undefined);
    assert.equal(await readFile(join(context.workstreams, "alpha", "scope", "scope.md"), "utf8"), "scope\n");
    assert.equal(await readFile(join(context.workstreams, "beta", "plan", "plan.md"), "utf8"), "plan\n");
    await assert.rejects(stat(join(checkoutRoot, "beta")), { code: "ENOENT" });
  } finally {
    await chmod(readOnly, 0o755);
  }
});

test("import needs the home store", async () => {
  const context = await fixture();
  await init({ env: context.env, location: "checkout" });
  await assert.rejects(importWorkstreams({ cwd: context.repo, env: context.env }), { code: "IMPORT_UNAVAILABLE" });
});

test("a global install with no configuration behaves as home and writes no configuration", async () => {
  const context = await fixture();
  const resolved = resolveWorkstreamRoot(context.repo, { env: context.env });
  assert.equal(resolved.configured, false);
  assert.equal(resolved.storeMode, "home");
  assert.ok(!("remote" in resolved));

  const report = await status({ cwd: context.repo, env: context.env });
  assert.equal(report.storeMode, "home");
  assert.equal(report.configured, false);
  await assert.rejects(stat(join(context.home, "config", "myflow.json")), { code: "ENOENT" });
});

test("a stored artifacts.remote is ignored when the store resolves", async () => {
  const context = await fixture();
  await mkdir(join(context.home, "config"), { recursive: true });
  await writeFile(join(context.home, "config", "myflow.json"), JSON.stringify({
    artifacts: { location: "home", remote: join(context.root, "missing-remote.git") },
  }));
  const report = await runCli(context, "status");
  assert.equal(report.ok, true);
  assert.equal(report.storeMode, "home");
  assert.equal(report.configured, true);
  assert.ok(!("remote" in report));
});

test("checkout mode self-ignores workstreams and leaves a committed repository map visible", async () => {
  const context = await fixture();
  await mkdir(join(context.repo, ".myflow"), { recursive: true });
  await writeFile(join(context.repo, ".myflow", "repository-map.md"), "# map\n");
  await git(context.repo, context.env, "add", ".myflow/repository-map.md");
  await git(context.repo, context.env, "commit", "--quiet", "-m", "map");
  await init({ env: context.env, location: "checkout" });

  const resolved = resolveWorkstreamRoot(context.repo, { env: context.env });
  assert.equal(resolved.storeMode, "checkout");
  assert.equal(resolved.storeFallback, false);
  assert.equal(resolved.workstreamRoot, join(context.repo, ".myflow", "workstreams"));
  assert.equal(await readFile(join(context.repo, ".myflow", "workstreams", ".gitignore"), "utf8"), "*\n");

  await context.writeWorkstreamFile("alpha", "scope/scope.md", "scope\n", resolved.workstreamRoot);
  assert.equal(await git(context.repo, context.env, "status", "--porcelain"), "");
  await assert.rejects(git(context.repo, context.env, "check-ignore", ".myflow/repository-map.md"));
  assert.equal(await git(context.repo, context.env, "ls-files", ".myflow"), ".myflow/repository-map.md");

  await assert.rejects(stat(join(context.home, ".git")), { code: "ENOENT" });
});

test("without configuration, scripts inside the repository resolve checkout and scripts outside resolve home", async () => {
  const context = await fixture();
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

test("an unwritable home falls back to checkout with storeFallback", { skip: process.getuid?.() === 0 }, async () => {
  const context = await fixture();
  await init({ env: context.env, location: "home" });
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

test("a worktree and its main checkout resolve the same workstream root", async () => {
  const context = await fixture();
  await init({ env: context.env, location: "home" });
  const worktree = join(context.root, "project-worktree");
  await git(context.repo, context.env, "worktree", "add", "--quiet", "-b", "feature", worktree);

  const main = resolveWorkstreamRoot(context.repo, { env: context.env });
  const linked = resolveWorkstreamRoot(worktree, { env: context.env });
  assert.equal(main.workstreamRoot, context.workstreams);
  assert.equal(linked.workstreamRoot, main.workstreamRoot);
  assert.equal(linked.storeMode, "home");
});

