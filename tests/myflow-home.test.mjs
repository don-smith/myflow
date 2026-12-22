import assert from "node:assert/strict";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { myflowConfigPath, myflowHome, writeArtifactConfig } from "../skills/myflow/scripts/lib/myflow-home.mjs";

// The MyFlow home resolver and the artifact settings writer, against temporary folders.

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "myflow-home-")));
after(() => rmSync(scratch, { recursive: true, force: true }));

test("the MyFlow home is MYFLOW_HOME when set, else .myflow under HOME from the environment", () => {
  assert.equal(myflowHome({ HOME: join(scratch, "person") }), join(scratch, "person", ".myflow"));
  assert.equal(myflowHome({ HOME: join(scratch, "person"), MYFLOW_HOME: join(scratch, "profile") }), join(scratch, "profile"));
});

test("artifacts init writes a symlinked configuration through its real path, and it stays a link", () => {
  const home = join(scratch, "linked", ".myflow");
  const real = join(scratch, "dotfiles", "myflow.json");
  mkdirSync(join(scratch, "dotfiles"), { recursive: true });
  writeFileSync(real, JSON.stringify({ skillSet: { folder: "/skill-set" } }));
  mkdirSync(join(home, "config"), { recursive: true });
  symlinkSync(real, myflowConfigPath(home));

  writeArtifactConfig(home, { location: "home", remote: null });
  assert.ok(lstatSync(myflowConfigPath(home)).isSymbolicLink(), "the configuration is still a link");
  assert.equal(readlinkSync(myflowConfigPath(home)), real);
  assert.deepEqual(JSON.parse(readFileSync(real, "utf8")), {
    skillSet: { folder: "/skill-set" },
    artifacts: { location: "home", remote: "none" },
  });
});
