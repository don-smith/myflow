#!/usr/bin/env node
import { resolve } from 'node:path';
import { extractFacts } from './lib/facts.mjs';
import { stable } from './lib/digest.mjs';

const usage = 'usage: story facts --repository-dir <directory>';
async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 3 || args[0] !== 'facts' || args[1] !== '--repository-dir' || !args[2] || args[2].startsWith('--')) {
    process.stderr.write(`${usage}\n`);
    process.exitCode = 2;
    return;
  }
  try {
    process.stdout.write(`${JSON.stringify(stable(await extractFacts(resolve(args[2]))))}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ ok: false, error: { code: error.code ?? 'ERROR', message: error.message } })}\n`);
    process.exitCode = 1;
  }
}
main();
