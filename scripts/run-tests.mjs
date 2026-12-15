#!/usr/bin/env node
/**
 * Run the test suites: `node scripts/run-tests.mjs [unit|integration|regression ...]` (default: all).
 * Lists the files itself because `node --test` accepts glob patterns only from Node 21,
 * and Seneed supports Node 18.17.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SUITES = ['unit', 'integration', 'regression'];
const root = fileURLToPath(new URL('..', import.meta.url));
const suites = process.argv.length > 2 ? process.argv.slice(2) : SUITES;

const unknown = suites.filter((suite) => !SUITES.includes(suite));
if (unknown.length) {
  console.error(`Unknown test suite: ${unknown.join(', ')}. Use: ${SUITES.join(', ')}.`);
  process.exit(1);
}

const files = suites.flatMap((suite) => {
  const found = readdirSync(join(root, 'tests', suite)).filter((name) => name.endsWith('.test.mjs')).sort();
  if (!found.length) {
    console.error(`No test files in tests/${suite}.`);
    process.exit(1);
  }
  return found.map((name) => join('tests', suite, name));
});

const result = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...files], { cwd: root, stdio: 'inherit' });
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
