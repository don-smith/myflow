/**
 * `myflow setup`: prepare this machine to use the MyFlow skill set this file
 * belongs to.
 *
 * 1. Link each skill folder (`<root>/skills/<name>`) into every chosen agent
 *    skill folder from `agent-folders.mjs`. A link that already points at the
 *    same folder is kept. Any other entry with that name is a conflict: it is
 *    reported and never replaced.
 * 2. Report stale links: links into `<root>/skills/` whose skill is gone.
 *    They are not removed.
 * 3. Write the `myflow` wrapper into the bin folder (default `~/.local/bin`).
 *    A `myflow` that does not carry the wrapper marker is never replaced.
 * 4. Record `skillSet.folder` in the MyFlow configuration, keeping every
 *    other key.
 *
 * The result lists every action. With `dryRun` nothing is written, and the
 * actions say what a real run would do.
 */
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { AGENT_FOLDER_IDS, agentSkillFolders, userHome } from "./agent-folders.mjs";
import { myflowConfigPath } from "./myflow-home.mjs";

/** The comment that marks a `myflow` wrapper as one setup wrote and may replace. */
export const WRAPPER_MARKER = "myflow-setup-wrapper";

/** The skill set (or clone) this module belongs to: the folder that holds `skills/`, by real path. */
export function skillSetRoot() {
  return resolve(dirname(realpathSync(fileURLToPath(import.meta.url))), "../../../..");
}

/** The CLI a wrapper for `root` runs. */
export function cliPath(root) {
  return join(root, "skills", "myflow", "scripts", "cli.mjs");
}

/** The default bin folder for the wrapper: `~/.local/bin`. */
export function defaultBinFolder(env = process.env) {
  return join(userHome(env), ".local", "bin");
}

/** The MyFlow home for `env`: `MYFLOW_HOME`, else `~/.myflow` under `HOME`. */
export function myflowHomeFor(env = process.env) {
  return env.MYFLOW_HOME ? resolve(env.MYFLOW_HOME) : join(userHome(env), ".myflow");
}

/** The names of the skills in `root`: folders under `skills/` that hold a `SKILL.md`. */
export function skillNames(root) {
  return readdirSync(join(root, "skills"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, "skills", entry.name, "SKILL.md")))
    .map((entry) => entry.name)
    .sort();
}

function shellQuote(text) {
  return text.replace(/[\\"$`]/g, (character) => `\\${character}`);
}

/** The wrapper text for `root`. */
export function wrapperText(root) {
  return [
    "#!/bin/sh",
    `# ${WRAPPER_MARKER}: written by \`myflow setup\`. Setup replaces this file only while this line is here.`,
    `exec node "${shellQuote(cliPath(root))}" "$@"`,
    "",
  ].join("\n");
}

/**
 * Reads a `myflow` file: `{ kind: "wrapper", cli }` for a wrapper setup wrote
 * (`cli` is the path it runs, or null when unreadable), `{ kind: "foreign" }`
 * for anything else, or `{ kind: "missing" }`.
 */
export function readWrapper(path) {
  let text;
  try {
    if (lstatSync(path).isSymbolicLink()) return { kind: "foreign" };
    text = readFileSync(path, "utf8");
  } catch (error) {
    return error.code === "ENOENT" ? { kind: "missing" } : { kind: "foreign" };
  }
  if (!text.includes(WRAPPER_MARKER)) return { kind: "foreign" };
  const exec = text.match(/^exec node "((?:[^"\\]|\\.)*)"/m);
  return { kind: "wrapper", cli: exec ? exec[1].replace(/\\(.)/g, "$1") : null };
}

/**
 * Where an existing link points, as written: its target resolved against
 * the link's folder, without following further links.
 */
export function linkTarget(path) {
  return resolve(dirname(path), readlinkSync(path));
}

function sameFolder(path, target) {
  try {
    return realpathSync(path) === realpathSync(target);
  } catch {
    return false;
  }
}

/**
 * Inspects one agent skill folder against the skills in `root`. Returns
 * `{ linked, missing, conflicts, stale }`: names already linked here, names
 * with no entry, `{ name, path, target? }` entries that belong to something
 * else, and `{ name, path, target }` links into `root` whose skill is gone.
 */
export function inspectSkillFolder(folder, root, names = skillNames(root)) {
  const skillsFolder = join(root, "skills");
  const result = { linked: [], missing: [], conflicts: [], stale: [] };
  for (const name of names) {
    const path = join(folder, name);
    const target = join(skillsFolder, name);
    let entry;
    try {
      entry = lstatSync(path);
    } catch {
      result.missing.push(name);
      continue;
    }
    if (entry.isSymbolicLink()) {
      const written = linkTarget(path);
      if (written === target || sameFolder(path, target)) result.linked.push(name);
      else result.conflicts.push({ name, path, target: written });
    } else {
      result.conflicts.push({ name, path });
    }
  }

  let entries = [];
  try {
    entries = readdirSync(folder, { withFileTypes: true });
  } catch {
    // A folder that does not exist yet holds no stale links.
  }
  for (const entry of entries) {
    if (!entry.isSymbolicLink() || names.includes(entry.name)) continue;
    const path = join(folder, entry.name);
    const target = linkTarget(path);
    if (target.startsWith(`${skillsFolder}/`) && !names.includes(target.slice(skillsFolder.length + 1))) {
      result.stale.push({ name: entry.name, path, target });
    }
  }
  return result;
}

function writeAtomically(path, text, mode) {
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, text, { mode });
  chmodSync(temporary, mode);
  renameSync(temporary, path);
}

function readConfig(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
  const value = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("not a JSON object");
  return value;
}

/**
 * Runs setup. `root` defaults to this skill set, `env` supplies `HOME`, the
 * Codex home and `MYFLOW_HOME`, `agents` limits the agent folders (ids from
 * `AGENT_FOLDER_IDS`), and `bin` moves the wrapper.
 *
 * Returns `{ ok, dryRun, root, actions }`. `ok` is false when an entry was
 * refused. Each action is `{ action, path, ... }`, where `action` is `link`,
 * `keep`, `conflict`, `stale`, `write-wrapper`, `keep-wrapper`,
 * `refuse-wrapper`, `write-config`, `keep-config` or `refuse-config`.
 */
export function setup({
  root = skillSetRoot(),
  env = process.env,
  agents = AGENT_FOLDER_IDS,
  bin = defaultBinFolder(env),
  dryRun = false,
} = {}) {
  const actions = [];
  const names = skillNames(root);

  for (const folder of agentSkillFolders(env).filter(({ id }) => agents.includes(id))) {
    const found = inspectSkillFolder(folder.path, root, names);
    for (const name of names) {
      const path = join(folder.path, name);
      const target = join(root, "skills", name);
      if (found.linked.includes(name)) {
        actions.push({ action: "keep", agentFolder: folder.id, path, target });
      } else if (found.missing.includes(name)) {
        if (!dryRun) {
          mkdirSync(folder.path, { recursive: true });
          symlinkSync(target, path, "dir");
        }
        actions.push({ action: "link", agentFolder: folder.id, path, target });
      }
    }
    for (const { path, target } of found.conflicts) {
      actions.push({
        action: "conflict",
        agentFolder: folder.id,
        path,
        ...(target ? { existingTarget: target } : {}),
        detail: "an entry with this name exists and was not made by setup; it was left unchanged",
      });
    }
    for (const { path, target } of found.stale) {
      actions.push({
        action: "stale",
        agentFolder: folder.id,
        path,
        existingTarget: target,
        detail: "links to a skill this skill set no longer has; remove it if you no longer need it",
      });
    }
  }

  const wrapperPath = join(resolve(bin), "myflow");
  const wrapper = wrapperText(root);
  const existing = readWrapper(wrapperPath);
  if (existing.kind === "foreign") {
    actions.push({
      action: "refuse-wrapper",
      path: wrapperPath,
      detail: "a myflow that setup did not write is here; it was left unchanged. Remove it, or pass --bin <folder>",
    });
  } else if (existing.kind === "wrapper" && readFileSync(wrapperPath, "utf8") === wrapper) {
    actions.push({ action: "keep-wrapper", path: wrapperPath, cli: cliPath(root) });
  } else {
    if (!dryRun) {
      mkdirSync(dirname(wrapperPath), { recursive: true });
      writeAtomically(wrapperPath, wrapper, 0o755);
    }
    actions.push({ action: "write-wrapper", path: wrapperPath, cli: cliPath(root) });
  }

  const configPath = myflowConfigPath(myflowHomeFor(env));
  let config;
  try {
    config = readConfig(configPath);
  } catch (error) {
    actions.push({ action: "refuse-config", path: configPath, detail: `the configuration is not valid JSON (${error.message}); it was left unchanged` });
  }
  if (config) {
    if (config.skillSet?.folder === root) {
      actions.push({ action: "keep-config", path: configPath, skillSetFolder: root });
    } else {
      const skillSet = config.skillSet && typeof config.skillSet === "object" && !Array.isArray(config.skillSet) ? config.skillSet : {};
      config.skillSet = { ...skillSet, folder: root };
      if (!dryRun) {
        mkdirSync(dirname(configPath), { recursive: true });
        writeAtomically(configPath, `${JSON.stringify(config, null, 2)}\n`, 0o600);
      }
      actions.push({ action: "write-config", path: configPath, skillSetFolder: root });
    }
  }

  const refused = new Set(["conflict", "refuse-wrapper", "refuse-config"]);
  return { ok: !actions.some(({ action }) => refused.has(action)), dryRun, root, actions };
}
