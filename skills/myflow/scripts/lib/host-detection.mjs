/**
 * Host and session detection for stage-boundary events.
 *
 * MyFlow runs under several agents and none of them publish a shared way to name
 * themselves. Each agent that is known to export a session identifier gets one row
 * here; an agent that is not listed, or that is listed but exports nothing, simply
 * contributes no `executionRef`. A guess is worse than an omission, because the
 * lifecycle journal keeps whatever it is given forever.
 *
 * The variable names live in this module and nowhere else. Skill documentation
 * describes the behaviour ("the command records the host and session when the
 * environment names them") without naming a variable, so skill text stays
 * agent-neutral.
 */

/**
 * Known agents, in the order they are probed. `sessionVariable` must hold the
 * identifier of the session that emitted the event.
 *
 * - `pi`: from the stage-boundary design.
 * - `claude-code`: observed directly on 2026-09-18; the value matched the session
 *   identifier this repository's journal had been recording by hand.
 *
 * Codex, Cursor, Kilo Code, and OpenCode are deliberately absent. A documentation
 * sweep of all four on 2026-09-18 found no published session variable, so none was
 * added. The check is one line per agent and belongs to the install smoke tests: run
 * the boundary command's `enter` in a scratch workstream and see whether the receipt
 * carries an `executionRef`. An agent that exports nothing stays absent, which is the
 * documented behaviour rather than a gap.
 */
export const KNOWN_HOSTS = Object.freeze([
  Object.freeze({ host: "pi", sessionVariable: "PI_SESSION_ID" }),
  Object.freeze({ host: "claude-code", sessionVariable: "CLAUDE_CODE_SESSION_ID" }),
]);

/**
 * Variables that move an agent's own home folder. `lib/agent-folders.mjs`
 * reads them through this table, so the variable names stay in this module.
 *
 * - `codex`: Codex reads its configuration and plugins from this folder,
 *   which `agent-folders.mjs` defaults when it is unset.
 */
export const AGENT_HOME_VARIABLES = Object.freeze({ codex: "CODEX_HOME" });

function value(environment, name) {
  const found = environment?.[name];
  return typeof found === "string" && found.trim().length > 0 ? found.trim() : undefined;
}

/**
 * Build the `executionRef` for a lifecycle event from the environment.
 *
 * @param {Record<string, string | undefined>} [environment] process environment to read
 * @returns {{host: string, emittingSessionId: string} | undefined} `undefined` when no known
 *   variable is set, so the event carries no execution reference at all
 */
export function detectExecutionRef(environment = process.env) {
  for (const { host, sessionVariable } of KNOWN_HOSTS) {
    const emittingSessionId = value(environment, sessionVariable);
    if (emittingSessionId) return { host, emittingSessionId };
  }
  return undefined;
}
