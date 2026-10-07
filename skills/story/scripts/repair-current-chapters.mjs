#!/usr/bin/env node
import { resolve } from 'node:path';
import { repairCurrentChapter } from './lib/assemble.mjs';
const [source, repository, store] = process.argv.slice(2);
if (!source || !repository || !store || process.argv.length !== 5) {
  console.error('usage: repair-current-chapters <corrected-source.json> <repository-dir> <store-root>');
  process.exit(2);
}
try { console.log(JSON.stringify(await repairCurrentChapter(resolve(source), resolve(repository), resolve(store)))); }
catch (error) { console.error(error.message); process.exitCode = 1; }
