#!/usr/bin/env node

/**
 * MyFlow command line: the one entry point for MyFlow's shared scripts.
 *
 * Usage:
 *   myflow map <discover|target> [--cwd <directory>] [--map <path>]
 *   myflow stage <enter|accept|exit|return|correct|slice|approve-audit-gap> ...
 *   myflow journal <validate|<event command>> ...
 *   myflow artifacts <init|sync|import|pull|status> ...
 *   myflow version
 *   myflow setup [--bin <directory>] [--agent claude|agents]... [--no-links] [--dry-run]
 *   myflow doctor [--cwd <directory>]
 *   myflow release --to <skill set folder> [--cwd <clone>]
 *   myflow intake --from <skill set folder> [--base <commit>] [--cwd <clone>]
 *   myflow skillset status [--from <skill set folder>]
 *
 * `map`, `stage` and `journal` run `resolve-repository-map.mjs`,
 * `stage-boundary.mjs` and `lifecycle-journal.mjs`, with the same output and
 * exit codes. Every command writes one JSON object to stdout, except usage.
 *
 * The Node.js check runs before any other MyFlow module loads, so an old
 * Node.js gets a clear message rather than a syntax error. Store mode follows
 * the path this file was started from (`process.argv[1]`), as each script's does.
 */
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { nodeVersionProblem } from "./lib/runtime.mjs";

export const usage = `usage: myflow <command> [arguments]
  map <discover|target> [--cwd <directory>] [--map <path>]
  stage <enter|accept|exit|return|correct|slice|approve-audit-gap> ...
  journal <validate|<event command>> ...
  artifacts <init|sync|import|pull|status> [--cwd <directory>] ...
  version
  setup [--bin <directory>] [--agent claude|agents]... [--no-links] [--dry-run]
  doctor [--cwd <directory>]
  release --to <skill set folder> [--cwd <clone>]
  intake --from <skill set folder> [--base <commit>] [--cwd <clone>]
  skillset status [--from <skill set folder>]
Run a command group with no arguments to see its own usage.`;

const artifactsUsage = `usage: myflow artifacts <command> [--cwd <directory>]
  init [--location home|checkout] [--remote <url> | --no-remote]
  sync (--workstream <id> | --all | --path <store-path>...)
  import [--workstream <id>]
  pull
  status`;

const VALUE_FLAGS = new Map([
  ["--cwd", "cwd"],
  ["--location", "location"],
  ["--remote", "remote"],
  ["--workstream", "workstream"],
  ["--path", "paths"],
]);
const BOOLEAN_FLAGS = new Map([
  ["--all", "all"],
  ["--no-remote", "noRemote"],
]);
const ALLOWED = {
  init: ["cwd", "location", "remote", "noRemote"],
  sync: ["cwd", "workstream", "all", "paths"],
  import: ["cwd", "workstream"],
  pull: ["cwd"],
  status: ["cwd"],
};

function usageError() {
  const error = new Error(artifactsUsage);
  error.code = "USAGE";
  return error;
}

function parseArtifactsArguments(arguments_) {
  const [command, ...rest] = arguments_;
  if (!Object.hasOwn(ALLOWED, command)) throw usageError();
  const options = { command, paths: [] };
  for (let index = 0; index < rest.length; index += 1) {
    const flag = rest[index];
    if (BOOLEAN_FLAGS.has(flag)) {
      options[BOOLEAN_FLAGS.get(flag)] = true;
      continue;
    }
    const name = VALUE_FLAGS.get(flag);
    const value = rest[index + 1];
    if (!name || value === undefined) throw usageError();
    if (name === "paths") options.paths.push(value);
    else options[name] = value;
    index += 1;
  }
  for (const [name, value] of Object.entries(options)) {
    if (name === "command" || (name === "paths" && value.length === 0)) continue;
    if (!ALLOWED[command].includes(name)) throw usageError();
  }
  if (options.remote !== undefined && options.noRemote) throw usageError();
  if (options.location !== undefined && !["home", "checkout"].includes(options.location)) throw usageError();
  if (command === "sync" && [options.workstream !== undefined, options.all === true, options.paths.length > 0].filter(Boolean).length !== 1) {
    throw usageError();
  }
  options.cwd = resolve(options.cwd ?? process.cwd());
  return options;
}

async function artifacts(arguments_, { invokedPath, stdout, stderr }) {
  let options;
  try {
    options = parseArtifactsArguments(arguments_);
  } catch (error) {
    stderr.write(`${error.message}\n`);
    return 2;
  }

  const { importWorkstreams, init, pull, status, sync } = await import("./lib/artifact-store.mjs");
  const common = { cwd: options.cwd, env: process.env, invokedPath };
  try {
    let result;
    switch (options.command) {
      case "init":
        result = await init({
          ...common,
          location: options.location,
          remote: options.noRemote ? null : options.remote,
        });
        break;
      case "sync":
        result = await sync({ ...common, workstream: options.workstream, all: options.all, paths: options.paths });
        break;
      case "import":
        result = await importWorkstreams({ ...common, workstream: options.workstream });
        break;
      case "pull":
        result = await pull(common);
        break;
      default:
        result = await status(common);
    }
    stdout.write(`${JSON.stringify(result)}\n`);
    for (const warning of [...(result.warnings ?? []), ...(result.results ?? []).flatMap(({ warnings = [] }) => warnings)]) {
      stderr.write(`warning: ${warning}\n`);
    }
    return result.ok ? 0 : 1;
  } catch (error) {
    stdout.write(`${JSON.stringify({ ok: false, error: { code: error.code ?? "ERROR", message: error.message } })}\n`);
    return error.code === "USAGE" ? 2 : 1;
  }
}

const setupUsage = "usage: myflow setup [--bin <directory>] [--agent claude|agents]... [--no-links] [--dry-run]";
const doctorUsage = "usage: myflow doctor [--cwd <directory>]";

async function setupCommand(arguments_, { stdout, stderr }) {
  const { AGENT_FOLDER_IDS } = await import("./lib/agent-folders.mjs");
  const options = { agents: [], dryRun: false };
  for (let index = 0; index < arguments_.length; index += 1) {
    const flag = arguments_[index];
    const value = arguments_[index + 1];
    if (flag === "--dry-run") {
      options.dryRun = true;
    } else if (flag === "--no-links") {
      options.links = false;
    } else if (flag === "--bin" && value) {
      options.bin = resolve(value);
      index += 1;
    } else if (flag === "--agent" && AGENT_FOLDER_IDS.includes(value)) {
      if (!options.agents.includes(value)) options.agents.push(value);
      index += 1;
    } else {
      stderr.write(`${setupUsage}\n`);
      return 2;
    }
  }
  if (options.agents.length === 0) delete options.agents;
  const { setup } = await import("./lib/setup.mjs");
  const result = setup(options);
  stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  return result.ok ? 0 : 1;
}

async function doctorCommand(arguments_, { nodeVersion, stdout, stderr }) {
  let cwd = process.cwd();
  if (arguments_.length === 2 && arguments_[0] === "--cwd") cwd = resolve(arguments_[1]);
  else if (arguments_.length > 0) {
    stderr.write(`${doctorUsage}\n`);
    return 2;
  }
  const { doctor } = await import("./lib/doctor.mjs");
  const report = await doctor({ cwd, nodeVersion });
  stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  return report.ok ? 0 : 1;
}

const releaseUsages = {
  release: "usage: myflow release --to <skill set folder> [--cwd <clone>]",
  intake: "usage: myflow intake --from <skill set folder> [--base <commit>] [--cwd <clone>]",
  skillset: "usage: myflow skillset status [--from <skill set folder>]",
};
const RELEASE_FLAGS = {
  release: { "--to": "to", "--cwd": "cwd" },
  intake: { "--from": "from", "--base": "base", "--cwd": "cwd" },
  skillset: { "--from": "from" },
};
const REQUIRED = { release: "to", intake: "from" };

/** `release`, `intake` and `skillset status`: one JSON result, exit 1 on refusal, 2 on usage. */
async function releaseCommand(group, arguments_, { stdout, stderr }) {
  const rest = group === "skillset" ? arguments_.slice(1) : arguments_;
  const options = {};
  let valid = group !== "skillset" || arguments_[0] === "status";
  for (let index = 0; valid && index < rest.length; index += 2) {
    const name = RELEASE_FLAGS[group][rest[index]];
    if (!name || rest[index + 1] === undefined || name in options) valid = false;
    else options[name] = rest[index + 1];
  }
  if (!valid || (REQUIRED[group] && options[REQUIRED[group]] === undefined)) {
    stderr.write(`${releaseUsages[group]}\n`);
    return 2;
  }
  if (options.cwd !== undefined) options.cwd = resolve(options.cwd);

  const { intake, release, skillSetStatus } = await import("./lib/release.mjs");
  try {
    const result = group === "release" ? release(options) : group === "intake" ? intake(options) : skillSetStatus(options);
    stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (group === "release") {
      for (const warning of result.warnings ?? []) stderr.write(`warning: ${warning}\n`);
      stderr.write(`${result.next}\n`);
    }
    return 0;
  } catch (error) {
    if (!error.code || error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") throw error;
    stdout.write(`${JSON.stringify({ ok: false, error: { code: error.code, message: error.message }, ...error.details }, null, 2)}\n`);
    return error.code === "USAGE" ? 2 : 1;
  }
}

// The scripts each command group runs. Each exports `main(arguments, { invokedPath })`,
// which writes its own output and returns its exit code.
const SCRIPTS = {
  map: "./resolve-repository-map.mjs",
  stage: "./stage-boundary.mjs",
  journal: "./lifecycle-journal.mjs",
};

/**
 * Runs one command and returns its exit code. `nodeVersion`, `stdout` and
 * `stderr` can be replaced for tests; the routed scripts write to the process.
 */
export async function run(arguments_, {
  invokedPath = process.argv[1],
  nodeVersion = process.versions.node,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  const problem = nodeVersionProblem(nodeVersion);
  if (problem) {
    stderr.write(`${problem}\n`);
    return 1;
  }

  const [group, ...rest] = arguments_;
  if (Object.hasOwn(SCRIPTS, group)) {
    const { main } = await import(SCRIPTS[group]);
    return main(rest, { invokedPath });
  }
  switch (group) {
    case "artifacts":
      return artifacts(rest, { invokedPath, stdout, stderr });
    case "setup":
      return setupCommand(rest, { stdout, stderr });
    case "doctor":
      return doctorCommand(rest, { nodeVersion, stdout, stderr });
    case "release":
    case "intake":
    case "skillset":
      return releaseCommand(group, rest, { stdout, stderr });
    case "version": {
      if (rest.length > 0) break;
      const { resolveVersion } = await import("./lib/version.mjs");
      stdout.write(`${JSON.stringify(resolveVersion())}\n`);
      return 0;
    }
    case "help":
    case "--help":
    case "-h":
      stdout.write(`${usage}\n`);
      return 0;
  }
  stderr.write(`${usage}\n`);
  return 2;
}

// Linked installs start this file through a link, so compare real paths.
function invokedDirectly() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  run(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
