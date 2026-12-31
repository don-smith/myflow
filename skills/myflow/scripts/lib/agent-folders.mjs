/**
 * Where agents look for skills and keep the settings MyFlow checks.
 *
 * This is the only MyFlow module that names an agent's folders or files.
 * `setup` and `doctor` ask it for paths and readings and never spell a
 * folder themselves, so an agent that moves its folders changes this file
 * only. Agent environment variables stay in `host-detection.mjs`.
 *
 * | Agent folder | Agents         | Skill folder        | Settings read                                                                 |
 * |--------------|----------------|---------------------|-------------------------------------------------------------------------------|
 * | `claude`     | Claude Code    | `~/.claude/skills`  | `~/.claude/settings.json`, `~/.claude/plugins/installed_plugins.json`         |
 * | `agents`     | Codex and Pi   | `~/.agents/skills`  | `<Codex home>/config.toml`, `<Codex home>/plugins`, `~/.pi/agent/settings.json` |
 *
 * Every reading takes an environment, so tests point `HOME` and the Codex
 * home at temporary folders. The Codex home is `~/.codex` unless the
 * variable `host-detection.mjs` names for it is set. Each reading returns what it found and never
 * throws for a missing or unreadable file.
 */
import { existsSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";

import { AGENT_HOME_VARIABLES } from "./host-detection.mjs";

/** The user's home folder: `HOME` from `env`, else the operating system's answer. */
export function userHome(env = process.env) {
  return env.HOME ? resolve(env.HOME) : homedir();
}

/** Shows `path` with a leading home folder as `~`. */
export function tilde(path, home) {
  return path === home ? "~" : path.startsWith(`${home}/`) ? `~/${path.slice(home.length + 1)}` : path;
}

/** The Codex home: its variable when set, else `~/.codex`. */
export function codexHome(env = process.env) {
  const configured = env[AGENT_HOME_VARIABLES.codex];
  return configured ? resolve(configured) : join(userHome(env), ".codex");
}

/** Every path this module knows, for one environment. */
export function agentPaths(env = process.env) {
  const home = userHome(env);
  const codex = codexHome(env);
  return {
    home,
    claude: {
      root: join(home, ".claude"),
      skills: join(home, ".claude", "skills"),
      settings: join(home, ".claude", "settings.json"),
      plugins: join(home, ".claude", "plugins"),
      installedPlugins: join(home, ".claude", "plugins", "installed_plugins.json"),
    },
    agents: { root: join(home, ".agents"), skills: join(home, ".agents", "skills") },
    codex: { root: codex, config: join(codex, "config.toml"), plugins: join(codex, "plugins") },
    pi: { root: join(home, ".pi"), settings: join(home, ".pi", "agent", "settings.json") },
  };
}

/** The agent folder ids `setup --agent` accepts. */
export const AGENT_FOLDER_IDS = Object.freeze(["claude", "agents"]);

/**
 * The skill folders MyFlow links into, in `AGENT_FOLDER_IDS` order:
 * `{ id, agents, path, inUse }`. A folder is in use when one of its agents
 * has left its own folder in the home folder.
 */
export function agentSkillFolders(env = process.env) {
  const paths = agentPaths(env);
  return [
    {
      id: "claude",
      agents: ["Claude Code"],
      path: paths.claude.skills,
      inUse: existsSync(paths.claude.root),
    },
    {
      id: "agents",
      agents: ["Codex", "Pi"],
      path: paths.agents.skills,
      inUse: [paths.agents.root, paths.codex.root, paths.pi.root].some((path) => existsSync(path)),
    },
  ];
}

function readTextOrNothing(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

function readJson(path) {
  return parseJson(readTextOrNothing(path));
}

function parseJson(text) {
  if (text === undefined) return { state: "missing" };
  try {
    return { state: "read", value: JSON.parse(text) };
  } catch {
    return { state: "invalid" };
  }
}

/** `~` and `$HOME` at the start of a configured path mean the home folder. */
function expandHome(path, home) {
  const text = String(path);
  if (text === "~" || text === "$HOME") return home;
  if (text.startsWith("~/")) return join(home, text.slice(2));
  if (text.startsWith("$HOME/")) return join(home, text.slice(6));
  return isAbsolute(text) ? resolve(text) : undefined;
}

function covers(folder, target) {
  return folder !== undefined && (target === folder || target.startsWith(`${folder}/`));
}

/** `path` with every link followed, also when its last folders do not exist yet. */
function followLinks(path) {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(followLinks(parent), basename(path));
  }
}

/**
 * Whether `path` goes through a link below the top level. Codex accepts a
 * top-level system link, such as macOS's `/tmp`, and refuses any deeper one.
 */
function goesThroughLink(path) {
  const [, top, ...rest] = path.split(sep);
  return followLinks(path) !== join(followLinks(`${sep}${top}`), ...rest);
}

/**
 * Whether Claude Code may work in `target` (the MyFlow home) outside a
 * project: `permissions.additionalDirectories` in its user settings.
 * Returns `{ inUse, state: "covered"|"missing"|"invalid", path, entries }`.
 */
export function claudeAccess(target, env = process.env) {
  return claudeAccessIn(readTextOrNothing(agentPaths(env).claude.settings), target, env);
}

/** `claudeAccess`, for settings that hold `text` (undefined for no file). */
export function claudeAccessIn(text, target, env = process.env) {
  const paths = agentPaths(env);
  const settings = parseJson(text);
  const base = { inUse: existsSync(paths.claude.root), path: paths.claude.settings };
  if (settings.state === "invalid") return { ...base, state: "invalid", entries: [] };
  const entries = settings.value?.permissions?.additionalDirectories;
  const list = Array.isArray(entries) ? entries.filter((entry) => typeof entry === "string") : [];
  const covered = list.some((entry) => covers(expandHome(entry, paths.home), target));
  return { ...base, state: covered ? "covered" : "missing", entries: list };
}

/**
 * The MyFlow plugin entries Claude Code has installed: keys starting with
 * `myflow@` in its installed plugins file. Returns `{ inUse, path, found,
 * installPaths, pluginsFolder }`: `installPaths` holds the absolute
 * `installPath` of each record (each plugin version has its own folder), and
 * `pluginsFolder` is the folder Claude Code keeps plugins in.
 */
export function claudeMyflowPlugins(env = process.env) {
  const paths = agentPaths(env);
  const installed = readJson(paths.claude.installedPlugins);
  const plugins = installed.value?.plugins ?? installed.value ?? {};
  const found = typeof plugins === "object" && plugins !== null && !Array.isArray(plugins)
    ? Object.keys(plugins).filter((key) => key.startsWith("myflow@"))
    : [];
  const installPaths = found
    .flatMap((key) => (Array.isArray(plugins[key]) ? plugins[key] : [plugins[key]]))
    .map((record) => record?.installPath)
    .filter((path) => typeof path === "string" && isAbsolute(path))
    .map((path) => resolve(path));
  return {
    inUse: existsSync(paths.claude.root),
    path: paths.claude.installedPlugins,
    found,
    installPaths,
    pluginsFolder: paths.claude.plugins,
  };
}

const NAMES_MYFLOW = /(^|[/:@\\])myflow([@/#.:\\]|$)/i;

/**
 * The Pi packages that name MyFlow, from `packages` in Pi's settings.
 * Returns `{ inUse, path, found }`.
 */
export function piMyflowPackages(env = process.env) {
  const paths = agentPaths(env);
  const settings = readJson(paths.pi.settings);
  const packages = Array.isArray(settings.value?.packages) ? settings.value.packages : [];
  const found = packages
    .map((entry) => (typeof entry === "string" ? entry : entry?.source))
    .filter((source) => typeof source === "string" && NAMES_MYFLOW.test(source));
  return { inUse: existsSync(paths.pi.root), path: paths.pi.settings, found };
}

function folderNamed(root, name, depth) {
  let entries;
  try {
    entries = readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const found = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const path = join(root, entry.name);
    if (entry.name.toLowerCase() === name) found.push(path);
    else if (depth > 1) found.push(...folderNamed(path, name, depth - 1));
  }
  return found;
}

/**
 * A MyFlow plugin in Codex: a `myflow` folder within three levels of its
 * plugins folder, or a `[plugins."myflow@…"]` table in its configuration.
 * Returns `{ checked, path, found }`; `checked` is false when Codex has no
 * plugins folder.
 */
export function codexMyflowPlugins(env = process.env) {
  const paths = agentPaths(env);
  const found = folderNamed(paths.codex.plugins, "myflow", 3);
  let config = "";
  try {
    config = readFileSync(paths.codex.config, "utf8");
  } catch {
    // No configuration, so no configured plugin.
  }
  for (const line of config.split("\n")) {
    const table = line.trim().match(/^\[plugins\.["']?(myflow@[^"'\]]*)/);
    if (table) found.push(`${paths.codex.config} [plugins."${table[1]}"]`);
  }
  return { checked: existsSync(paths.codex.plugins) || found.length > 0, path: paths.codex.plugins, found };
}

function tomlStrings(text) {
  return [...text.matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map((match) => match[1] ?? match[2]);
}

/**
 * Whether Codex's sandbox lets MyFlow write `target` (the MyFlow home), by a
 * line scan of `config.toml` in the Codex home: `sandbox_mode =
 * "danger-full-access"`, or `writable_roots` under `[sandbox_workspace_write]`.
 *
 * Returns `{ inUse, path, root, state, writable }`, where `state` is
 * `full-access`, `granted`, `linked`, `partial`, `missing` or `unknown`.
 * `unknown` means `writable_roots` is present but the scan cannot read its
 * value. Codex's sandbox does not start when a writable root goes through a
 * link, so `root` is the real path of `target`, the one to configure, and
 * `linked` means a root reaches `target` through a link.
 */
export function codexAccess(target, env = process.env) {
  return codexAccessIn(readTextOrNothing(agentPaths(env).codex.config), target, env);
}

/** `codexAccess`, for a `config.toml` that holds `text` (undefined for no file). */
export function codexAccessIn(text, target, env = process.env) {
  const paths = agentPaths(env);
  const root = followLinks(target);
  const base = { inUse: existsSync(paths.codex.root), path: paths.codex.config, root };
  if (text === undefined) return { ...base, state: "missing", writable: undefined };

  let table = "";
  let writable;
  let linked = false;
  let unreadable = false;
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/\s+#.*$/, "").trim();
    const header = line.match(/^\[([^\]]+)\]$/);
    if (header) {
      table = header[1].trim();
      continue;
    }
    const setting = line.match(/^([A-Za-z_]+)\s*=\s*(.*)$/);
    if (!setting) continue;
    const [, key, raw] = setting;
    if (key === "sandbox_mode" && table === "" && tomlStrings(raw)[0] === "danger-full-access") {
      return { ...base, state: "full-access", writable: true };
    }
    if (table !== "sandbox_workspace_write") continue;
    if (key === "writable_roots") {
      let value = raw;
      while (value.startsWith("[") && !value.includes("]") && index + 1 < lines.length) {
        index += 1;
        value += lines[index].replace(/\s+#.*$/, "");
      }
      if (!/^\[.*\]$/s.test(value.trim())) {
        unreadable = true;
        continue;
      }
      const covering = tomlStrings(value)
        .map((entry) => expandHome(entry, paths.home))
        .filter((folder) => folder !== undefined && covers(followLinks(folder), root));
      linked = covering.some(goesThroughLink);
      writable = covering.length > 0 && !linked;
    }
  }

  if (linked) return { ...base, state: "linked", writable };
  if (writable === true) return { ...base, state: "granted", writable };
  if (unreadable) return { ...base, state: "unknown", writable };
  if (writable === undefined) return { ...base, state: "missing", writable };
  return { ...base, state: "partial", writable };
}
