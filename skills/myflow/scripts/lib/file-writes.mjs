/**
 * Small helpers that MyFlow's commands share when they replace a file.
 *
 * Each command writes to `temporaryName(path)` and renames it into place, so
 * a reader never sees half a file. A file kept as a link elsewhere, such as a
 * configuration in a dotfiles folder, is replaced at `writablePath(path)`, so
 * the link stays.
 */
import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";

/** The temporary name a write to `path` uses before it renames the file into place. */
export function temporaryName(path) {
  return `${path}.${process.pid}.tmp`;
}

/** The file a write to `path` should replace: the link's target when `path` is a link. */
export function writablePath(path) {
  try {
    if (!lstatSync(path).isSymbolicLink()) return path;
  } catch {
    return path;
  }
  try {
    return realpathSync(path);
  } catch {
    return resolve(dirname(path), readlinkSync(path));
  }
}
