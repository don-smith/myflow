import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

// Two files hold everything agent-specific in MyFlow's scripts:
// - `lib/agent-folders.mjs` is the only one that names an agent's folders;
// - `lib/host-detection.mjs` is the only one that names an agent's environment variables.
// Skill Markdown has its own rule (lint rule 4); this test covers the code.

const repository = new URL("..", import.meta.url).pathname;
const AGENT_FOLDERS = "skills/myflow/scripts/lib/agent-folders.mjs";
const HOST_DETECTION = "skills/myflow/scripts/lib/host-detection.mjs";
const CODE = /\.(mjs|cjs|js|sh|py|ts)$/;

/** A home-relative agent folder, such as `.claude/` or ".agents". */
const AGENT_FOLDER = /(^|[\s'"`/~(,])\.(claude|agents|codex|pi|cursor|opencode|kilocode)(?=$|[\s'"`/),])/m;
/** An agent's environment variable, such as a session or home variable. */
const AGENT_VARIABLE = /\b(CLAUDE|CODEX|PI|CURSOR|OPENCODE|KILO)_[A-Z0-9_]+\b/;

function codeFiles(folder) {
  const files = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) files.push(...codeFiles(path));
    else if (CODE.test(entry.name) && !/\.test\./.test(entry.name)) files.push(relative(repository, path));
  }
  return files;
}

const files = codeFiles(join(repository, "skills"));

test("only lib/agent-folders.mjs names an agent folder", () => {
  assert.ok(files.includes(AGENT_FOLDERS));
  assert.match(readFileSync(join(repository, AGENT_FOLDERS), "utf8"), AGENT_FOLDER);
  const offenders = files.filter((file) => file !== AGENT_FOLDERS && AGENT_FOLDER.test(readFileSync(join(repository, file), "utf8")));
  assert.deepEqual(offenders, []);
});

test("only lib/host-detection.mjs names an agent environment variable", () => {
  assert.match(readFileSync(join(repository, HOST_DETECTION), "utf8"), AGENT_VARIABLE);
  const offenders = files.filter((file) => file !== HOST_DETECTION && AGENT_VARIABLE.test(readFileSync(join(repository, file), "utf8")));
  assert.deepEqual(offenders, []);
});

test("the patterns catch the forms they guard against", () => {
  for (const line of ['join(home, ".claude", "skills")', "`~/.agents/skills`", "'.codex'", "~/.pi/agent"]) {
    assert.match(line, AGENT_FOLDER, line);
  }
  for (const line of ["import x from './lib/y.mjs'", "a.pi()", "file.js", "process.env.HOME"]) {
    assert.doesNotMatch(line, AGENT_FOLDER, line);
  }
  assert.match("env.CODEX_HOME", AGENT_VARIABLE);
  assert.doesNotMatch("MYFLOW_HOME", AGENT_VARIABLE);
});
