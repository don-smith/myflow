/**
 * The settings that let an agent write to the MyFlow home: `setup` offers to
 * add them, and `doctor` names the same manual steps.
 *
 * - Claude Code: the MyFlow home in `permissions.additionalDirectories`.
 * - Codex: the home's real path in `writable_roots` under
 *   `[sandbox_workspace_write]`. Never a link: Codex's sandbox does not start
 *   with a linked writable root.
 *
 * Each change gives an agent write access, so nothing is written without a
 * yes. An edit only adds: it is made to the file's text, then checked with the
 * reading `doctor` uses. A file in a form these edits do not cover is left
 * alone, and the action carries the manual step. File paths come from
 * `agent-folders.mjs`.
 */
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { claudeAccess, claudeAccessIn, codexAccess, codexAccessIn, tilde, userHome } from "./agent-folders.mjs";
import { temporaryName, writablePath } from "./file-writes.mjs";
import { myflowHome } from "./myflow-home.mjs";

/** How to give Claude Code access by hand. `target` is the MyFlow home. */
export function claudeManualStep(target, access, env = process.env) {
  const home = userHome(env);
  const entry = JSON.stringify(tilde(target, home));
  return `Add ${tilde(target, home)} to permissions.additionalDirectories in ${tilde(access.path, home)}: { "permissions": { "additionalDirectories": [${entry}] } }`;
}

/** How to give Codex access by hand, from what `codexAccess` read. */
export function codexManualStep(access, env = process.env) {
  const where = `In ${tilde(access.path, userHome(env))}, under [sandbox_workspace_write]`;
  if (access.state === "linked") {
    return `${where}, replace the linked folder in writable_roots with its real path, "${access.root}".`;
  }
  return access.state === "partial"
    ? `${where}, add "${access.root}" to writable_roots.`
    : `${where}, set writable_roots = ["${access.root}"].`;
}

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** Claude Code's settings `text` (undefined for no file) with `entry` added. Throws when it cannot be edited safely. */
function addClaudeDirectory(text, entry) {
  if (text === undefined) return `${JSON.stringify({ permissions: { additionalDirectories: [entry] } }, null, 2)}\n`;
  let settings;
  try {
    settings = JSON.parse(text);
  } catch {
    throw new Error("the file is not valid JSON");
  }
  if (!isObject(settings)) throw new Error("the file is not a JSON object");
  // Writing the parsed value back must lose nothing, such as a repeated key or a long number.
  const compact = text.replace(/("(?:[^"\\]|\\.)*")|\s+/g, "$1");
  if (compact !== JSON.stringify(settings)) throw new Error("the file holds JSON that setup cannot rewrite unchanged");

  if (!Object.hasOwn(settings, "permissions")) settings.permissions = {};
  if (!isObject(settings.permissions)) throw new Error("permissions is not an object");
  if (!Object.hasOwn(settings.permissions, "additionalDirectories")) settings.permissions.additionalDirectories = [];
  if (!Array.isArray(settings.permissions.additionalDirectories)) {
    throw new Error("permissions.additionalDirectories is not a list");
  }
  settings.permissions.additionalDirectories.push(entry);

  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const indent = text.match(/\n([ \t]+)"/)?.[1] ?? 2;
  return JSON.stringify(settings, null, indent).replaceAll("\n", eol) + (text.match(/\s*$/)[0] || "");
}

/**
 * Where to add an item to the TOML list of strings that opens at `start`:
 * `{ at, empty }`. Throws unless it holds only strings, commas and comments.
 */
function tomlListEnd(text, start) {
  const token = /\s+|#[^\n]*|,|"(?:[^"\\\n]|\\.)*"|'[^'\n]*'|\]/y;
  token.lastIndex = start + 1;
  let at = start + 1;
  let empty = true;
  for (let match = token.exec(text); match; match = token.exec(text)) {
    if (match[0] === "]") {
      if (!/^[ \t]*(#.*)?\r?$/.test(text.slice(token.lastIndex).split("\n", 1)[0])) break;
      return { at, empty };
    }
    if (/^["']/.test(match[0])) {
      at = token.lastIndex;
      empty = false;
    }
  }
  throw new Error("writable_roots is not a plain list of folders");
}

/** Codex's configuration `text` (undefined for no file) with `root` added. Throws when it cannot be edited safely. */
function addCodexRoot(text = "", root) {
  const entry = JSON.stringify(root);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  if (/"""|'''/.test(text)) throw new Error("the file holds multi-line strings, which setup does not read");

  // Every line that is not a comment and names `word`, as `{ line, start }`.
  const naming = (word, from = 0, to = text.length) => {
    const found = [];
    let start = from;
    for (const line of text.slice(from, to).split("\n")) {
      if (line.includes(word) && !line.trim().startsWith("#")) found.push({ line, start });
      start += line.length + 1;
    }
    return found;
  };

  const tables = naming("sandbox_workspace_write");
  if (tables.length === 0) {
    const gap = text === "" ? "" : text.endsWith("\n") ? eol : eol + eol;
    return `${text}${gap}[sandbox_workspace_write]${eol}writable_roots = [${entry}]${eol}`;
  }
  const [{ line: header, start: headerStart }] = tables;
  if (tables.length > 1 || !/^\s*\[\s*sandbox_workspace_write\s*\]\s*(#.*)?$/.test(header)) {
    throw new Error("sandbox_workspace_write is set in a form setup does not edit");
  }
  const bodyStart = headerStart + header.length + 1;
  const next = text.slice(bodyStart).search(/^[ \t]*\[/m);
  const bodyEnd = next === -1 ? text.length : bodyStart + next;

  const settings = naming("writable_roots", bodyStart, bodyEnd);
  if (settings.length === 0) {
    const lead = bodyStart > text.length ? eol : "";
    return `${text.slice(0, bodyStart)}${lead}writable_roots = [${entry}]${eol}${text.slice(bodyStart)}`;
  }
  const opening = settings[0].line.match(/^\s*writable_roots\s*=\s*\[/);
  if (settings.length > 1 || !opening) throw new Error("writable_roots is set in a form setup does not edit");
  const { at, empty } = tomlListEnd(text, settings[0].start + opening[0].length - 1);
  return `${text.slice(0, at)}${empty ? "" : ", "}${entry}${text.slice(at)}`;
}

/** The text of `path`, or undefined for no file. Throws for bytes that are not UTF-8, which a rewrite would change. */
function readText(path) {
  let bytes;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
  const text = bytes.toString("utf8");
  if (!Buffer.from(text).equals(bytes)) throw new Error("the file is not valid UTF-8");
  return text;
}

/** Replaces `path` through any link, keeping its mode. A new file is private to the user. */
function replaceFile(path, text) {
  const file = writablePath(path);
  const mode = (statSync(file, { throwIfNoEntry: false })?.mode ?? 0o600) & 0o777;
  const temporary = temporaryName(file);
  mkdirSync(dirname(file), { recursive: true });
  try {
    writeFileSync(temporary, text, { mode });
    chmodSync(temporary, mode);
    renameSync(temporary, file);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

/**
 * The access settings to offer for `agentFolders` (ids from
 * `AGENT_FOLDER_IDS`), for each agent in use. Call it before setup creates an
 * agent's folder, because an agent is in use when its folder exists.
 */
export function agentsToOffer(agentFolders, env = process.env) {
  const target = myflowHome(env);
  const shown = tilde(target, userHome(env));
  const offers = [
    {
      agent: "Claude Code",
      folder: "claude",
      setting: "permissions.additionalDirectories",
      read: () => claudeAccess(target, env),
      entry: () => shown,
      edit: addClaudeDirectory,
      covers: (text) => claudeAccessIn(text, target, env).state === "covered",
      manual: (access) => claudeManualStep(target, access, env),
    },
    {
      agent: "Codex",
      folder: "agents",
      setting: "writable_roots under [sandbox_workspace_write]",
      read: () => codexAccess(target, env),
      entry: (access) => access.root,
      edit: addCodexRoot,
      covers: (text) => codexAccessIn(text, target, env).state === "granted",
      manual: (access) => codexManualStep(access, env),
    },
  ];
  return offers.filter(({ folder, read }) => agentFolders.includes(folder) && read().inUse);
}

/**
 * Offers each setting in turn. `grant` is a yes to every change. Otherwise
 * `confirm(change)` is asked about each one, and without `confirm` nothing is
 * written. `change` is `{ agent, path, setting, add }`.
 *
 * Returns `{ ok, actions }`. Each action adds to `change` one of `keep-access`
 * (already set), `grant-access` (written), `decline-access`, `offer-access`
 * (nobody was asked) or `refuse-access` (left alone, with the `manual` step).
 * `ok` is false when a change that had a yes was not made.
 */
export async function offerAccess(offers, { grant = false, confirm, dryRun = false } = {}) {
  const actions = [];
  let ok = true;
  for (const offer of offers) {
    const access = offer.read();
    const base = { agent: offer.agent, path: access.path };
    if (["covered", "granted", "full-access"].includes(access.state)) {
      actions.push({ action: "keep-access", ...base });
      continue;
    }
    const change = { ...base, setting: offer.setting, add: offer.entry(access) };
    const refuse = (reason, hadYes) => {
      if (hadYes) ok = false;
      actions.push({ action: "refuse-access", ...change, detail: `${reason}; the file was left unchanged`, manual: offer.manual(access) });
    };

    let before;
    let after;
    try {
      if (access.state === "linked") throw new Error("writable_roots reaches the MyFlow home through a link, and setup does not remove a folder");
      before = readText(access.path);
      after = offer.edit(before, change.add);
      if (!offer.covers(after)) throw new Error("setup cannot make this change in a form it can read back");
    } catch (error) {
      refuse(error.message, grant);
      continue;
    }

    if (!grant && (dryRun || !confirm)) {
      actions.push({
        action: "offer-access",
        ...change,
        detail: "not written: run setup in a terminal to be asked, or add --grant-access to say yes to every access change",
      });
      continue;
    }
    if (!grant && !(await confirm(change))) {
      actions.push({ action: "decline-access", ...change, detail: "not written: the answer was not yes" });
      continue;
    }
    if (!dryRun) {
      try {
        // The agent may have saved its own settings while setup waited for the answer.
        if (readText(access.path) !== before) throw new Error("the file changed while setup was asking; run setup again");
        replaceFile(access.path, after);
      } catch (error) {
        refuse(error.message, true);
        continue;
      }
    }
    actions.push({ action: "grant-access", ...change });
  }
  return { ok, actions };
}
