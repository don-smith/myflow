/**
 * A temporary machine for `setup` and `doctor` tests: a home folder, a Codex
 * home, a MyFlow home, a skill set copied from this repository's `skills/`,
 * and a PATH that holds only `node` and `git`. Nothing here reads or writes
 * the developer's real home folder, agent folders or Git configuration.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repositorySkills = new URL("../../skills/", import.meta.url).pathname;
const gitPath = execFileSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();

export function createMachine(prefix) {
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  const home = join(scratch, "home");
  mkdirSync(home);

  // The released shape: README.md beside skills/, with no tests.
  const skillSet = join(scratch, "skillset");
  cpSync(repositorySkills, join(skillSet, "skills"), {
    recursive: true,
    filter: (source) => !/\.test\./.test(source) && !source.endsWith("release.json"),
  });
  writeFileSync(join(skillSet, "README.md"), "# MyFlow skill set\n");

  const tools = join(scratch, "tools");
  mkdirSync(tools);
  symlinkSync(process.execPath, join(tools, "node"));
  symlinkSync(gitPath, join(tools, "git"));

  writeFileSync(join(scratch, "gitconfig"), "[gc]\n\tauto = 0\n");
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) =>
      !name.startsWith("MYFLOW_") && !name.startsWith("GIT_") && !name.startsWith("CLAUDE") && !name.startsWith("CODEX")),
  );
  Object.assign(env, {
    HOME: home,
    USERPROFILE: home,
    CODEX_HOME: join(home, ".codex"),
    MYFLOW_HOME: join(home, ".myflow"),
    PATH: tools,
    SHELL: "/bin/bash",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: join(scratch, "gitconfig"),
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
  });

  const cli = join(skillSet, "skills", "myflow", "scripts", "cli.mjs");
  const skillNames = readdirSync(join(skillSet, "skills"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  /** Runs the skill set's `cli.mjs` with this machine's environment. */
  function myflow(args, { cwd = scratch, env: extra = {} } = {}) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd,
      env: { ...env, ...extra },
      encoding: "utf8",
      timeout: 60_000,
    });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr };
  }

  /** A Git repository with an `origin`, outside the skill set. */
  function repository(name = "project") {
    const root = join(scratch, name);
    mkdirSync(root);
    const git = (...args) => execFileSync("git", args, { cwd: root, env, stdio: "ignore" });
    git("init", "--quiet", "-b", "main");
    git("remote", "add", "origin", `https://github.com/acme/${name}.git`);
    writeFileSync(join(root, "README.md"), "product\n");
    git("add", "README.md");
    git("commit", "--quiet", "-m", "initial");
    return root;
  }

  return {
    scratch,
    home,
    skillSet,
    tools,
    env,
    cli,
    skillNames,
    myflow,
    repository,
    remove: () => rmSync(scratch, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }),
  };
}
