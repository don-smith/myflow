import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

// Agents load MyFlow skills through links: a global agent folder such as
// `~/.claude/skills/myflow` points at the real skill folder, and skills reach
// shared scripts as `<skill>/../myflow/scripts/x.mjs`. Every script must behave
// the same through those paths as through its real path.

const repositoryRoot = process.cwd();
const skillsRoot = join(repositoryRoot, "skills");

// Executable scripts are the top-level `.mjs` files of each `skills/*/scripts/`
// folder. `lib/` holds modules, and `*.template.*` files are copied, not run.
const scripts = readdirSync(skillsRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(skillsRoot, entry.name, "scripts")))
  .flatMap((entry) =>
    readdirSync(join(skillsRoot, entry.name, "scripts"), { withFileTypes: true })
      .filter((file) => file.isFile() && file.name.endsWith(".mjs") && !file.name.includes(".template."))
      .map((file) => ({ skill: entry.name, name: file.name })),
  );

// The smallest valid argument set for each script. Scripts with a help text get
// `--help`. `git-context.mjs` and `now.mjs` have none and take no arguments.
const argumentsFor = { "git-context.mjs": [], "now.mjs": [] };

const scratch = mkdtempSync(join(tmpdir(), "myflow-linked-invocation-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const home = join(scratch, "home");
const agentSkills = join(home, ".claude", "skills");
const unrelated = join(scratch, "unrelated");
mkdirSync(agentSkills, { recursive: true });
mkdirSync(unrelated);

const linkedSkills = new Set(["myflow", ...scripts.map((script) => script.skill)]);
for (const skill of linkedSkills) symlinkSync(join(skillsRoot, skill), join(agentSkills, skill), "dir");

// No run may read or write the developer's real `~/.myflow`, Git identity or
// Codex home.
const environment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith("MYFLOW_") && !name.startsWith("GIT_")),
);
Object.assign(environment, {
  HOME: home,
  USERPROFILE: home,
  CODEX_HOME: join(home, ".codex"),
  MYFLOW_HOME: join(home, ".myflow"),
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: join(home, ".gitconfig"),
});

function run(scriptPath, args, cwd) {
  const result = spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    env: environment,
    encoding: "utf8",
    timeout: 30_000,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

test("the scan finds the scripts that skills run through links", () => {
  const names = scripts.map((script) => `${script.skill}/${script.name}`);
  assert.ok(names.includes("myflow/stage-boundary.mjs"), names.join(", "));
  assert.ok(names.includes("myflow/record-stage-feedback.mjs"), names.join(", "));
  assert.ok(linkedSkills.size >= 2, "at least one skill is linked beside myflow");
});

for (const { skill, name } of scripts) {
  const args = argumentsFor[name] ?? ["--help"];
  const realPath = join(skillsRoot, skill, "scripts", name);
  const sibling = skill === "myflow" ? [...linkedSkills].find((other) => other !== "myflow") : "myflow";
  const variants = [
    { label: "by the absolute link path", path: join(agentSkills, skill, "scripts", name), cwd: repositoryRoot },
    {
      label: `by <link>/../${skill}/scripts/${name}`,
      // Kept unnormalized: this is the form skill text uses.
      path: `${agentSkills}/${sibling}/../${skill}/scripts/${name}`,
      cwd: repositoryRoot,
    },
    { label: "from an unrelated working folder", path: join(agentSkills, skill, "scripts", name), cwd: unrelated },
  ];

  for (const variant of variants) {
    test(`${skill}/scripts/${name} runs ${variant.label}`, () => {
      const expected = run(realPath, args, variant.cwd);
      const actual = run(variant.path, args, variant.cwd);
      assert.notEqual(actual.output.trim(), "", `${variant.path} printed nothing (exit ${actual.status})`);
      assert.equal(actual.status, expected.status, `exit code through ${variant.path}`);
    });
  }
}
