#!/usr/bin/env node

import { realpathSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

import { resolveWorkstreamRoot } from "./lib/artifact-store.mjs";
import { resolveRepositoryContext } from "./lib/repository-context.mjs";
import {
  appendLifecycleEvent,
  validateLifecycleJournal,
} from "./lib/lifecycle-store.mjs";

const COMMANDS = Object.freeze({
  "workstream-created": "workstream.created",
  "stage-entered": "stage.entered",
  "activity-entered": "activity.entered",
  "activity-completed": "activity.completed",
  "artifact-accepted": "artifact.accepted",
  "stage-blocked": "stage.blocked",
  "stage-unblocked": "stage.unblocked",
  "stage-completed": "stage.completed",
  "return-opened": "return.opened",
  "return-rerouted": "return.rerouted",
  "return-owner-ready": "return.owner-ready",
  "return-resumed": "return.resumed",
  "return-closed": "return.closed",
  "verification-completed": "verification.completed",
  "workstream-closed": "workstream.closed",
  "feedback-requested": "feedback.requested",
  "feedback-recorded": "feedback.recorded",
  "action-observed": "action.observed",
  "action-resolved": "action.resolved",
  "revision-opened": "revision.opened",
  "attempt-suspended": "attempt.suspended",
  "attempt-assessed": "attempt.assessed",
  "attempt-resumed": "attempt.resumed",
  "attempt-superseded": "attempt.superseded",
  "correction-opened": "correction.opened",
  "correction-validated": "correction.validated",
  "slice-started": "slice.started",
});

const OPTION_NAMES = new Map([
  ["--repository-root", "repositoryRoot"],
  ["--workstream-id", "workstreamId"],
  ["--journal", "journalPath"],
  ["--stage", "canonicalStage"],
  ["--activity", "owningActivity"],
  ["--source", "source"],
  ["--idempotency-key", "idempotencyKey"],
  ["--occurred-at", "occurredAt"],
  ["--artifact", "artifactPath"],
  ["--terminal-reason", "terminalReason"],
  ["--block-id", "blockId"],
  ["--reason", "reason"],
  ["--episode-id", "episodeId"],
  ["--parent-episode-id", "parentEpisodeId"],
  ["--slice", "sliceName"],
  ["--preceding-verify-attempt", "precedingVerifyAttemptId"],
  ["--planning-basis", "planningBasisEventId"],
  ["--scope-basis", "scopeArtifactEventId"],
  ["--design-basis", "designArtifactEventId"],
  ["--detecting-stage", "detectingStage"],
  ["--detecting-activity", "detectingActivity"],
  ["--owning-stage", "initialOwningStage"],
  ["--owning-activity", "initialOwningActivity"],
  ["--route-stage", "owningStage"],
  ["--route-activity", "routeActivity"],
  ["--origin-attempt-id", "originAttemptId"],
  ["--trigger-source", "triggerSource"],
  ["--change-kind", "changeKind"],
  ["--verification-status", "verificationStatus"],
  ["--feedback-status", "feedbackStatus"],
  ["--private-ref", "privateRef"],
  ["--attempt-id", "targetAttemptId"],
  ["--source-attempt-id", "sourceAttemptId"],
  ["--actual-finding", "actualFinding"],
  ["--intended-action", "intendedAction"],
  ["--intended-stage", "intendedStage"],
  ["--intended-activity", "intendedActivity"],
  ["--intended-owner", "intendedOwner"],
  ["--unresolved-reason", "unresolvedReason"],
  ["--observation-id", "resolutionObservationId"],
  ["--revision-source-attempt-id", "revisionSourceAttemptId"],
  ["--disposition", "disposition"],
  ["--execution-host", "executionHost"],
  ["--emitting-session", "emittingSessionId"],
  ["--grouping-session", "groupingSessionId"],
  ["--trace", "traceId"],
  ["--observation", "observationId"],
  ["--turn", "turnId"],
  ["--capability", "capability"],
]);

const usage = `usage: lifecycle-journal.mjs <validate|mutation> --workstream-id <id> [options]

Run it; do not read it. Every mutation needs --workstream-id, --repository-root <git-root>,
--stage <Scope|Plan|Implement|Verify|Close>, --activity <owning activity>, --source <recorder>,
and --idempotency-key <stable key>. Rerunning with the same key returns the original receipt.
Optional on any mutation: --artifact <workstream-relative evidence path>, --occurred-at <ISO>.

common mutations:
  stage-blocked           --block-id <id> --reason <text>
  stage-unblocked         --block-id <id>
  verification-completed  --verification-status passed|failed|blocked   (stage must be Verify)
  validate                reports journal validity and reduced state; writes nothing

example:
  node lifecycle-journal.mjs verification-completed --workstream-id <id> --repository-root <git-root> \\
    --stage Verify --activity verification --source verify --idempotency-key verify-attempt-1 \\
    --verification-status passed --artifact verify/validation.md

Stage entry, accepted artifacts, stage exit, and findings belong to stage-boundary.mjs.
all mutations: ${Object.keys(COMMANDS).join(", ")}`;

function parseArguments(arguments_) {
  const [command, ...rest] = arguments_;
  if (command === "--help" || command === "-h") return { command: "help" };
  if (command !== "validate" && !COMMANDS[command]) throw new Error(usage);
  const options = { command, evidenceRefs: [], linkedEventIds: [], linkedAttemptIds: [],
    linkedArtifactEventIds: [], reusableEvidence: [], invalidatedEvidence: [], rerunChecks: [] };
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    const value = rest[index + 1];
    if (!value) throw new Error(usage);
    const repeatable = { "--linked-event": "linkedEventIds", "--linked-attempt": "linkedAttemptIds",
      "--linked-artifact-event": "linkedArtifactEventIds", "--reusable-evidence": "reusableEvidence",
      "--invalidated-evidence": "invalidatedEvidence", "--rerun-check": "rerunChecks" }[flag];
    if (repeatable) { options[repeatable].push(value); continue; }
    if (flag === "--evidence-ref") {
      options.evidenceRefs.push(value);
      continue;
    }
    const name = OPTION_NAMES.get(flag);
    if (!name) throw new Error(`unknown option: ${flag}`);
    options[name] = value;
  }
  if (!options.workstreamId && !options.journalPath) throw new Error(usage);
  return options;
}

function executionReference(options) {
  const fields = {
    host: options.executionHost,
    emittingSessionId: options.emittingSessionId,
    groupingSessionId: options.groupingSessionId,
    traceId: options.traceId,
    observationId: options.observationId,
    turnId: options.turnId,
    capability: options.capability,
  };
  const present = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
  return Object.keys(present).length > 0 ? present : undefined;
}

/**
 * Runs one command and returns its exit code. `invokedPath` is the path the
 * process was started from; it selects the store mode.
 */
export async function main(arguments_ = process.argv.slice(2), { invokedPath = process.argv[1] } = {}) {
  let options;
  try {
    options = parseArguments(arguments_);
    if (options.command === "help") {
      process.stdout.write(`${usage}\n`);
      return 0;
    }
    const repositoryRoot = resolve(options.repositoryRoot ?? process.cwd());
    const workstreamDirectory = options.journalPath
      ? undefined
      : join(
        resolveWorkstreamRoot(repositoryRoot, { invokedPath }).workstreamRoot,
        options.workstreamId,
      );
    const journalPath = resolve(options.journalPath ?? join(workstreamDirectory, "lifecycle", "events.jsonl"));

    if (options.command === "validate") {
      const result = await validateLifecycleJournal(journalPath);
      process.stdout.write(`${JSON.stringify(result)}\n`);
      return result.valid ? 0 : 1;
    }

    const repositoryContext = resolveRepositoryContext(repositoryRoot);
    const {
      command,
      executionHost,
      emittingSessionId,
      groupingSessionId,
      traceId,
      observationId,
      turnId,
      capability,
      ...eventOptions
    } = options;
    delete eventOptions.journalPath;
    delete eventOptions.resolutionObservationId;
    for (const name of ["evidenceRefs", "linkedEventIds", "linkedAttemptIds", "linkedArtifactEventIds",
      "reusableEvidence", "invalidatedEvidence", "rerunChecks"]) {
      if (eventOptions[name].length === 0 &&
          !(command === "attempt-assessed" && ["reusableEvidence", "invalidatedEvidence", "rerunChecks"].includes(name))) {
        delete eventOptions[name];
      }
    }
    const executionRef = executionReference(options);
    const result = await appendLifecycleEvent({
      ...eventOptions,
      ...(command === "correction-opened" && eventOptions.parentEpisodeId === undefined ? { parentEpisodeId: null } : {}),
      ...(options.resolutionObservationId ? { observationId: options.resolutionObservationId } : {}),
      journalPath,
      repositoryRoot: repositoryContext.root,
      ...(workstreamDirectory ? { artifactRoots: [workstreamDirectory] } : {}),
      repository: repositoryContext.identity,
      kind: COMMANDS[command],
      ...(executionRef ? { executionRef } : {}),
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return error.message === usage ? 2 : 1;
  }
}

// Agents start scripts through linked skill folders, so compare real paths.
// `cli.mjs` imports this module and calls `main` itself.
function invokedDirectly() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
}

if (invokedDirectly()) process.exitCode = await main();
