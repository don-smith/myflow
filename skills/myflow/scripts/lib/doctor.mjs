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
 * | `runtime.git`      | `git` is not on the PATH (it names the repository)            |                                             |
 * | `command.wrapper`  | no `myflow`, or one that is not this skill set's              | it runs an older Claude Code plugin version |
 * | `command.path`     | `myflow` does not resolve on the PATH                         |                                             |
 * | `links.<folder>`   | a skill is not linked, or its name is taken by another entry | a stale link into this skill set remains     |
 * | `installs.<agent>` |                                                               | links and a plugin or package both load MyFlow |
 * | `config.file`      | the MyFlow configuration is missing or invalid                | it records another skill set, or a stored   |
 * |                    |                                                               | `artifacts.remote` that MyFlow no longer uses |
 * | `store.writable`   | the artifact store does not resolve, or is not writable       | the store fell back to the checkout         |
 * |                    | (from `artifacts status`; MyFlow runs no Git on the store)    |                                             |
 * | `access.<agent>`   |                                                               | an agent may not reach the MyFlow home      |
 * | `version`          |                                                               | the release was edited, or is unknown       |
 * | `repository.map`   |                                                               | the repository has no map                   |
 *
 * Links are not needed when the folder's agents load MyFlow from a plugin or
 * package and no MyFlow link is there: `links.<folder>` is then ok, whatever
 * else holds a skill's name. When setup ran with `--no-links` (the
 * configuration records `skillSet.links: false`) and no plugin or package was
 * found for the folder's agents, `links.<folder>` is unknown: MyFlow may reach
 * them in a way this check cannot see. `installs.<agent>` warns only when an
 * agent has both links and a plugin or package.
 *
 * A Claude Code plugin keeps each version in its own folder. When this
 * MyFlow runs from a plugin folder that Claude Code no longer records, and a
 * recorded one holds MyFlow, `command.wrapper` warns and names setup from the
 * recorded folder.
 *
 * The MyFlow configuration is read once per run.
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
import { myflowConfigPath, myflowHome, repositoryStoreDirectory } from "./myflow-home.mjs";
import { resolveRepositoryContext } from "./repository-context.mjs";
import { nodeVersionProblem } from "./runtime.mjs";
import { cliPath, defaultBinFolder, inspectSkillFolder, isPackageRoot, readWrapper, skillNames, skillSetRoot } from "./setup.mjs";
import { resolveVersion, scanReleaseRoot } from "./version.mjs";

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

/**
 * The MyFlow configuration, read once: `{ path, state, value, message }`, where
 * `state` is `read`, `missing` or `invalid`.
 */
function readConfig(env) {
  const path = myflowConfigPath(myflowHome(env));
  try {
    return { path, state: "read", value: JSON.parse(readFileSync(path, "utf8")) };
  } catch (error) {
    return { path, state: error.code === "ENOENT" ? "missing" : "invalid", message: error.message };
  }
}

/** Whether setup last ran with `--no-links`. */
const ranWithoutLinks = (config) => config.value?.skillSet?.links === false;

/**
 * The setup command for `root`. `noLinks` adds `--no-links`, as when setup
 * last ran that way; `agent` limits it to one agent folder id.
 */
function setupCommand(root, { noLinks = false, agent } = {}) {
  return `node "${cliPath(root)}" setup${agent ? ` --agent ${agent}` : ""}${noLinks ? " --no-links" : ""}`;
}

/**
 * The Claude Code plugin folder that replaced `root`: set when `root` is a
 * plugin folder Claude Code no longer records, and a recorded one holds
 * MyFlow. Otherwise null.
 */
function newerPluginFolder(root, claude) {
  const real = realOrSelf(root);
  if (!isPackageRoot(root) || !real.startsWith(`${realOrSelf(claude.pluginsFolder)}/`)) return null;
  if (claude.installPaths.some((path) => realOrSelf(path) === real)) return null;
  return claude.installPaths.find((path) => existsSync(cliPath(path))) ?? null;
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

function commandChecks(root, env, noLinks, installs) {
  const expected = realOrSelf(cliPath(root));
  const bin = defaultBinFolder(env);
  const onThePath = onPath("myflow", env.PATH);
  const candidate = onThePath ?? (existsSync(join(bin, "myflow")) ? join(bin, "myflow") : null);
  const checks = [];

  if (!candidate) {
    checks.push(check("command.wrapper", "fail", `No myflow command is on the PATH or in ${bin}.`,
      `Run \`${setupCommand(root, { noLinks })}\` to write the wrapper.`));
  } else {
    const wrapper = readWrapper(candidate);
    const runsThis = wrapper.kind === "wrapper" && wrapper.cli && realOrSelf(wrapper.cli) === expected;
    const linksThis = wrapper.kind !== "wrapper" && realOrSelf(candidate) === expected;
    const newer = newerPluginFolder(root, installs.claude);
    if (newer && (runsThis || linksThis)) {
      checks.push(check("command.wrapper", "warn",
        `${candidate} runs MyFlow from ${root}, an older plugin version; Claude Code now loads the MyFlow plugin from ${newer}. Once Claude Code removes the old folder, myflow stops working.`,
        `Run \`${setupCommand(newer, { noLinks })}\` to point the wrapper at the new plugin folder.`));
    } else if (runsThis) {
      checks.push(check("command.wrapper", "ok", `${candidate} runs ${cliPath(root)}`));
    } else if (wrapper.kind === "wrapper") {
      checks.push(check("command.wrapper", "fail",
        `${candidate} runs ${wrapper.cli ?? "an unreadable path"}, not this skill set's ${cliPath(root)}.`,
        `Run \`${setupCommand(root, { noLinks })}\` to point the wrapper at this skill set.`));
    } else if (linksThis) {
      checks.push(check("command.wrapper", "ok", `${candidate} links to ${cliPath(root)}`));
    } else {
      checks.push(check("command.wrapper", "fail",
        `${candidate} was not written by setup and does not run this skill set.`,
        `Remove or rename ${candidate}, then run \`${setupCommand(root, { noLinks })}\`. Or run setup with --bin <folder> for a folder earlier on your PATH.`));
    }
  }

  if (onThePath) {
    checks.push(check("command.path", "ok", `myflow resolves to ${onThePath}`));
  } else if (candidate) {
    checks.push(check("command.path", "fail", `${dirname(candidate)} is not on the PATH, so agents cannot run myflow.`,
      profileLine(dirname(candidate), env)));
  } else {
    checks.push(check("command.path", "fail", "myflow does not resolve on the PATH.",
      `Run \`${setupCommand(root, { noLinks })}\`. ${profileLine(bin, env)}`));
  }
  return checks;
}

/** The MyFlow plugin and package installs, by the agent folder whose agents they serve. */
function pluginInstalls(env) {
  const claude = claudeMyflowPlugins(env);
  const pi = piMyflowPackages(env);
  const codex = codexMyflowPlugins(env);
  return { claude, pi, codex, byFolder: { claude: claude.found, agents: [...pi.found, ...codex.found] } };
}

/** Every agent skill folder, inspected against `root`. */
function inspectFolders(root, env) {
  const names = skillNames(root);
  return agentSkillFolders(env).map((folder) => {
    const found = folder.inUse ? inspectSkillFolder(folder.path, root, names) : undefined;
    return { ...folder, found, hasLinks: Boolean(found && (found.linked.length > 0 || found.outdated.length > 0)) };
  });
}

function linkChecks(root, env, config, folders, installs) {
  const names = skillNames(root);
  const home = userHome(env);
  const noLinks = ranWithoutLinks(config);
  return folders.map(({ id: folderId, agents, path, inUse, found, hasLinks }) => {
    const id = `links.${folderId}`;
    const who = agents.join(" and ");
    if (!inUse) return check(id, "ok", `Skipped: ${who} not found in this home folder.`);
    const where = tilde(path, home);
    const myflowLinks = [...found.linked, ...found.outdated.map(({ name }) => name)];
    const providers = installs.byFolder[folderId] ?? [];
    if (noLinks) {
      if (hasLinks) {
        return check(id, "warn", `Setup ran with --no-links, but MyFlow links remain in ${where}: ${myflowLinks.join(", ")}.`,
          `Remove those links from ${where} if a plugin or package gives ${who} MyFlow.`);
      }
      return providers.length > 0
        ? check(id, "ok", `No links in ${where}: setup ran with --no-links, and ${who} load MyFlow from a plugin or package (${providers.join(", ")}).`)
        : check(id, "unknown", `No links in ${where}: setup ran with --no-links, and no MyFlow plugin or package was found for ${who}.`,
          `If ${who} should use MyFlow, install it as a plugin or package, or run \`${setupCommand(root, { agent: folderId })}\` to link the skills.`);
    }
    if (providers.length > 0 && !hasLinks) {
      return check(id, "ok", `No links in ${where}: ${who} load MyFlow from a plugin or package (${providers.join(", ")}).`);
    }
    const problems = [];
    const fixes = [];
    if (found.missing.length > 0) {
      problems.push(`not linked in ${where}: ${found.missing.join(", ")}`);
      fixes.push(`Run \`${setupCommand(root, { noLinks })}\`.`);
    }
    if (found.outdated.length > 0) {
      problems.push(`linked to another MyFlow: ${found.outdated.map(({ name, target }) => `${name} -> ${target}`).join(", ")}`);
      fixes.push(`Run \`${setupCommand(root, { noLinks })}\` to repoint them.`);
    }
    if (found.conflicts.length > 0) {
      problems.push(`taken by another entry: ${found.conflicts.map(({ name, target }) => (target ? `${name} -> ${target}` : name)).join(", ")}`);
      fixes.push(`Move or remove ${found.conflicts.map(({ path: entry }) => tilde(entry, home)).join(", ")}, then run \`${setupCommand(root, { noLinks })}\`.`);
    }
    if (found.stale.length > 0) {
      problems.push(`stale links to skills this skill set no longer has: ${found.stale.map(({ name }) => name).join(", ")}`);
      fixes.push(`Remove ${found.stale.map(({ path: entry }) => tilde(entry, home)).join(", ")}.`);
    }
    if (problems.length === 0) {
      return check(id, "ok", `All ${names.length} skills are linked in ${where} for ${who}, from ${join(root, "skills")}.`);
    }
    const status = found.missing.length > 0 || found.outdated.length > 0 || found.conflicts.length > 0 ? "fail" : "warn";
    return check(id, status, `${who}: ${problems.join("; ")}.`, fixes.join(" "));
  });
}

/**
 * The fix for an agent that loads MyFlow both from links and from a plugin or
 * package. When this MyFlow is itself a plugin or package, the links are the
 * extra copy; when it is a skill set, either may go.
 */
function duplicateFix(root, where, uninstall) {
  const removeLinks = `remove the MyFlow links from ${where}, and use \`setup --no-links\` when you run setup again`;
  return isPackageRoot(root)
    ? `Keep the plugin or package: ${removeLinks}. Then run \`myflow doctor\` again.`
    : `Keep one copy: ${uninstall}, or keep the plugin or package and ${removeLinks}. Then run \`myflow doctor\` again.`;
}

function installChecks(root, env, folders, installs) {
  const home = userHome(env);
  const linked = Object.fromEntries(folders.map(({ id, hasLinks, path }) => [id, { hasLinks, where: tilde(path, home) }]));
  const checks = [];
  const { claude, pi, codex } = installs;

  if (claude.found.length > 0 && linked.claude?.hasLinks) {
    checks.push(check("installs.claude", "warn",
      `Claude Code has the MyFlow plugin (${claude.found.join(", ")}) and MyFlow links in ${linked.claude.where}, so it loads MyFlow twice.`,
      duplicateFix(root, linked.claude.where, `uninstall the plugin (\`claude plugin uninstall ${claude.found[0]}\`)`)));
  } else {
    checks.push(check("installs.claude", "ok", !claude.inUse
      ? "Skipped: Claude Code not found in this home folder."
      : claude.found.length > 0 ? `Claude Code loads MyFlow from its plugin (${claude.found.join(", ")}) only.` : "No MyFlow plugin in Claude Code."));
  }

  if (pi.found.length > 0 && linked.agents?.hasLinks) {
    checks.push(check("installs.pi", "warn",
      `Pi has a MyFlow package (${pi.found.join(", ")}) and MyFlow links in ${linked.agents.where}, so it loads MyFlow twice.`,
      duplicateFix(root, linked.agents.where, `remove ${pi.found.map((entry) => `"${entry}"`).join(", ")} from \`packages\` in ${tilde(pi.path, home)}`)));
  } else {
    checks.push(check("installs.pi", "ok", !pi.inUse
      ? "Skipped: Pi not found in this home folder."
      : pi.found.length > 0 ? `Pi loads MyFlow from its package (${pi.found.join(", ")}) only.` : "No MyFlow package in Pi."));
  }

  if (!codex.checked) {
    checks.push(check("installs.codex", "unknown", `Not checked: Codex has no plugins folder at ${tilde(codex.path, home)}.`));
  } else if (codex.found.length > 0 && linked.agents?.hasLinks) {
    checks.push(check("installs.codex", "warn",
      `Codex has a MyFlow plugin (${codex.found.map((path) => tilde(path, home)).join(", ")}) and MyFlow links in ${linked.agents.where}, so it loads MyFlow twice.`,
      duplicateFix(root, linked.agents.where, "uninstall the MyFlow plugin in Codex")));
  } else {
    checks.push(check("installs.codex", "ok", codex.found.length > 0 ? "Codex loads MyFlow from its plugin only." : "No MyFlow plugin in Codex."));
  }
  return checks;
}

/** `config.file` from the skill set check, warning as well on a stored `artifacts.remote`. */
function configCheck(root, env, config) {
  const found = skillSetConfigCheck(root, env, config);
  const remote = config.value?.artifacts?.remote;
  if (found.status === "fail" || !remote || remote === "none") return found;
  const shown = tilde(config.path, userHome(env));
  const detail = `artifacts.remote in ${shown} is no longer used; MyFlow does not sync. Sync the MyFlow home with your own tool.`;
  const fix = `Remove artifacts.remote from ${shown}.`;
  return found.status === "warn"
    ? check("config.file", "warn", `${found.detail} ${detail}`, `${found.fix} ${fix}`)
    : check("config.file", "warn", detail, fix);
}

function skillSetConfigCheck(root, env, config) {
  const noLinks = ranWithoutLinks(config);
  const shown = tilde(config.path, userHome(env));
  if (config.state === "missing") {
    return check("config.file", "fail", `${shown} does not exist.`, `Run \`${setupCommand(root, { noLinks })}\` to create it.`);
  }
  if (config.state === "invalid") {
    return check("config.file", "fail", `${shown} cannot be read as JSON: ${config.message}`, `Fix or remove ${shown}, then run \`${setupCommand(root, { noLinks })}\`.`);
  }
  const folder = config.value?.skillSet?.folder;
  if (folder === root) return check("config.file", "ok", `${shown} records this skill set.`);
  if (noLinks && folder === undefined && isPackageRoot(root)) {
    return check("config.file", "ok", `${shown} records a wrapper-only setup (--no-links); MyFlow runs from ${root}.`);
  }
  return check("config.file", "warn",
    folder ? `${shown} records the skill set ${folder}, not ${root}.` : `${shown} does not record a skill set folder.`,
    `Run \`${setupCommand(root, { noLinks })}\` to record this skill set.`);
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
  const home = myflowHome(env);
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
  const target = myflowHome(env);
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
  const codexFix = `In ${tilde(codex.path, home)}, under [sandbox_workspace_write], set writable_roots = ["${codex.root}"].`;
  if (!codex.inUse) checks.push(check("access.codex", "ok", "Skipped: Codex not found in this home folder."));
  else if (codex.state === "full-access") checks.push(check("access.codex", "ok", "Codex runs without a sandbox (danger-full-access)."));
  else if (codex.state === "granted") checks.push(check("access.codex", "ok", `Codex's sandbox may write ${shownTarget}.`));
  else if (codex.state === "linked") {
    checks.push(check("access.codex", "warn",
      `Codex's writable_roots reaches ${shownTarget} through a link, and Codex's sandbox does not start with a linked writable root.`,
      `In ${tilde(codex.path, home)}, under [sandbox_workspace_write], replace the linked folder in writable_roots with its real path, "${codex.root}".`));
  } else if (codex.state === "unknown") {
    checks.push(check("access.codex", "unknown", `${tilde(codex.path, home)} sets writable_roots in a form this check cannot read.`, codexFix));
  } else {
    checks.push(check("access.codex", "warn",
      `Codex's sandbox: writable_roots does not include ${tilde(codex.root, home)}, so MyFlow stores artifacts in the checkout.`, codexFix));
  }

  checks.push(check("access.other", "unknown",
    "Pi and other agents keep no access setting this check can read.",
    `See "Let your agent reach the artifact store" in ${readme} for each agent's setting.`));
  return checks;
}

function versionCheck(root) {
  let version;
  try {
    version = resolveVersion({ skillsRoot: join(root, "skills") });
  } catch (error) {
    return check("version", "warn", `The MyFlow version could not be read from ${root}: ${error.message}`,
      "Check that the skill set folder holds only regular files and folders, then run `myflow doctor` again.");
  }
  const commit = version.commit ? version.commit.slice(0, 12) : "unknown";
  if (version.source === "release" && version.edited) {
    const count = version.editedFiles.length;
    // Intake cannot take in a link or special file, so those are removed instead.
    const special = scanReleaseRoot(root).special.map(({ path }) => path);
    const regular = version.editedFiles.filter(({ path }) => !special.some((entry) => path === entry || path.startsWith(`${entry}/`)));
    const fixes = [
      special.length > 0
        ? `Remove ${special.join(", ")} from ${root}, or replace each with a regular file: they are links or special files, which intake cannot take in.`
        : null,
      regular.length > 0
        ? "A maintainer runs `myflow intake` in a MyFlow clone to bring the edits into the repository, then releases again."
        : null,
    ].filter(Boolean);
    return check("version", "warn",
      `MyFlow ${version.version}, edited since release ${commit} (${count} ${count === 1 ? "file" : "files"}): ${version.editedFiles.map(({ path, change }) => `${path} (${change})`).join(", ")}.`,
      fixes.join(" "));
  }
  if (version.source === "release") return check("version", "ok", `MyFlow ${version.version}, release ${commit}.`);
  if (version.source === "package") return check("version", "ok", `MyFlow ${version.version} from package.json, commit ${commit}.`);
  return check("version", "warn", `The MyFlow version is unknown: ${root} has no release manifest and no MyFlow package.json.`,
    "Install MyFlow from the skill set, a plugin or a clone, then run setup from there.");
}

function mapCheck(cwd, env, context) {
  if (!context) return check("repository.map", "ok", `Skipped: ${cwd} is not in a Git repository. Use --cwd <repository> to check one.`);
  const local = join(context.root, ".myflow", "repository-map.md");
  const global = join(repositoryStoreDirectory(context.identity, myflowHome(env)), "repository-map.md");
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

  const config = readConfig(env);
  const folders = inspectFolders(root, env);
  const installs = pluginInstalls(env);
  const checks = [
    ...runtimeChecks(nodeVersion, env),
    ...commandChecks(root, env, ranWithoutLinks(config), installs),
    ...linkChecks(root, env, config, folders, installs),
    ...installChecks(root, env, folders, installs),
    configCheck(root, env, config),
    await storeCheck(root, directory, env, context !== undefined),
    ...accessChecks(root, env),
    versionCheck(root),
    mapCheck(directory, env, context),
  ];
  return { ok: !checks.some(({ status }) => status === "fail"), root, cwd: directory, checks };
}

