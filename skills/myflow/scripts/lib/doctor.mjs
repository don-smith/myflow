/**
 * `myflow doctor`: whether this machine is ready to use the MyFlow skill set
 * this file belongs to, and how to fix each problem.
 *
 * The report is `{ ok, root, checks }`. Each check is `{ id, status, detail,
 * fix }`: `status` is `ok`, `warn`, `fail` or `unknown`, and `fix` is empty
 * when there is nothing to do. `ok` is false when any check fails.
 *
 * | Id                 | Fails when                                                    | Warns when                                  |
 * |--------------------|---------------------------------------------------------------|---------------------------------------------|
 * | `runtime.node`     | Node.js is older than 24                                      |                                             |
 * | `runtime.git`      | `git` is not on the PATH                                      |                                             |
 * | `command.wrapper`  | no `myflow`, or one that is not this skill set's              |                                             |
 * | `command.path`     | `myflow` does not resolve on the PATH                         |                                             |
 * | `links.<folder>`   | a skill is not linked, or its name is taken by another entry | a stale link into this skill set remains     |
 * | `installs.<agent>` |                                                               | a plugin or package install duplicates MyFlow |
 * | `config.file`      | the MyFlow configuration is missing or invalid                | it records another skill set                |
 * | `store.writable`   | the artifact store does not resolve, or is not writable       | the store fell back to the checkout         |
 * | `access.<agent>`   |                                                               | an agent may not reach the MyFlow home      |
 * | `version`          |                                                               | the release was edited, or is unknown       |
 * | `repository.map`   |                                                               | the repository has no map                   |
 *
 * Everything that differs between machines is injectable: `root`, `cwd`,
 * `env` (`HOME`, the Codex home, `MYFLOW_HOME`, `PATH`, `SHELL`) and
 * `nodeVersion`. Agent folders and settings come from `agent-folders.mjs`.
 */
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdtempSync, readFileSync, realpathSync, rmdirSync, statSync } from "node:fs";
import { basename, delimiter, dirname, join, resolve } from "node:path";

import {
  agentSkillFolders,
  claudeAccess,
  claudeMyflowPlugins,
  codexAccess,
  codexMyflowPlugins,
  piMyflowPackages,
  userHome,
} from "./agent-folders.mjs";
import { myflowConfigPath, repositoryStoreDirectory } from "./myflow-home.mjs";
import { resolveRepositoryContext } from "./repository-context.mjs";
import { nodeVersionProblem } from "./runtime.mjs";
import { cliPath, defaultBinFolder, inspectSkillFolder, myflowHomeFor, readWrapper, skillNames, skillSetRoot } from "./setup.mjs";
import { resolveVersion } from "./version.mjs";

function check(id, status, detail, fix = "") {
  return { id, status, detail, fix };
}

/** The first executable called `name` on `path`, or null. */
function onPath(name, path = "") {
  for (const folder of path.split(delimiter)) {
    if (!folder) continue;
    const candidate = join(folder, name);
    try {
      accessSync(candidate, constants.X_OK);
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      // Not here.
    }
  }
  return null;
}

function realOrSelf(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/** Shows `path` with a leading home folder as `~`. */
function tilde(path, home) {
  return path === home ? "~" : path.startsWith(`${home}/`) ? `~/${path.slice(home.length + 1)}` : path;
}

function setupCommand(root) {
  return `node "${cliPath(root)}" setup`;
}

/** The line that puts `bin` on the PATH, and the profile file it belongs in. */
function profileLine(bin, env) {
  const home = userHome(env);
  const shown = bin.startsWith(`${home}/`) ? `$HOME/${bin.slice(home.length + 1)}` : bin;
  const shell = basename(env.SHELL ?? "");
  if (shell === "fish") return `Add \`fish_add_path ${shown}\` to ~/.config/fish/config.fish, then open a new terminal.`;
  const profile = shell === "zsh" ? "~/.zshrc" : shell === "bash" ? "~/.bashrc" : "~/.profile";
  return `Add \`export PATH="${shown}:$PATH"\` to ${profile}, then open a new terminal.`;
}

function runtimeChecks(nodeVersion, env) {
  const problem = nodeVersionProblem(nodeVersion);
  const checks = [
    problem
      ? check("runtime.node", "fail", problem, "Install Node.js 24 or later and make it the `node` on your PATH.")
      : check("runtime.node", "ok", `Node.js ${String(nodeVersion).replace(/^v/, "")}`),
  ];
  const git = onPath("git", env.PATH);
  const version = git ? spawnSync(git, ["--version"], { encoding: "utf8" }) : undefined;
  checks.push(git && version.status === 0
    ? check("runtime.git", "ok", version.stdout.trim())
    : check("runtime.git", "fail", "git is not on the PATH.", "Install Git and make sure `git` is on your PATH."));
  return checks;
}

function commandChecks(root, env) {
  const expected = realOrSelf(cliPath(root));
  const bin = defaultBinFolder(env);
  const onThePath = onPath("myflow", env.PATH);
  const candidate = onThePath ?? (existsSync(join(bin, "myflow")) ? join(bin, "myflow") : null);
  const checks = [];

  if (!candidate) {
    checks.push(check("command.wrapper", "fail", `No myflow command is on the PATH or in ${bin}.`,
      `Run \`${setupCommand(root)}\` to write the wrapper.`));
  } else {
    const wrapper = readWrapper(candidate);
    if (wrapper.kind === "wrapper" && wrapper.cli && realOrSelf(wrapper.cli) === expected) {
      checks.push(check("command.wrapper", "ok", `${candidate} runs ${cliPath(root)}`));
    } else if (wrapper.kind === "wrapper") {
      checks.push(check("command.wrapper", "fail",
        `${candidate} runs ${wrapper.cli ?? "an unreadable path"}, not this skill set's ${cliPath(root)}.`,
        `Run \`${setupCommand(root)}\` to point the wrapper at this skill set.`));
    } else if (realOrSelf(candidate) === expected) {
      checks.push(check("command.wrapper", "ok", `${candidate} links to ${cliPath(root)}`));
    } else {
      checks.push(check("command.wrapper", "fail",
        `${candidate} was not written by setup and does not run this skill set.`,
        `Remove or rename ${candidate}, then run \`${setupCommand(root)}\`. Or run setup with --bin <folder> for a folder earlier on your PATH.`));
    }
  }

  if (onThePath) {
    checks.push(check("command.path", "ok", `myflow resolves to ${onThePath}`));
  } else if (candidate) {
    checks.push(check("command.path", "fail", `${dirname(candidate)} is not on the PATH, so agents cannot run myflow.`,
      profileLine(dirname(candidate), env)));
  } else {
    checks.push(check("command.path", "fail", "myflow does not resolve on the PATH.",
      `Run \`${setupCommand(root)}\`. ${profileLine(bin, env)}`));
  }
  return checks;
}

function linkChecks(root, env) {
  const names = skillNames(root);
  const home = userHome(env);
  return agentSkillFolders(env).map((folder) => {
    const id = `links.${folder.id}`;
    const who = folder.agents.join(" and ");
    if (!folder.inUse) return check(id, "ok", `Skipped: ${who} not found in this home folder.`);
    const found = inspectSkillFolder(folder.path, root, names);
    const where = tilde(folder.path, home);
    const problems = [];
    const fixes = [];
    if (found.missing.length > 0) {
      problems.push(`not linked in ${where}: ${found.missing.join(", ")}`);
      fixes.push(`Run \`${setupCommand(root)}\`.`);
    }
    if (found.conflicts.length > 0) {
      problems.push(`taken by another entry: ${found.conflicts.map(({ name, target }) => (target ? `${name} -> ${target}` : name)).join(", ")}`);
      fixes.push(`Move or remove ${found.conflicts.map(({ path }) => tilde(path, home)).join(", ")}, then run \`${setupCommand(root)}\`.`);
    }
    if (found.stale.length > 0) {
      problems.push(`stale links to skills this skill set no longer has: ${found.stale.map(({ name }) => name).join(", ")}`);
      fixes.push(`Remove ${found.stale.map(({ path }) => tilde(path, home)).join(", ")}.`);
    }
    if (problems.length === 0) {
      return check(id, "ok", `All ${names.length} skills are linked in ${where} for ${who}, from ${join(root, "skills")}.`);
    }
    const status = found.missing.length > 0 || found.conflicts.length > 0 ? "fail" : "warn";
    return check(id, status, `${who}: ${problems.join("; ")}.`, fixes.join(" "));
  });
}

function installChecks(env) {
  const home = userHome(env);
  const checks = [];
  const claude = claudeMyflowPlugins(env);
  checks.push(claude.found.length > 0
    ? check("installs.claude", "warn",
      `Claude Code also has the MyFlow plugin installed (${claude.found.join(", ")}), so it loads MyFlow twice.`,
      `Uninstall it in Claude Code (\`claude plugin uninstall ${claude.found[0]}\`), then run \`myflow doctor\` again.`)
    : check("installs.claude", "ok", claude.inUse ? "No MyFlow plugin in Claude Code." : "Skipped: Claude Code not found in this home folder."));

  const pi = piMyflowPackages(env);
  checks.push(pi.found.length > 0
    ? check("installs.pi", "warn", `Pi also has a MyFlow package (${pi.found.join(", ")}), so it loads MyFlow twice.`,
      `Remove ${pi.found.map((entry) => `"${entry}"`).join(", ")} from \`packages\` in ${tilde(pi.path, home)}.`)
    : check("installs.pi", "ok", pi.inUse ? "No MyFlow package in Pi." : "Skipped: Pi not found in this home folder."));

  const codex = codexMyflowPlugins(env);
  if (!codex.checked) {
    checks.push(check("installs.codex", "unknown", `Not checked: Codex has no plugins folder at ${tilde(codex.path, home)}.`));
  } else if (codex.found.length > 0) {
    checks.push(check("installs.codex", "warn", `Codex also has a MyFlow plugin (${codex.found.map((path) => tilde(path, home)).join(", ")}).`,
      "Uninstall the MyFlow plugin in Codex, then run `myflow doctor` again."));
  } else {
    checks.push(check("installs.codex", "ok", "No MyFlow plugin in Codex."));
  }
  return checks;
}

function configCheck(root, env) {
  const path = myflowConfigPath(myflowHomeFor(env));
  const shown = tilde(path, userHome(env));
  let config;
  try {
    config = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    return error.code === "ENOENT"
      ? check("config.file", "fail", `${shown} does not exist.`, `Run \`${setupCommand(root)}\` to create it.`)
      : check("config.file", "fail", `${shown} cannot be read as JSON: ${error.message}`, `Fix or remove ${shown}, then run \`${setupCommand(root)}\`.`);
  }
  const folder = config?.skillSet?.folder;
  if (folder === root) return check("config.file", "ok", `${shown} records this skill set.`);
  return check("config.file", "warn",
    folder ? `${shown} records the skill set ${folder}, not ${root}.` : `${shown} does not record a skill set folder.`,
    `Run \`${setupCommand(root)}\` to record this skill set.`);
}

function writableFolder(path) {
  let current = path;
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
  try {
    rmdirSync(mkdtempSync(join(current, ".myflow-write-probe-")));
    return true;
  } catch {
    return false;
  }
}

async function storeCheck(root, cwd, env, inRepository) {
  const home = myflowHomeFor(env);
  if (!inRepository) {
    return writableFolder(home)
      ? check("store.writable", "ok", `The MyFlow home ${home} is writable. Run doctor with --cwd <repository> to check a repository's store.`)
      : check("store.writable", "fail", `The MyFlow home ${home} is not writable.`, `Make ${home} writable, or set MYFLOW_HOME to a writable folder.`);
  }
  try {
    const { status } = await import("./artifact-store.mjs");
    const report = await status({ cwd, env: { ...env, MYFLOW_HOME: home }, invokedPath: cliPath(root) });
    if (report.storeFallback) {
      return check("store.writable", "warn",
        `The MyFlow home store is not writable, so artifacts fall back to the checkout at ${report.workstreamRoot}.`,
        `Make ${home} writable, or run \`myflow artifacts init --location checkout\` to choose the checkout on purpose.`);
    }
    return check("store.writable", "ok", `Artifacts are stored in ${report.storeMode} mode at ${report.workstreamRoot}.`);
  } catch (error) {
    return check("store.writable", "fail", `The artifact store does not resolve: ${error.message}`,
      `Run \`myflow artifacts status --cwd ${cwd}\` for details, then fix the configuration in ${tilde(myflowConfigPath(home), userHome(env))}.`);
  }
}

function accessChecks(root, env) {
  const home = userHome(env);
  const target = myflowHomeFor(env);
  const shownTarget = tilde(target, home);
  const readme = join(root, "README.md");
  const checks = [];

  const claude = claudeAccess(target, env);
  if (!claude.inUse) checks.push(check("access.claude", "ok", "Skipped: Claude Code not found in this home folder."));
  else if (claude.state === "covered") checks.push(check("access.claude", "ok", `Claude Code may work in ${shownTarget}.`));
  else {
    checks.push(check("access.claude", "warn",
      claude.state === "invalid"
        ? `${tilde(claude.path, home)} cannot be read as JSON, so Claude Code's access to ${shownTarget} is not known.`
        : `Claude Code's permissions.additionalDirectories does not include ${shownTarget}, so it asks before each artifact write.`,
      `Add ${shownTarget} to permissions.additionalDirectories in ${tilde(claude.path, home)}: { "permissions": { "additionalDirectories": ["${shownTarget}"] } }`));
  }

  const codex = codexAccess(target, env);
  const codexFix = `In ${tilde(codex.path, home)}, under [sandbox_workspace_write], set writable_roots = ["${target}"] and network_access = true.`;
  if (!codex.inUse) checks.push(check("access.codex", "ok", "Skipped: Codex not found in this home folder."));
  else if (codex.state === "full-access") checks.push(check("access.codex", "ok", "Codex runs without a sandbox (danger-full-access)."));
  else if (codex.state === "granted") checks.push(check("access.codex", "ok", `Codex's sandbox may write ${shownTarget} and reach the network.`));
  else if (codex.state === "unknown") {
    checks.push(check("access.codex", "unknown", `${tilde(codex.path, home)} sets writable_roots or network_access in a form this check cannot read.`, codexFix));
  } else {
    const missing = [
      codex.writable !== true ? `writable_roots does not include ${shownTarget}` : null,
      codex.network !== true ? "network_access is not true" : null,
    ].filter(Boolean);
    checks.push(check("access.codex", "warn",
      `Codex's sandbox: ${missing.join(" and ")}, so MyFlow stores artifacts in the checkout and cannot sync.`, codexFix));
  }

  checks.push(check("access.other", "unknown",
    "Pi and other agents keep no access setting this check can read.",
    `See "Let your agent reach the artifact store" in ${readme} for each agent's setting.`));
  return checks;
}

function versionCheck(root) {
  const version = resolveVersion({ skillsRoot: join(root, "skills") });
  const commit = version.commit ? version.commit.slice(0, 12) : "unknown";
  if (version.source === "release" && version.edited) {
    const count = version.editedFiles.length;
    return check("version", "warn",
      `MyFlow ${version.version}, edited since release ${commit} (${count} ${count === 1 ? "file" : "files"}): ${version.editedFiles.map(({ path, change }) => `${path} (${change})`).join(", ")}.`,
      "A maintainer runs `myflow intake` in a MyFlow clone to bring the edits into the repository, then releases again.");
  }
  if (version.source === "release") return check("version", "ok", `MyFlow ${version.version}, release ${commit}.`);
  if (version.source === "package") return check("version", "ok", `MyFlow ${version.version} from package.json, commit ${commit}.`);
  return check("version", "warn", `The MyFlow version is unknown: ${root} has no release manifest and no MyFlow package.json.`,
    "Install MyFlow from the skill set, a plugin or a clone, then run setup from there.");
}

function mapCheck(cwd, env, context) {
  if (!context) return check("repository.map", "ok", `Skipped: ${cwd} is not in a Git repository. Use --cwd <repository> to check one.`);
  const local = join(context.root, ".myflow", "repository-map.md");
  const global = join(repositoryStoreDirectory(context.identity, myflowHomeFor(env)), "repository-map.md");
  const found = [local, global].find((path) => existsSync(path));
  return found
    ? check("repository.map", "ok", `The repository map for ${context.root} is ${found}.`)
    : check("repository.map", "warn", `${context.root} has no repository map.`, "Run the MyFlow `onboard` skill in this repository to write one.");
}

/** Runs every check and returns `{ ok, root, cwd, checks }`. */
export async function doctor({
  root = skillSetRoot(),
  cwd = process.cwd(),
  env = process.env,
  nodeVersion = process.versions.node,
} = {}) {
  const directory = resolve(cwd);
  let context;
  try {
    context = resolveRepositoryContext(directory);
  } catch {
    context = undefined;
  }

  const checks = [
    ...runtimeChecks(nodeVersion, env),
    ...commandChecks(root, env),
    ...linkChecks(root, env),
    ...installChecks(env),
    configCheck(root, env),
    await storeCheck(root, directory, env, context !== undefined),
    ...accessChecks(root, env),
    versionCheck(root),
    mapCheck(directory, env, context),
  ];
  return { ok: !checks.some(({ status }) => status === "fail"), root, cwd: directory, checks };
}

