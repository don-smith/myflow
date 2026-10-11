#!/usr/bin/env node
import { resolve } from 'node:path';
import { extractFacts } from './lib/facts.mjs';
import { stable } from './lib/digest.mjs';
import { assemble, storyStatus, index } from './lib/assemble.mjs';

const usage = 'usage: story facts --repository-dir <directory> | status --repository-dir <directory> --store-root <directory> | assemble --src <file> --repository-dir <directory> --store-root <directory> | index --store-root <directory>';
async function main() {
  const [command, ...args] = process.argv.slice(2);
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!args[i]?.startsWith('--') || !args[i + 1] || args[i + 1].startsWith('--') || Object.hasOwn(options, args[i])) return invalid();
    options[args[i]] = resolve(args[i + 1]);
  }
  const keys = Object.keys(options).sort().join(',');
  if (!({ facts: '--repository-dir', status: '--repository-dir,--store-root', assemble: '--repository-dir,--src,--store-root', index: '--store-root' })[command] || keys !== ({ facts: '--repository-dir', status: '--repository-dir,--store-root', assemble: '--repository-dir,--src,--store-root', index: '--store-root' })[command]) return invalid();
  try {
    const value = command === 'facts' ? await extractFacts(options['--repository-dir']) : command === 'assemble' ? await assemble(options['--src'], options['--repository-dir'], options['--store-root']) : command === 'status' ? await storyStatus(options['--repository-dir']) : await index(options['--store-root']);
    process.stdout.write(`${JSON.stringify(stable(value))}\n`);
  } catch (error) {
    process.stdout.write(`${JSON.stringify({ ok: false, error: { code: error.code ?? 'ERROR', message: error.message } })}\n`);
    process.exitCode = 1;
  }
}
function invalid() { process.stderr.write(`${usage}\n`); process.exitCode = 2; }
main();
