/**
 * The Node.js runtime MyFlow needs.
 *
 * `cli.mjs` loads this module before anything else, so it must import nothing
 * and use only syntax that old Node.js versions parse.
 */

export const MINIMUM_NODE_MAJOR = 24;

/**
 * Returns null when `version` (such as `process.versions.node` or `v24.1.0`)
 * is supported, otherwise a message that says what to do.
 */
export function nodeVersionProblem(version) {
  const text = String(version).replace(/^v/, "");
  const major = Number(text.split(".")[0]);
  if (Number.isInteger(major) && major >= MINIMUM_NODE_MAJOR) return null;
  return "MyFlow needs Node.js " + MINIMUM_NODE_MAJOR + " or later, and this is Node.js " + text + ". " +
    "Install Node.js " + MINIMUM_NODE_MAJOR + " or later, then run the command again.";
}
