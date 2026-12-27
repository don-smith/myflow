import assert from "node:assert/strict";
import { execFile as execFileCallback } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { KNOWN_HOSTS, detectExecutionRef } from "../skills/myflow/scripts/lib/host-detection.mjs";
import { validateLifecycleJournal } from "../skills/myflow/scripts/lib/lifecycle-store.mjs";
import { stageBoundaryKey } from "../skills/myflow/scripts/stage-boundary.mjs";

const execFile = promisify(execFileCallback);
const boundary = new URL("../skills/myflow/scripts/stage-boundary.mjs", import.meta.url).pathname;
const cli = new URL("../skills/myflow/scripts/cli.mjs", import.meta.url).pathname;
const historicalFixture = new URL("./fixtures/historical-stage-pulse/", import.meta.url).pathname;
const IDENTITY = ["github.com", "acme", "widgets"];
const WORKSTREAM = "boundary-demo";

/** The environment variables every known host reads, cleared so a test never inherits the developer's session. */
const HOST_VARIABLES = KNOWN_HOSTS.map(({ sessionVariable }) => sessionVariable);

async function git(cwd, env, ...args) {
  const { stdout } = await execFile("git", args, { cwd, env });
  return stdout.trim();
}

/** A temporary MyFlow home, product repository, and local bare remote, following `artifact-store.test.mjs`. */
async function fixture({ remote = true } = {}) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "myflow-stage-boundary-")));
  const home = join(root, "myflow-home");
  const globalConfig = join(root, "gitconfig");
  // Auto-gc in the bare remote outlives the push and races the fixture teardown.
  await writeFile(globalConfig, "[gc]\n\tauto = 0\n\tautoDetach = false\n");
  const env = { ...process.env };
  for (const name of HOST_VARIABLES) delete env[name];
  Object.assign(env, {
    MYFLOW_HOME: home,
    HOME: join(root, "user-home"),
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
  });

  const repo = join(root, "project");
  await mkdir(repo);
  await git(repo, env, "init", "--quiet", "-b", "main");
  await git(repo, env, "remote", "add", "origin", "https://github.com/acme/widgets.git");
  await writeFile(join(repo, "README.md"), "product\n");
  await git(repo, env, "add", "README.md");
  await git(repo, env, "commit", "--quiet", "-m", "initial");

  let remotePath;
  if (remote) {
    remotePath = join(root, "artifacts.git");
    await git(root, env, "init", "--quiet", "--bare", "-b", "main", remotePath);
  }
  const workstreamRoot = join(home, "repositories", ...IDENTITY, "workstreams");
  const workstreamDirectory = join(workstreamRoot, WORKSTREAM);
  const context = {
    root,
    home,
    env,
    repo,
    remotePath,
    workstreamRoot,
    workstreamDirectory,
    journalPath: join(workstreamDirectory, "lifecycle", "events.jsonl"),
  };
  await mkdir(workstreamDirectory, { recursive: true });
  await writeFile(join(workstreamDirectory, "workstream.md"), "# Boundary demo\n");
  await execFile(process.execPath, [cli, "artifacts", "init", "--location", "home", ...(remote ? ["--remote", remotePath] : ["--no-remote"]), "--cwd", repo], { env });
  return context;
}

async function run(context, ...args) {
  const { stdout } = await execFile(
    process.execPath,
    [boundary, ...args, "--workstream", WORKSTREAM, "--repository-root", context.repo],
    { env: context.env, cwd: context.repo },
  );
  return JSON.parse(stdout);
}

const kinds = (receipt) => receipt.events.map(({ kind }) => kind);
const duplicates = (receipt) => receipt.events.map(({ duplicate }) => duplicate);

async function remoteFiles(context) {
  const output = await git(context.root, context.env, "--git-dir", context.remotePath, "ls-tree", "-r", "--name-only", "main");
  return output.split("\n").filter(Boolean);
}

test("corrections revisit stages and record fresh Verify evidence without journal gates", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  const enter = (stage, activity) => run(c, "enter", "--stage", stage, "--activity", activity);
  const exit = (stage, activity) => run(c, "exit", "--stage", stage, "--activity", activity);
  await enter("Scope", "scope"); await exit("Scope", "scope");
  await enter("Plan", "planning"); await exit("Plan", "planning");
  await enter("Implement", "phase"); await exit("Implement", "phase");
  await enter("Verify", "verification");
  await exit("Verify", "verification");
  // A failed journal write does not lock out the subsequent real correction.
  await assert.rejects(run(c, "correct", "--action", "note", "--stage", "Verify", "--activity", "verification",
    "--finding", "Plan is wrong", "--owner", "Plan", "--owning-stage", "Plan", "--owning-activity", "planning",
    "--artifact", "missing.md"), /artifact does not exist/);
  // A finding after Verify ended needs no episode, assessment, or invented stage.
  await writeFile(join(c.workstreamDirectory, "finding.md"), "Plan is wrong\n");
  const noteFlags = ["correct", "--action", "note", "--stage", "Verify", "--activity", "verification",
    "--finding", "Plan is wrong", "--owner", "Plan", "--owning-stage", "Plan", "--owning-activity", "planning", "--artifact", "finding.md"];
  const noted = await run(c, ...noteFlags);
  assert.equal(noted.disposition, "recorded");
  assert.ok((await run(c, ...noteFlags)).events.every(({ duplicate }) => duplicate));
  await assert.rejects(run(c, ...noteFlags.map((value) => value === "Plan is wrong" ? "different finding" : value)), /rewrite/);
  assert.equal(noted.unresolvedIds.length, 0, "a recorded finding is not bookkeeping debt");
  const secondNote = await run(c, "correct", "--action", "note", "--stage", "Verify", "--activity", "verification",
    "--finding", "Architecture also changed", "--finding-selector", "VR-2", "--owner", "designer",
    "--owning-stage", "Plan", "--owning-activity", "design", "--artifact", "finding.md");
  assert.notEqual(secondNote.observationId, noted.observationId);
  await enter("Plan", "planning");
  // Even an open attempt can change owner without being used as a permission gate.
  await enter("Scope", "scope");
  const once = await readFile(c.journalPath, "utf8");
  assert.ok((await enter("Scope", "scope")).events.every(({ duplicate }) => duplicate));
  assert.equal(await readFile(c.journalPath, "utf8"), once);
  await exit("Scope", "scope");
  await enter("Plan", "design"); await enter("Plan", "planning"); await exit("Plan", "planning");
  await enter("Implement", "phase"); await exit("Implement", "phase");
  await enter("Close", "closeout");
  // Close guidance, not the journal, requires a fresh passing report. An agent
  // that notices missing evidence can go straight back to Verify.
  await enter("Verify", "verification");
  const { stdout } = await execFile(process.execPath, [new URL("../skills/myflow/scripts/lifecycle-journal.mjs", import.meta.url).pathname,
    "verification-completed", "--workstream-id", WORKSTREAM, "--repository-root", c.repo,
    "--stage", "Verify", "--activity", "verification", "--source", "verify",
    "--idempotency-key", "fresh-verify", "--verification-status", "pass"], { env: c.env });
  assert.equal(JSON.parse(stdout).event.kind, "verification.completed");
  await exit("Verify", "verification");
  await enter("Close", "closeout"); await run(c, "exit", "--stage", "Close", "--activity", "closeout",
    "--terminal-reason", "workstream-closed");
  const result = await validateLifecycleJournal(c.journalPath);
  assert.equal(result.valid, true, JSON.stringify(result.errors));
  assert.equal(result.state.closed, true);
  assert.equal(result.state.unresolvedObservations.length, 0);
  assert.equal(result.state.observations.filter(({ intendedAction }) => intendedAction === "note").length, 2);
});

test("documented Verify-to-Design commands have complete flags and run after Verify ends", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  await journeyToVerify(c);
  await run(c, "exit", "--stage", "Verify", "--activity", "verification");
  await mkdir(join(c.workstreamDirectory, "verify"), { recursive: true });
  await writeFile(join(c.workstreamDirectory, "verify", "findings.md"), "Architecture assumption changed\n");

  const reference = await readFile("skills/myflow/references/stage-boundary.md", "utf8");
  const example = reference.match(/```sh\n(myflow stage correct[^\n]+\nmyflow stage enter[^\n]+)\n```/);
  assert.ok(example, "the shared reference must contain the two complete commands");
  const commands = example[1].split("\n").map((line) => {
    const tokens = line.match(/"[^"]*"|\S+/g).map((token) => token.replace(/^"|"$/g, ""));
    assert.deepEqual(tokens.splice(0, 2), ["myflow", "stage"]);
    return tokens.map((token) => token === "traceable-corrections" ? WORKSTREAM : token === "/path/to/repo" ? c.repo : token);
  });
  const required = ["--stage", "--activity", "--workstream", "--repository-root"];
  for (const flags of commands) {
    for (const flag of required) assert.ok(flags.includes(flag), `${flag} missing from ${flags[0]} example`);
    assert.notEqual(flags[flags.indexOf("--stage") + 1], "Design");
  }
  for (const flag of ["--action", "--finding", "--owner", "--owning-stage", "--owning-activity", "--artifact"]) {
    assert.ok(commands[0].includes(flag), `${flag} missing from correction example`);
  }
  assert.equal(commands[0][commands[0].indexOf("--owning-stage") + 1], "Plan");
  assert.equal(commands[0][commands[0].indexOf("--owning-activity") + 1], "design");
  for (const flags of commands) {
    const { stdout } = await execFile(process.execPath, [cli, "stage", ...flags], { env: c.env, cwd: c.repo });
    assert.ok(JSON.parse(stdout).sync, `${flags[0]} must produce a boundary receipt`);
  }
  const state = (await validateLifecycleJournal(c.journalPath)).state;
  assert.equal(state.currentStage, "Plan");
  assert.equal(state.observations.at(-1).intendedStage, "Plan");
  assert.equal(state.observations.at(-1).intendedActivity, "design");
  assert.equal(state.unresolvedObservations.length, 0);
});

test("a new attempt in the same stage is explicit and keeps the earlier attempt intact", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  await run(c, "enter", "--stage", "Scope", "--activity", "scope");
  await run(c, "exit", "--stage", "Scope", "--activity", "scope");
  const prior = (await validateLifecycleJournal(c.journalPath)).state.attempts[0];
  await assert.rejects(run(c, "exit", "--stage", "Scope", "--activity", "scope",
    "--new-attempt"), /new-attempt belongs to enter/);
  await assert.rejects(run(c, "enter", "--stage", "Scope", "--activity", "scope"), /new-attempt/);
  await run(c, "enter", "--stage", "Scope", "--activity", "scope", "--new-attempt");
  const state = (await validateLifecycleJournal(c.journalPath)).state;
  assert.equal(state.attempts.length, 2);
  assert.equal(state.attempts[0].attemptId, prior.attemptId);
  assert.notEqual(state.attempts[1].attemptId, prior.attemptId);
});

test("enter, accept, and exit produce a valid journal", async (t) => {
  const context = await fixture();
  t.after(() => rm(context.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

  const entered = await run(context, "enter", "--stage", "Scope", "--activity", "scope");
  assert.deepEqual(kinds(entered), ["workstream.created", "stage.entered", "activity.entered"]);

  await mkdir(join(context.workstreamDirectory, "scope"), { recursive: true });
  await writeFile(join(context.workstreamDirectory, "scope", "alignment.md"), "# Alignment\n");
  const accepted = await run(context, "accept", "--stage", "Scope", "--activity", "scope", "--artifact", "scope/alignment.md");
  assert.deepEqual(kinds(accepted), ["artifact.accepted"]);

  const exited = await run(context, "exit", "--stage", "Scope", "--activity", "scope");
  assert.deepEqual(kinds(exited), ["activity.completed", "stage.completed"]);
  assert.ok(!("feedback" in exited), "the receipt carries no feedback");

  const validation = await validateLifecycleJournal(context.journalPath);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));
  assert.equal(validation.eventCount, 6);
  assert.equal(validation.state.attempts[0].terminalReason, "advanced");
  const journal = await readFile(context.journalPath, "utf8");
  assert.doesNotMatch(journal, /"kind":"feedback\./, "no stage boundary writes a feedback event");
  await assert.rejects(stat(join(context.workstreamDirectory, "feedback")), { code: "ENOENT" });
});

test("the removed feedback flags are usage errors on every subcommand", async (t) => {
  const context = await fixture({ remote: false });
  t.after(() => rm(context.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  await run(context, "enter", "--stage", "Scope", "--activity", "scope");
  const journal = await readFile(context.journalPath, "utf8");

  const subcommands = [
    ["enter", "--stage", "Scope", "--activity", "scope"],
    ["accept", "--stage", "Scope", "--activity", "scope", "--artifact", "scope/alignment.md"],
    ["exit", "--stage", "Scope", "--activity", "scope"],
    ["return", "--stage", "Scope", "--activity", "scope"],
    ["correct", "--action", "note", "--stage", "Scope", "--activity", "scope"],
    ["slice", "--stage", "Plan", "--activity", "planning", "--slice", "first"],
    ["approve-audit-gap", "--stage", "Close", "--activity", "closeout", "--gap-name", "gap"],
  ];
  for (const subcommand of subcommands) {
    for (const [flag, value] of [["--feedback", "smooth"], ["--note", "A sentence."], ["--host-capability", "plain-text"]]) {
      await assert.rejects(run(context, ...subcommand, flag, value), (error) => {
        assert.equal(error.code, 2, `${subcommand[0]} ${flag} must exit 2`);
        assert.match(error.stderr, new RegExp(`unknown option: ${flag}`));
        return true;
      });
    }
  }
  assert.equal(await readFile(context.journalPath, "utf8"), journal, "a refused flag records nothing");
});

test("a journal with historical feedback events validates and continues through Close", async (t) => {
  const context = await fixture({ remote: false });
  t.after(() => rm(context.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  // Written by the pre-MF-1 command: Scope with a recorded rating, Plan skipped, Implement pending.
  await cp(historicalFixture, context.workstreamDirectory, { recursive: true });
  const historical = await readFile(context.journalPath, "utf8");
  const feedbackPath = join(context.workstreamDirectory, "feedback", "events.jsonl");
  const historicalFeedback = await readFile(feedbackPath);
  assert.match(historical, /"feedbackStatus":"pending"[^\n]*"kind":"feedback\.recorded"/);

  const { stdout } = await execFile(process.execPath,
    [cli, "journal", "validate", "--workstream-id", WORKSTREAM, "--repository-root", context.repo],
    { env: context.env, cwd: context.repo });
  const validation = JSON.parse(stdout);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));
  assert.deepEqual(validation.state.feedback.map(({ status }) => status), ["requested", "recorded", "requested", "skipped", "pending"]);

  const verifyEntry = await run(context, "enter", "--stage", "Verify", "--activity", "verification");
  assert.deepEqual(kinds(verifyEntry), ["stage.entered", "activity.entered"]);
  assert.ok(!("pendingFeedback" in verifyEntry), "Verify entry no longer reports Implement's pending feedback");
  await run(context, "exit", "--stage", "Verify", "--activity", "verification");
  await run(context, "enter", "--stage", "Close", "--activity", "closeout");
  const closed = await run(context, "exit", "--stage", "Close", "--activity", "closeout", "--terminal-reason", "workstream-closed");
  assert.deepEqual(kinds(closed), ["activity.completed", "stage.completed", "workstream.closed"]);

  const journal = await readFile(context.journalPath, "utf8");
  assert.ok(journal.startsWith(historical), "history is kept byte for byte");
  assert.doesNotMatch(journal.slice(historical.length), /"kind":"feedback\./);
  assert.deepEqual(await readFile(feedbackPath), historicalFeedback, "feedback/events.jsonl is kept byte for byte");
  const final = await validateLifecycleJournal(context.journalPath);
  assert.equal(final.valid, true, JSON.stringify(final.errors));
  assert.equal(final.state.closed, true);
});

test("rerunning each command changes nothing", async (t) => {
  const context = await fixture();
  t.after(() => rm(context.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

  await mkdir(join(context.workstreamDirectory, "scope"), { recursive: true });
  await writeFile(join(context.workstreamDirectory, "scope", "alignment.md"), "# Alignment\n");

  const invocations = [
    ["enter", "--stage", "Scope", "--activity", "scope"],
    ["accept", "--stage", "Scope", "--activity", "scope", "--artifact", "scope/alignment.md"],
    ["exit", "--stage", "Scope", "--activity", "scope"],
  ];
  for (const invocation of invocations) {
    await run(context, ...invocation);
    const journal = await readFile(context.journalPath, "utf8");
    const receipt = await run(context, ...invocation);
    assert.ok(
      duplicates(receipt).every(Boolean),
      `rerunning ${invocation[0]} must append nothing: ${JSON.stringify(receipt.events)}`,
    );
    assert.equal(await readFile(context.journalPath, "utf8"), journal, `${invocation[0]} rewrote the journal`);
  }
  assert.equal((await validateLifecycleJournal(context.journalPath)).valid, true);
});

test("a failing remote reports the failure without failing the boundary", async (t) => {
  const context = await fixture();
  t.after(() => rm(context.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

  await run(context, "enter", "--stage", "Scope", "--activity", "scope");
  await rm(context.remotePath, { recursive: true, force: true });

  const exited = await run(context, "exit", "--stage", "Scope", "--activity", "scope");
  assert.equal(exited.sync.ok, false);
  assert.ok(JSON.stringify(exited.sync).length > 0, "the sync failure is reported in the receipt");
  assert.deepEqual(kinds(exited), ["activity.completed", "stage.completed"]);
  assert.equal((await validateLifecycleJournal(context.journalPath)).valid, true);

  const report = JSON.parse(
    (await execFile(process.execPath, [cli, "artifacts", "status", "--cwd", context.repo], { env: context.env })).stdout,
  );
  assert.deepEqual(report.unsynced, [WORKSTREAM], "the unsynced workstream is left for status");
});

test("host detection records executionRef only when a known session variable is set", async (t) => {
  assert.equal(detectExecutionRef({}), undefined);
  assert.equal(detectExecutionRef({ PI_SESSION_ID: "   " }), undefined);
  assert.deepEqual(detectExecutionRef({ PI_SESSION_ID: "abc" }), { host: "pi", emittingSessionId: "abc" });
  for (const { host, sessionVariable } of KNOWN_HOSTS) {
    assert.deepEqual(detectExecutionRef({ [sessionVariable]: "session-1" }), { host, emittingSessionId: "session-1" });
  }

  const context = await fixture({ remote: false });
  t.after(() => rm(context.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

  const withoutHost = await run(context, "enter", "--stage", "Scope", "--activity", "scope");
  assert.equal(withoutHost.executionRef, undefined);

  context.env.PI_SESSION_ID = "pi-session-7";
  const withHost = await run(context, "exit", "--stage", "Scope", "--activity", "scope");
  assert.deepEqual(withHost.executionRef, { host: "pi", emittingSessionId: "pi-session-7" });

  const events = (await readFile(context.journalPath, "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  assert.equal(events[0].executionRef, undefined);
  assert.deepEqual(events.at(-1).executionRef, { host: "pi", emittingSessionId: "pi-session-7" });
  assert.equal((await validateLifecycleJournal(context.journalPath)).valid, true);
});

test("idempotency keys are derived, stage-scoped where the stage owns the event, and bounded", async () => {
  const base = {
    workstreamId: "boundary-demo",
    canonicalStage: "Plan",
    attemptOrdinal: 1,
    owningActivity: "planning",
    action: "activity-entered",
  };
  assert.equal(stageBoundaryKey(base), "boundary-demo.plan.a1.planning.activity-entered");
  assert.equal(stageBoundaryKey({ ...base, attemptOrdinal: 2 }), "boundary-demo.plan.a2.planning.activity-entered");
  assert.notEqual(stageBoundaryKey({ ...base, detail: "phase-1" }), stageBoundaryKey({ ...base, detail: "phase-2" }));
  assert.equal(stageBoundaryKey({ ...base, detail: "phase-1" }), stageBoundaryKey({ ...base, detail: "phase-1" }));

  const long = stageBoundaryKey({ ...base, workstreamId: "w".repeat(120), detail: "x".repeat(400) });
  assert.ok(long.length <= 128, `derived key must stay within the private store's limit: ${long.length}`);
  assert.match(long, /^[A-Za-z0-9][A-Za-z0-9._-]*$/);
});

test("the return subcommand wraps a correction episode end to end", async (t) => {
  const context = await fixture({ remote: false });
  t.after(() => rm(context.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

  await run(context, "enter", "--stage", "Scope", "--activity", "scope");
  await run(context, "exit", "--stage", "Scope", "--activity", "scope");
  await run(context, "enter", "--stage", "Plan", "--activity", "planning");

  const opened = await run(
    context,
    "return",
    "--stage",
    "Plan",
    "--activity",
    "planning",
    "--owning-stage",
    "Scope",
    "--owning-activity",
    "scope",
    "--trigger-source",
    "developer-report",
    "--change-kind",
    "outcome-or-acceptance",
    "--evidence-ref",
    "plan/2026-09-17_demo.md",
  );
  assert.deepEqual(kinds(opened), ["return.opened"]);
  const reopened = await run(
    context,
    "return",
    "--stage",
    "Plan",
    "--activity",
    "planning",
    "--owning-stage",
    "Scope",
    "--owning-activity",
    "scope",
    "--trigger-source",
    "developer-report",
    "--change-kind",
    "outcome-or-acceptance",
    "--evidence-ref",
    "plan/2026-09-17_demo.md",
  );
  assert.equal(reopened.episodeId, opened.episodeId, "the episode ID is derived, so a rerun reuses it");
  assert.equal(reopened.events[0].duplicate, true);

  await run(context, "exit", "--stage", "Plan", "--activity", "planning", "--terminal-reason", "superseded");
  await run(context, "enter", "--stage", "Scope", "--activity", "scope");
  const ready = await run(context, "return", "--event", "owner-ready", "--stage", "Scope", "--activity", "scope");
  assert.deepEqual(kinds(ready), ["return.owner-ready"]);
  assert.equal(ready.episodeId, opened.episodeId, "the open episode is found without being named");

  await run(context, "exit", "--stage", "Scope", "--activity", "scope");
  await run(context, "enter", "--stage", "Plan", "--activity", "planning");
  const resumed = await run(context, "return", "--event", "resumed", "--stage", "Plan", "--activity", "planning");
  assert.deepEqual(kinds(resumed), ["return.resumed"]);

  const validation = await validateLifecycleJournal(context.journalPath);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));
  assert.equal(validation.state.returnEpisodeCount, 1);
  assert.equal(validation.state.stageReturnCount, 1);
});

test("a Close exit ends the workstream in one command", async (t) => {
  const context = await fixture({ remote: false });
  t.after(() => rm(context.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

  for (const [stage, activity] of [
    ["Scope", "scope"],
    ["Plan", "planning"],
    ["Implement", "phase"],
    ["Verify", "verification"],
    ["Close", "closeout"],
  ]) {
    await run(context, "enter", "--stage", stage, "--activity", activity);
    if (stage === "Verify") {
      const journal = new URL("../skills/myflow/scripts/lifecycle-journal.mjs", import.meta.url).pathname;
      await execFile(process.execPath, [journal, "verification-completed", "--workstream-id", WORKSTREAM,
        "--repository-root", context.repo, "--stage", "Verify", "--activity", "verification", "--source", "verify",
        "--idempotency-key", "close-pass", "--verification-status", "passed"], { env: context.env });
    }
    const terminal = stage === "Close" ? ["--terminal-reason", "workstream-closed"] : [];
    await run(context, "exit", "--stage", stage, "--activity", activity, ...terminal);
  }

  const validation = await validateLifecycleJournal(context.journalPath);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));
  assert.equal(validation.state.closed, true);
});

test("Close command requires explicit approved gap and retains the observation", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  await writeFile(join(c.workstreamDirectory, "close.md"), "# Approved gap evidence\n");
  for (const [stage, activity] of [["Scope", "scope"], ["Plan", "planning"], ["Implement", "phase"]]) {
    await run(c, "enter", "--stage", stage, "--activity", activity);
    await run(c, "exit", "--stage", stage, "--activity", activity);
  }
  await run(c, "enter", "--stage", "Verify", "--activity", "verification");
  const observed = await run(c, "correct", "--action", "observe", "--stage", "Verify", "--activity", "verification",
    "--finding", "missing stage history", "--owner", "Plan/planning", "--artifact", "workstream.md",
    "--owning-stage", "Plan", "--owning-activity", "planning");
  const journal = new URL("../skills/myflow/scripts/lifecycle-journal.mjs", import.meta.url).pathname;
  await execFile(process.execPath, [journal, "verification-completed", "--workstream-id", WORKSTREAM,
    "--repository-root", c.repo, "--stage", "Verify", "--activity", "verification", "--source", "verify",
    "--idempotency-key", "close-pass", "--verification-status", "passed"], { env: c.env });
  await run(c, "exit", "--stage", "Verify", "--activity", "verification");
  await run(c, "enter", "--stage", "Close", "--activity", "closeout");
  const accepted = await run(c, "accept", "--stage", "Close", "--activity", "closeout", "--artifact", "close.md");
  const flags = ["approve-audit-gap", "--stage", "Close", "--activity", "closeout", "--observation-id", observed.observationId,
    "--gap-name", "missing stage history", "--approved-by", "Owner", "--follow-up", "scope/next-workstream.md",
    "--close-artifact-event", accepted.events[0].eventId];
  const approved = await run(c, ...flags);
  assert.deepEqual(kinds(approved), ["close.audit-gap-approved"]);
  assert.equal((await run(c, ...flags)).events[0].duplicate, true);
  await assert.rejects(run(c, ...flags.map((flag) => flag === "Owner" ? "Other" : flag)), /rewrite/);
  await run(c, "exit", "--stage", "Close", "--activity", "closeout", "--terminal-reason", "workstream-closed");
  const state = (await validateLifecycleJournal(c.journalPath)).state;
  assert.equal(state.closed, true);
  assert.deepEqual(state.unresolvedObservations.map(({ observationId }) => observationId), [observed.observationId]);
});

test("one stage attempt takes a second activity, in Plan and in Verify", async (t) => {
  const context = await fixture();
  t.after(() => rm(context.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

  // Scope: `scope` opens the attempt and `research` continues it, the pair
  // `skills/scope/SKILL.md` documents. It shares `stage.entered`'s duplicate path with the
  // other two stages, so it is asserted here rather than assumed from them.
  await run(context, "enter", "--stage", "Scope", "--activity", "scope");
  const research = await run(context, "enter", "--stage", "Scope", "--activity", "research");
  assert.deepEqual(kinds(research), ["stage.entered", "activity.completed", "activity.entered"]);
  assert.equal(research.events[0].duplicate, true, "the Scope attempt is entered once, whatever the activity");
  await run(context, "exit", "--stage", "Scope", "--activity", "research");

  // Plan: `design` opens the attempt and `planning` continues it, the sequence `design` and
  // `plan` both document. Its `source` differs between the two activities, so a second
  // `stage.entered` built from the passed activity misses the duplicate lookup entirely and
  // the reducer rejects it as an overlapping open attempt.
  await run(context, "enter", "--stage", "Plan", "--activity", "design");
  const planning = await run(context, "enter", "--stage", "Plan", "--activity", "planning");
  assert.deepEqual(kinds(planning), ["stage.entered", "activity.completed", "activity.entered"]);
  assert.equal(planning.events[0].duplicate, true, "the Plan attempt is entered once, whatever the activity");
  await run(context, "exit", "--stage", "Plan", "--activity", "planning");

  await run(context, "enter", "--stage", "Implement", "--activity", "phase", "--label", "phase-1");
  await run(context, "exit", "--stage", "Implement", "--activity", "phase");

  // Verify: `verification` opens the attempt and `review` continues it. Here the two
  // activities share a `source`, so the duplicate is found and the failure was the
  // historical-rewrite guard instead.
  await run(context, "enter", "--stage", "Verify", "--activity", "verification");
  const review = await run(context, "enter", "--stage", "Verify", "--activity", "review");
  assert.deepEqual(kinds(review), ["stage.entered", "activity.completed", "activity.entered"]);
  assert.equal(review.events[0].duplicate, true, "the Verify attempt is entered once, whatever the activity");

  const validation = await validateLifecycleJournal(context.journalPath);
  assert.equal(validation.valid, true, JSON.stringify(validation.errors));

  const attemptsFor = (stage) => validation.state.attempts.filter(({ canonicalStage }) => canonicalStage === stage);
  const activitiesFor = (stage) =>
    validation.state.activities
      .filter(({ canonicalStage }) => canonicalStage === stage)
      .map(({ owningActivity }) => owningActivity);

  assert.deepEqual(attemptsFor("Plan").map(({ openingActivity }) => openingActivity), ["design"]);
  assert.deepEqual(activitiesFor("Plan"), ["design", "planning"]);
  assert.deepEqual(attemptsFor("Verify").map(({ openingActivity }) => openingActivity), ["verification"]);
  assert.deepEqual(activitiesFor("Verify"), ["verification", "review"]);
  assert.deepEqual(attemptsFor("Scope").map(({ openingActivity }) => openingActivity), ["scope"]);
  assert.deepEqual(activitiesFor("Scope"), ["scope", "research"]);
});

test("rerunning a subcommand from a different host session is still a duplicate", async (t) => {
  const context = await fixture({ remote: false });
  t.after(() => rm(context.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));

  // MyFlow stages span sessions by construction: a stage entered in one session is resumed
  // in another, and `executionRef` — the one field that varies between them — is set from
  // the environment with no option controlling it. Every other test in this file runs with
  // every host session variable deleted, which pins that field at the single value under
  // which a cross-session rerun cannot differ. These runs vary it deliberately.
  const runAs = (session, ...args) =>
    run({ ...context, env: { ...context.env, ...(session ? { CLAUDE_CODE_SESSION_ID: session } : {}) } }, ...args);
  const refOf = (session) => ({ host: "claude-code", emittingSessionId: session });

  // absent -> set. The workstream's first entry carries no execution reference at all.
  const opened = await run(context, "enter", "--stage", "Scope", "--activity", "scope");
  assert.equal(opened.executionRef, undefined);
  const reopened = await runAs("claude-session-a", "enter", "--stage", "Scope", "--activity", "scope");
  assert.deepEqual(reopened.executionRef, refOf("claude-session-a"));
  assert.ok(duplicates(reopened).every(Boolean), `the identical enter must be a duplicate: ${JSON.stringify(reopened.events)}`);

  // set -> a different set, the shape a resumed stage actually takes.
  const reopenedAgain = await runAs("claude-session-b", "enter", "--stage", "Scope", "--activity", "scope");
  assert.ok(duplicates(reopenedAgain).every(Boolean), `a third session must also be a duplicate: ${JSON.stringify(reopenedAgain.events)}`);

  // A non-`enter` subcommand, reran across two sessions.
  const alignment = join(context.workstreamDirectory, "scope", "alignment.md");
  await mkdir(join(context.workstreamDirectory, "scope"), { recursive: true });
  await writeFile(alignment, "# Alignment\n");
  const accept = ["accept", "--stage", "Scope", "--activity", "scope", "--artifact", "scope/alignment.md"];
  await runAs("claude-session-a", ...accept);
  const acceptedAgain = await runAs("claude-session-b", ...accept);
  assert.ok(duplicates(acceptedAgain).every(Boolean), `accept must be a duplicate across sessions: ${JSON.stringify(acceptedAgain.events)}`);

  // The load-bearing half of the same guard is untouched: when the artifact's bytes change,
  // the rerun is a rewrite of history and is refused, from any session.
  await writeFile(alignment, "# Alignment, revised\n");
  await assert.rejects(
    () => runAs("claude-session-c", ...accept),
    /would rewrite a historical event/,
    "accept after the artifact changes must still fail on the digest",
  );
  await writeFile(alignment, "# Alignment\n");

  // set -> absent, the direction that is not a workaround either.
  const exit = ["exit", "--stage", "Scope", "--activity", "scope"];
  await runAs("claude-session-a", ...exit);
  const exitedAgain = await runAs(null, ...exit);
  assert.ok(duplicates(exitedAgain).every(Boolean), `exit must be a duplicate with the variable unset: ${JSON.stringify(exitedAgain.events)}`);

  // The documented mid-stage activity switch, across a session boundary.
  await runAs("claude-session-a", "enter", "--stage", "Plan", "--activity", "design");
  const planning = await runAs("claude-session-b", "enter", "--stage", "Plan", "--activity", "planning");
  assert.deepEqual(kinds(planning), ["stage.entered", "activity.completed", "activity.entered"]);
  assert.equal(planning.events[0].duplicate, true, "the Plan attempt is entered once, whatever session continues it");

  // The journal keeps the first emitter's provenance and discards every later candidate.
  const events = (await readFile(context.journalPath, "utf8")).trim().split("\n").map((line) => JSON.parse(line));
  const entered = (stage) => events.find(({ kind, canonicalStage }) => kind === "stage.entered" && canonicalStage === stage);
  assert.equal(entered("Scope").executionRef, undefined, "the first Scope entry had no execution reference and keeps none");
  assert.deepEqual(entered("Plan").executionRef, refOf("claude-session-a"), "the Plan entry keeps its first emitter");
  assert.equal((await validateLifecycleJournal(context.journalPath)).valid, true);
});

async function evidence(context, path = "finding.md") {
  await writeFile(join(context.workstreamDirectory, path), `# ${path}\n`);
  return path;
}

async function journeyToVerify(context) {
  for (const [stage, activity] of [["Scope", "scope"], ["Plan", "planning"], ["Implement", "phase"]]) {
    await run(context, "enter", "--stage", stage, "--activity", activity);
    await run(context, "exit", "--stage", stage, "--activity", activity);
  }
  return run(context, "enter", "--stage", "Verify", "--activity", "verification");
}

test("intent-first correction resumes Verify with an immutable observation and safe cross-session retry", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await journeyToVerify(c);
  await evidence(c);
  const intent = ["correct", "--action", "route", "--stage", "Verify", "--activity", "verification", "--artifact", "finding.md", "--finding", "failed check", "--owner", "implementer", "--owning-stage", "Implement", "--owning-activity", "phase", "--trigger-source", "verification-evidence", "--change-kind", "implementation"];
  const initial = await run(c, ...intent);
  assert.equal(initial.disposition, "canonical");
  assert.deepEqual(kinds(initial).slice(0, 2), ["action.observed", "correction.opened"]);
  assert.match(initial.observationId, /^observation_/);
  assert.equal(initial.currentAttempt.canonicalStage, "Implement");
  const before = await readFile(c.journalPath, "utf8");
  c.env.PI_SESSION_ID = "later-session";
  const retry = await run(c, ...intent);
  assert.equal(retry.observationId, initial.observationId);
  assert.equal(retry.disposition, "canonical");
  assert.equal(await readFile(c.journalPath, "utf8"), before);
  await assert.rejects(run(c, ...intent.map((arg) => arg === "failed check" ? "changed finding" : arg)), /rewrite|conflict/);

  const ownerEvidence = await run(c, "accept", "--stage", "Implement", "--activity", "phase", "--artifact", "finding.md");
  await run(c, "correct", "--action", "ready", "--stage", "Implement", "--activity", "phase", "--episode-id", initial.episodeId);
  await run(c, "exit", "--stage", "Implement", "--activity", "phase");
  const afterOwnerExit = await run(c, ...intent);
  assert.equal(afterOwnerExit.disposition, "canonical", "retry after owner exit retains the original route");
  assert.equal(afterOwnerExit.observationId, initial.observationId);
  await run(c, "correct", "--action", "assess", "--stage", "Verify", "--activity", "verification", "--episode-id", initial.episodeId,
    "--artifact", "finding.md", "--disposition", "resume", "--rerun-check", "fresh check");
  const resumed = await run(c, "correct", "--action", "resume", "--stage", "Verify", "--activity", "verification", "--episode-id", initial.episodeId);
  assert.equal(resumed.currentAttempt.attemptId, initial.sourceAttempt.attemptId);
  const linked = await run(c, "correct", "--action", "resolve", "--stage", "Verify", "--activity", "verification",
    "--observation-id", initial.observationId,
    "--linked-event", initial.events.find(({ kind }) => kind === "stage.entered").eventId,
    "--linked-event", resumed.events.find(({ kind }) => kind === "return.resumed").eventId,
    "--linked-attempt", initial.currentAttempt.attemptId,
    "--linked-attempt", initial.sourceAttempt.attemptId,
    "--linked-artifact-event", ownerEvidence.events[0].eventId);
  assert.deepEqual(linked.unresolvedIds, []);
  const state = (await validateLifecycleJournal(c.journalPath)).state;
  assert.deepEqual(state.pendingVerificationEpisodeIds, [initial.episodeId]);
  await run(c, "correct", "--action", "pass", "--stage", "Verify", "--activity", "verification", "--episode-id", initial.episodeId);
  await run(c, "correct", "--action", "close", "--stage", "Verify", "--activity", "verification", "--episode-id", initial.episodeId);
  assert.equal((await validateLifecycleJournal(c.journalPath)).state.returns[0].status, "closed");
});

test("record-only provisional correction reconciles later truthful attempts, not historical bytes", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await journeyToVerify(c);
  await evidence(c);
  const provisional = await run(c, "correct", "--action", "observe", "--stage", "Verify", "--activity", "verification", "--artifact", "finding.md", "--finding", "uncertain owner", "--owner", "researcher", "--owning-stage", "Scope", "--owning-activity", "scope");
  assert.equal(provisional.disposition, "provisional");
  assert.deepEqual(kinds(provisional), ["action.observed"]);
  assert.equal(provisional.currentAttempt.canonicalStage, "Verify");
  assert.equal(provisional.unresolvedIds.length, 1);
  assert.ok(provisional.nextAction);
  const original = await readFile(c.journalPath, "utf8");
  const routed = await run(c, "correct", "--action", "route", "--stage", "Verify", "--activity", "verification", "--observation-id", provisional.observationId,
    "--owning-stage", "Implement", "--owning-activity", "phase", "--trigger-source", "developer-report", "--change-kind", "implementation");
  assert.equal(routed.disposition, "canonical");
  assert.ok((await readFile(c.journalPath, "utf8")).startsWith(original));
  const ownerEvidence = await run(c, "accept", "--stage", "Implement", "--activity", "phase", "--artifact", "finding.md");
  await run(c, "correct", "--action", "ready", "--stage", "Implement", "--activity", "phase", "--episode-id", routed.episodeId);
  await run(c, "exit", "--stage", "Implement", "--activity", "phase");
  await run(c, "correct", "--action", "assess", "--stage", "Verify", "--activity", "verification", "--episode-id", routed.episodeId,
    "--artifact", "finding.md", "--disposition", "resume", "--rerun-check", "review");
  const resumed = await run(c, "correct", "--action", "resume", "--stage", "Verify", "--activity", "verification", "--episode-id", routed.episodeId);
  const resolved = await run(c, "correct", "--action", "resolve", "--stage", "Verify", "--activity", "verification",
    "--observation-id", provisional.observationId,
    "--linked-event", routed.events.find(({ kind }) => kind === "stage.entered").eventId,
    "--linked-event", resumed.events.find(({ kind }) => kind === "return.resumed").eventId,
    "--linked-attempt", routed.currentAttempt.attemptId, "--linked-attempt", provisional.sourceAttempt.attemptId,
    "--linked-artifact-event", ownerEvidence.events[0].eventId);
  assert.deepEqual(resolved.unresolvedIds, []);
  assert.ok((await readFile(c.journalPath, "utf8")).startsWith(original));
});

test("observation ID retries check evidence bytes even when --artifact is omitted", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await journeyToVerify(c); await evidence(c);
  const original = await run(c, "correct", "--action", "observe", "--stage", "Verify", "--activity", "verification",
    "--artifact", "finding.md", "--finding", "new defect", "--owner", "tentative", "--owning-stage", "Implement", "--owning-activity", "phase");
  const flags = ["correct", "--action", "route", "--stage", "Verify", "--activity", "verification",
    "--observation-id", original.observationId, "--owning-stage", "Implement", "--owning-activity", "phase",
    "--trigger-source", "verification-evidence", "--change-kind", "implementation"];
  await writeFile(join(c.workstreamDirectory, "finding.md"), "changed evidence\n");
  const bytes = await readFile(c.journalPath, "utf8");
  await assert.rejects(run(c, ...flags), /conflict|digest|evidence/);
  await assert.rejects(run(c, ...flags, "--artifact", "finding.md"), /conflict|digest|evidence/);
  assert.equal(await readFile(c.journalPath, "utf8"), bytes);
  await evidence(c);
  const routed = await run(c, ...flags);
  assert.equal(routed.observationId, original.observationId);
  assert.equal(routed.disposition, "canonical");
  assert.equal((await run(c, ...flags)).observationId, original.observationId);
});

test("same-episode reroute resolves only with initial route and final owner's accepted evidence", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await journeyToVerify(c); await evidence(c);
  const initial = await run(c, "correct", "--action", "route", "--stage", "Verify", "--activity", "verification",
    "--artifact", "finding.md", "--finding", "implementation diagnosis", "--owner", "implementer",
    "--owning-stage", "Implement", "--owning-activity", "phase", "--trigger-source", "verification-evidence", "--change-kind", "implementation");
  const initialEvidence = await run(c, "accept", "--stage", "Implement", "--activity", "phase", "--artifact", "finding.md");
  const reroute = await run(c, "return", "--event", "rerouted", "--stage", "Implement", "--activity", "phase",
    "--episode-id", initial.episodeId, "--owning-stage", "Plan", "--owning-activity", "planning", "--change-kind", "plan");
  await run(c, "exit", "--stage", "Implement", "--activity", "phase", "--terminal-reason", "abandoned");
  const plan = await run(c, "enter", "--stage", "Plan", "--activity", "planning");
  const planAttemptId = (await validateLifecycleJournal(c.journalPath)).state.currentAttemptId;
  const accepted = await run(c, "accept", "--stage", "Plan", "--activity", "planning", "--artifact", "finding.md");
  await run(c, "correct", "--action", "ready", "--stage", "Plan", "--activity", "planning", "--episode-id", initial.episodeId);
  await run(c, "exit", "--stage", "Plan", "--activity", "planning");
  await run(c, "enter", "--stage", "Implement", "--activity", "phase");
  await run(c, "exit", "--stage", "Implement", "--activity", "phase");
  await run(c, "correct", "--action", "assess", "--stage", "Verify", "--activity", "verification", "--episode-id", initial.episodeId,
    "--artifact", "finding.md", "--disposition", "resume", "--rerun-check", "review");
  const resumed = await run(c, "correct", "--action", "resume", "--stage", "Verify", "--activity", "verification", "--episode-id", initial.episodeId);
  const links = ["correct", "--action", "resolve", "--stage", "Verify", "--activity", "verification",
    "--observation-id", initial.observationId, "--linked-event", plan.events.find(({ kind }) => kind === "stage.entered").eventId,
    "--linked-event", resumed.events.find(({ kind }) => kind === "return.resumed").eventId,
    "--linked-attempt", planAttemptId,
    "--linked-attempt", initial.sourceAttempt.attemptId, "--linked-artifact-event", accepted.events[0].eventId];
  await assert.rejects(run(c, ...links.map((value) => value === accepted.events[0].eventId
    ? initialEvidence.events[0].eventId : value),
    "--linked-event", initial.events.find(({ kind }) => kind === "stage.entered").eventId,
    "--linked-attempt", initial.currentAttempt.attemptId), /accepted owner evidence/);
  const resolved = await run(c, ...links);
  assert.deepEqual(resolved.unresolvedIds, []);
  const episode = (await validateLifecycleJournal(c.journalPath)).state.returns[0];
  assert.deepEqual(episode.routes.map(({ stage }) => stage), ["Implement", "Plan"]);
  assert.equal(episode.routes[1].eventId, reroute.events[0].eventId);
});

test("named next slice starts Plan without correction or invented acceptance", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await evidence(c, "scope.md"); await evidence(c, "design.md"); await evidence(c, "plan.md");
  await run(c, "enter", "--stage", "Scope", "--activity", "scope");
  const scope = await run(c, "accept", "--stage", "Scope", "--activity", "scope", "--artifact", "scope.md");
  await run(c, "exit", "--stage", "Scope", "--activity", "scope");
  await run(c, "enter", "--stage", "Plan", "--activity", "design");
  const design = await run(c, "accept", "--stage", "Plan", "--activity", "design", "--artifact", "design.md");
  await run(c, "enter", "--stage", "Plan", "--activity", "planning");
  const plan = await run(c, "accept", "--stage", "Plan", "--activity", "planning", "--artifact", "plan.md");
  await run(c, "exit", "--stage", "Plan", "--activity", "planning");
  await run(c, "enter", "--stage", "Implement", "--activity", "phase");
  await run(c, "exit", "--stage", "Implement", "--activity", "phase");
  await run(c, "enter", "--stage", "Verify", "--activity", "verification");
  const journal = new URL("../skills/myflow/scripts/lifecycle-journal.mjs", import.meta.url).pathname;
  await execFile(process.execPath, [journal, "verification-completed", "--workstream-id", WORKSTREAM, "--repository-root", c.repo, "--stage", "Verify", "--activity", "verification", "--source", "verify", "--idempotency-key", "initial-pass", "--verification-status", "passed"], { env: c.env });
  await run(c, "exit", "--stage", "Verify", "--activity", "verification");
  const next = await run(c, "slice", "--stage", "Plan", "--activity", "planning", "--slice", "rollout-east", "--artifact", "plan.md",
    "--planning-basis", plan.events[0].eventId, "--scope-basis", scope.events[0].eventId, "--design-basis", design.events[0].eventId);
  assert.equal(next.disposition, "canonical");
  assert.deepEqual(kinds(next).slice(0, 2), ["action.observed", "slice.started"]);
  assert.equal(next.currentAttempt.canonicalStage, "Plan");
  const repeated = await run(c, "slice", "--stage", "Plan", "--activity", "planning", "--slice", "rollout-east", "--artifact", "plan.md",
    "--planning-basis", plan.events[0].eventId, "--scope-basis", scope.events[0].eventId, "--design-basis", design.events[0].eventId);
  assert.equal(repeated.observationId, next.observationId);
  assert.equal(repeated.disposition, "canonical");
  assert.equal((await validateLifecycleJournal(c.journalPath)).state.slices[0].status, "planning");
});

test("ended attempt rejects new accept, enter and exit without claiming a stage", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await evidence(c);
  await run(c, "enter", "--stage", "Scope", "--activity", "scope");
  await run(c, "exit", "--stage", "Scope", "--activity", "scope");
  const before = await readFile(c.journalPath, "utf8");
  await assert.rejects(run(c, "enter", "--stage", "Scope", "--activity", "scope"), /ended|terminal/);
  await assert.rejects(run(c, "accept", "--stage", "Scope", "--activity", "scope", "--artifact", "finding.md"), /ended|terminal/);
  await assert.rejects(run(c, "exit", "--stage", "Scope", "--activity", "scope", "--terminal-reason", "abandoned"),
    /conflict|ended|terminal/);
  assert.ok(duplicates(await run(c, "exit", "--stage", "Scope", "--activity", "scope")).every(Boolean),
    "an identical exit retry is a duplicate");
  assert.equal(await readFile(c.journalPath, "utf8"), before);
});

test("completed Scope revision and linked resolution have no fictional Plan visit", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await evidence(c);
  await run(c, "enter", "--stage", "Scope", "--activity", "scope");
  await run(c, "exit", "--stage", "Scope", "--activity", "scope");
  const original = (await validateLifecycleJournal(c.journalPath)).state.attempts[0].attemptId;
  const revised = await run(c, "correct", "--action", "revise", "--stage", "Scope", "--activity", "scope", "--artifact", "finding.md",
    "--finding", "new research", "--owner", "scope owner");
  assert.equal(revised.disposition, "canonical");
  assert.deepEqual(kinds(revised).slice(0, 3), ["action.observed", "revision.opened", "stage.entered"]);
  assert.equal(revised.currentAttempt.canonicalStage, "Scope");
  const accepted = await run(c, "accept", "--stage", "Scope", "--activity", "scope", "--artifact", "finding.md");
  const transition = revised.events.find(({ kind }) => kind === "stage.entered");
  const resolved = await run(c, "correct", "--action", "resolve", "--stage", "Scope", "--activity", "scope",
    "--observation-id", revised.observationId, "--linked-event", transition.eventId,
    "--linked-attempt", revised.currentAttempt.attemptId, "--linked-artifact-event", accepted.events[0].eventId);
  assert.deepEqual(resolved.unresolvedIds, []);
  const state = (await validateLifecycleJournal(c.journalPath)).state;
  assert.equal(state.attempts.length, 2);
  assert.equal(state.attempts[1].revisionSourceAttemptId, original);
  assert.equal(state.attempts[0].status, "advanced");
  assert.ok(state.attempts.every(({ canonicalStage }) => canonicalStage === "Scope"));
});

test("nested child validates locally before parent resumes and closes child-first", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await journeyToVerify(c);
  await evidence(c); await evidence(c, "child.md");
  const route = async (stage, activity, artifact, ownerStage, ownerActivity, changeKind) => run(c,
    "correct", "--action", "route", "--stage", stage, "--activity", activity, "--artifact", artifact,
    "--finding", artifact, "--owner", "owner", "--owning-stage", ownerStage,
    "--owning-activity", ownerActivity, "--trigger-source", "verification-evidence", "--change-kind", changeKind);
  const parent = await route("Verify", "verification", "finding.md", "Implement", "phase", "implementation");
  const child = await route("Implement", "phase", "child.md", "Plan", "planning", "plan");
  assert.equal(child.disposition, "canonical");
  assert.equal(child.currentAttempt.canonicalStage, "Plan");
  await run(c, "correct", "--action", "ready", "--stage", "Plan", "--activity", "planning", "--episode-id", child.episodeId);
  await run(c, "exit", "--stage", "Plan", "--activity", "planning");
  await run(c, "correct", "--action", "assess", "--stage", "Implement", "--activity", "phase", "--episode-id", child.episodeId,
    "--artifact", "child.md", "--disposition", "resume", "--rerun-check", "local test");
  await run(c, "correct", "--action", "resume", "--stage", "Implement", "--activity", "phase", "--episode-id", child.episodeId);
  await run(c, "correct", "--action", "ready", "--stage", "Implement", "--activity", "phase", "--episode-id", parent.episodeId);
  // Legacy episode events can still record local validation, but new guidance
  // does not make them a prerequisite for an ordinary stage transition.
  await run(c, "correct", "--action", "validate", "--stage", "Implement", "--activity", "phase", "--episode-id", child.episodeId, "--artifact", "child.md");
  await run(c, "exit", "--stage", "Implement", "--activity", "phase");
  await run(c, "correct", "--action", "assess", "--stage", "Verify", "--activity", "verification", "--episode-id", parent.episodeId,
    "--artifact", "finding.md", "--disposition", "resume", "--rerun-check", "full review");
  await run(c, "correct", "--action", "resume", "--stage", "Verify", "--activity", "verification", "--episode-id", parent.episodeId);
  for (const episodeId of [child.episodeId, parent.episodeId]) {
    await run(c, "correct", "--action", "pass", "--stage", "Verify", "--activity", "verification", "--episode-id", episodeId);
  }
  await assert.rejects(run(c, "correct", "--action", "close", "--stage", "Verify", "--activity", "verification", "--episode-id", parent.episodeId), /child first/);
  await run(c, "correct", "--action", "close", "--stage", "Verify", "--activity", "verification", "--episode-id", child.episodeId);
  await run(c, "correct", "--action", "close", "--stage", "Verify", "--activity", "verification", "--episode-id", parent.episodeId);
  const state = (await validateLifecycleJournal(c.journalPath)).state;
  assert.deepEqual(state.pendingVerificationEpisodeIds, []);
  assert.equal(state.returns[1].parentEpisodeId, parent.episodeId);
});

test("post-terminal finding routes independently of prior pending route", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await journeyToVerify(c);
  await evidence(c);
  const older = await run(c, "return", "--stage", "Verify", "--activity", "verification",
    "--owning-stage", "Plan", "--owning-activity", "planning", "--trigger-source", "verification-evidence", "--change-kind", "plan");
  const terminal = await run(c, "exit", "--stage", "Verify", "--activity", "verification", "--terminal-reason", "superseded");
  const routed = await run(c, "correct", "--action", "route", "--stage", "Verify", "--activity", "verification", "--artifact", "finding.md",
    "--finding", "separate implementation defect", "--owner", "implementer", "--owning-stage", "Implement", "--owning-activity", "phase",
    "--trigger-source", "developer-report", "--change-kind", "implementation");
  assert.equal(routed.disposition, "canonical");
  assert.equal(routed.sourceAttempt.attemptId, terminal.events.at(-1).attemptId);
  assert.equal(routed.currentAttempt.canonicalStage, "Implement");
  const state = (await validateLifecycleJournal(c.journalPath)).state;
  assert.equal(state.returns[0].episodeId, older.episodeId);
  assert.equal(state.returns[0].status, "open");
  assert.equal(state.returns[1].postTerminal, true);
  assert.equal(state.attempts.find(({ attemptId }) => attemptId === routed.sourceAttempt.attemptId).status, "superseded");
});

test("assessed supersession ends the detecting attempt and its retry is a duplicate", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await journeyToVerify(c);
  await evidence(c);
  const routed = await run(c, "correct", "--action", "route", "--stage", "Verify", "--activity", "verification",
    "--artifact", "finding.md", "--finding", "changed implementation", "--owner", "implementer",
    "--owning-stage", "Implement", "--owning-activity", "phase", "--trigger-source", "verification-evidence", "--change-kind", "implementation");
  await run(c, "correct", "--action", "ready", "--stage", "Implement", "--activity", "phase", "--episode-id", routed.episodeId);
  await run(c, "exit", "--stage", "Implement", "--activity", "phase");
  await run(c, "correct", "--action", "assess", "--stage", "Verify", "--activity", "verification", "--episode-id", routed.episodeId,
    "--artifact", "finding.md", "--disposition", "supersede", "--rerun-check", "full review");
  const disposition = ["correct", "--action", "supersede", "--stage", "Verify", "--activity", "verification",
    "--episode-id", routed.episodeId];
  const first = await run(c, ...disposition);
  assert.ok(!("feedback" in first), "supersession records no feedback");
  assert.notEqual(first.currentAttempt.attemptId, routed.sourceAttempt.attemptId);
  const retry = await run(c, ...disposition);
  assert.ok(duplicates(retry).every(Boolean), JSON.stringify(retry.events));
  const state = (await validateLifecycleJournal(c.journalPath)).state;
  assert.equal(state.attempts.find(({ attemptId }) => attemptId === routed.sourceAttempt.attemptId).status, "superseded");
  assert.doesNotMatch(await readFile(c.journalPath, "utf8"), /"kind":"feedback\./);
});

test("latest advanced Verify can route a post-terminal finding at the command boundary", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await journeyToVerify(c); await evidence(c);
  const exit = await run(c, "exit", "--stage", "Verify", "--activity", "verification");
  const prior = await readFile(c.journalPath, "utf8");
  const route = await run(c, "correct", "--action", "route", "--stage", "Verify", "--activity", "verification",
    "--finding", "late defect", "--owner", "implementer", "--artifact", "finding.md",
    "--owning-stage", "Implement", "--owning-activity", "phase", "--trigger-source", "developer-report", "--change-kind", "implementation");
  assert.equal(route.disposition, "canonical");
  assert.equal(route.sourceAttempt.attemptId, exit.events.at(-1).attemptId);
  assert.equal(route.currentAttempt.canonicalStage, "Implement");
  assert.ok((await readFile(c.journalPath, "utf8")).startsWith(prior));
});

test("Verify to Plan command cannot assess or resume before corrective Implement completes", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await journeyToVerify(c); await evidence(c);
  const route = await run(c, "correct", "--action", "route", "--stage", "Verify", "--activity", "verification",
    "--finding", "plan defect", "--owner", "planner", "--artifact", "finding.md",
    "--owning-stage", "Plan", "--owning-activity", "planning", "--trigger-source", "verification-evidence", "--change-kind", "plan");
  assert.equal(route.disposition, "canonical");
  await run(c, "correct", "--action", "ready", "--stage", "Plan", "--activity", "planning", "--episode-id", route.episodeId);
  await run(c, "exit", "--stage", "Plan", "--activity", "planning");
  const assess = ["correct", "--action", "assess", "--stage", "Verify", "--activity", "verification",
    "--episode-id", route.episodeId, "--artifact", "finding.md", "--disposition", "resume", "--rerun-check", "review"];
  await assert.rejects(run(c, ...assess), /downstream stages in order/);
  await run(c, "enter", "--stage", "Implement", "--activity", "phase");
  await assert.rejects(run(c, ...assess), /downstream stages in order|suspended detecting attempt/);
  await run(c, "exit", "--stage", "Implement", "--activity", "phase");
  await run(c, ...assess);
  const resumed = await run(c, "correct", "--action", "resume", "--stage", "Verify", "--activity", "verification", "--episode-id", route.episodeId);
  assert.equal(resumed.currentAttempt.attemptId, route.sourceAttempt.attemptId);
});

test("same-stage Plan correction returns to design within the original attempt", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await run(c, "enter", "--stage", "Scope", "--activity", "scope");
  await run(c, "exit", "--stage", "Scope", "--activity", "scope");
  await run(c, "enter", "--stage", "Plan", "--activity", "design");
  await run(c, "enter", "--stage", "Plan", "--activity", "planning");
  await evidence(c);
  const flags = ["correct", "--action", "route", "--stage", "Plan", "--activity", "planning",
    "--finding", "design premise changed", "--owner", "designer", "--artifact", "finding.md",
    "--owning-stage", "Plan", "--owning-activity", "design", "--trigger-source", "verification-evidence", "--change-kind", "architecture"];
  const first = await run(c, ...flags);
  assert.equal(first.disposition, "canonical");
  assert.equal(first.currentAttempt.attemptId, first.sourceAttempt.attemptId);
  assert.equal((await validateLifecycleJournal(c.journalPath)).state.activities.at(-1).owningActivity, "design");
  assert.equal((await run(c, ...flags)).observationId, first.observationId);
  const accepted = await run(c, "accept", "--stage", "Plan", "--activity", "design", "--artifact", "finding.md");
  await run(c, "correct", "--action", "ready", "--stage", "Plan", "--activity", "design", "--episode-id", first.episodeId);
  await run(c, "correct", "--action", "assess", "--stage", "Plan", "--activity", "design", "--episode-id", first.episodeId,
    "--artifact", "finding.md", "--disposition", "resume", "--reusable-evidence", "accepted design", "--invalidated-evidence", "old plan", "--rerun-check", "plan review");
  await run(c, "enter", "--stage", "Plan", "--activity", "planning", "--label", "replanned");
  const resumeFlags = ["correct", "--action", "resume", "--stage", "Plan", "--activity", "planning", "--episode-id", first.episodeId];
  const resumed = await run(c, ...resumeFlags);
  const beforeRetry = await readFile(c.journalPath, "utf8");
  assert.ok((await run(c, ...resumeFlags)).events.every(({ duplicate }) => duplicate));
  assert.equal(await readFile(c.journalPath, "utf8"), beforeRetry);
  await run(c, "correct", "--action", "resolve", "--stage", "Plan", "--activity", "planning",
    "--observation-id", first.observationId,
    "--linked-event", first.events.find(({ kind }) => kind === "activity.entered").eventId,
    "--linked-event", resumed.events.find(({ kind }) => kind === "return.resumed").eventId,
    "--linked-attempt", first.sourceAttempt.attemptId,
    "--linked-artifact-event", accepted.events[0].eventId);
  const state = (await validateLifecycleJournal(c.journalPath)).state;
  assert.equal(state.attempts.filter(({ canonicalStage }) => canonicalStage === "Plan").length, 1);
  assert.equal(state.returns[0].status, "resumed");
});

test("distinct findings in one evidence file have separate selectors and stable conflicting retries", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await journeyToVerify(c); await evidence(c);
  const base = ["correct", "--action", "route", "--stage", "Verify", "--activity", "verification",
    "--artifact", "finding.md", "--finding", "first defect", "--owner", "implementer", "--finding-selector", "CR-1",
    "--owning-stage", "Implement", "--owning-activity", "phase", "--trigger-source", "verification-evidence", "--change-kind", "implementation"];
  const first = await run(c, ...base);
  assert.equal(first.disposition, "canonical");
  const second = await run(c, ...base.map((value) => value === "CR-1" ? "CR-2" : value === "first defect" ? "second defect" : value),
    "--source-attempt-id", first.sourceAttempt.attemptId);
  assert.notEqual(second.observationId, first.observationId);
  assert.equal(second.disposition, "provisional", "a distinct finding is recorded even when its route is currently blocked");
  const before = await readFile(c.journalPath, "utf8");
  const retry = await run(c, ...base);
  assert.equal(retry.observationId, first.observationId);
  assert.equal(await readFile(c.journalPath, "utf8"), before);
  await assert.rejects(run(c, ...base.map((value) => value === "first defect" ? "changed defect" : value)), /rewrite|conflict/);
});

test("observation remains local and reports remote sync failure", async (t) => {
  const c = await fixture();
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await run(c, "enter", "--stage", "Scope", "--activity", "scope");
  await evidence(c);
  await rm(c.remotePath, { recursive: true, force: true });
  const observed = await run(c, "correct", "--action", "observe", "--stage", "Scope", "--activity", "scope",
    "--artifact", "finding.md", "--finding", "authorized work awaiting route", "--owner", "scope owner");
  assert.equal(observed.disposition, "provisional");
  assert.equal(observed.sync.ok, false);
  const validation = await validateLifecycleJournal(c.journalPath);
  assert.equal(validation.valid, true);
  assert.deepEqual(validation.state.unresolvedObservations.map(({ observationId }) => observationId), [observed.observationId]);
});

test("semantic Plan design entry switches to planning without a second stage entry", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await journeyToVerify(c); await evidence(c);
  const route = await run(c, "correct", "--action", "route", "--stage", "Verify", "--activity", "verification",
    "--artifact", "finding.md", "--finding", "design defect", "--owner", "designer", "--owning-stage", "Plan",
    "--owning-activity", "design", "--trigger-source", "verification-evidence", "--change-kind", "architecture");
  assert.equal(route.disposition, "canonical");
  await run(c, "accept", "--stage", "Plan", "--activity", "design", "--artifact", "finding.md");
  const planning = await run(c, "enter", "--stage", "Plan", "--activity", "planning");
  assert.deepEqual(kinds(planning), ["activity.completed", "activity.entered"]);
  const state = (await validateLifecycleJournal(c.journalPath)).state;
  assert.equal(state.attempts.filter(({ canonicalStage }) => canonicalStage === "Plan").length, 2);
  assert.equal(state.activities.at(-1).owningActivity, "planning");
});

test("invalid change-kind owner rejects before observation; authorized blocked route remains provisional", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true }));
  await journeyToVerify(c); await evidence(c);
  const flags = ["correct", "--action", "route", "--stage", "Verify", "--activity", "verification", "--artifact", "finding.md",
    "--finding", "invalid owner", "--owner", "researcher", "--owning-stage", "Scope", "--owning-activity", "scope",
    "--trigger-source", "developer-report", "--change-kind", "implementation"];
  const before = await readFile(c.journalPath, "utf8");
  await assert.rejects(run(c, ...flags), /implementation corrections route to Implement\/phase/);
  assert.equal(await readFile(c.journalPath, "utf8"), before);
  const first = await run(c, ...flags.map((value) => value === "Scope" ? "Implement" : value === "scope" ? "phase" : value));
  assert.equal(first.disposition, "canonical");
  const blocked = await run(c, ...flags.map((value) => value === "Scope" ? "Implement" : value === "scope" ? "phase" : value === "invalid owner" ? "another finding" : value), "--finding-selector", "other", "--source-attempt-id", first.sourceAttempt.attemptId);
  assert.equal(blocked.disposition, "provisional");
  assert.deepEqual(kinds(blocked), ["action.observed"]);
});

test("a decision request keeps Verify blocked until resume unblocks, exits, and enters the owning stage", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  const journal = new URL("../skills/myflow/scripts/lifecycle-journal.mjs", import.meta.url).pathname;
  const record = (kind, key, ...extra) => execFile(process.execPath, [journal, kind, "--workstream-id", WORKSTREAM,
    "--repository-root", c.repo, "--stage", "Verify", "--activity", "verification", "--source", "verify",
    "--idempotency-key", key, "--block-id", "decision-request", ...extra], { env: c.env });
  const exitSuperseded = () => run(c, "exit", "--stage", "Verify", "--activity", "verification", "--terminal-reason", "superseded");
  await journeyToVerify(c);

  // Escalation: block, and do not exit. An exit while blocked is refused.
  await record("stage-blocked", "decision-request-1", "--reason", "Waiting on the decision owner");
  await assert.rejects(exitSuperseded(), /blocked activity must resume/);
  let state = (await validateLifecycleJournal(c.journalPath)).state;
  assert.equal(state.currentStage, "Verify");
  assert.equal(state.currentBlockId, "decision-request", "the Verify attempt stays open and blocked");

  // Resume on a fix decision: unblock, exit as superseded, then enter the owning stage.
  await record("stage-unblocked", "decision-request-1-done");
  await exitSuperseded();
  await run(c, "enter", "--stage", "Plan", "--activity", "planning");
  const result = await validateLifecycleJournal(c.journalPath);
  assert.equal(result.valid, true, JSON.stringify(result.errors));
  state = result.state;
  assert.equal(state.currentStage, "Plan");
  assert.equal(state.currentBlockId, null);
  const verify = state.attempts.filter(({ canonicalStage }) => canonicalStage === "Verify").at(-1);
  assert.equal(verify.terminalReason, "superseded");
});

test("each escalation needs its own stage-blocked key; a reused key records nothing", async (t) => {
  const c = await fixture({ remote: false });
  t.after(() => rm(c.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  const journal = new URL("../skills/myflow/scripts/lifecycle-journal.mjs", import.meta.url).pathname;
  const record = (kind, key, ...extra) => execFile(process.execPath, [journal, kind, "--workstream-id", WORKSTREAM,
    "--repository-root", c.repo, "--stage", "Verify", "--activity", "verification", "--source", "verify",
    "--idempotency-key", key, "--block-id", "decision-request", ...extra], { env: c.env });
  const blockId = async () => (await validateLifecycleJournal(c.journalPath)).state.currentBlockId;
  await journeyToVerify(c);

  // First escalation, then a defer decision that answers it.
  await record("stage-blocked", "decision-request-20261227T180000Z", "--reason", "Waiting on the decision owner");
  assert.equal(await blockId(), "decision-request");
  await record("stage-unblocked", "decision-request-20261227T180000Z-done");
  assert.equal(await blockId(), null);

  // A second escalation that reuses the first key records nothing, so the workstream is not blocked.
  await record("stage-blocked", "decision-request-20261227T180000Z", "--reason", "Waiting on the decision owner");
  assert.equal(await blockId(), null, "a reused key is a duplicate and does not block");

  // Its own key blocks again, and the matching key unblocks it.
  await record("stage-blocked", "decision-request-20261227T190000Z", "--reason", "Waiting on the decision owner");
  assert.equal(await blockId(), "decision-request");
  await record("stage-unblocked", "decision-request-20261227T190000Z-done");
  const result = await validateLifecycleJournal(c.journalPath);
  assert.equal(result.valid, true, JSON.stringify(result.errors));
  assert.equal(result.state.currentBlockId, null);
});
