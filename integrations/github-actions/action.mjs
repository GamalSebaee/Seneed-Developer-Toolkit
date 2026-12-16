// Entry point of the reusable GitHub Action (action.yml at the repository root).
// Runs the deterministic branch review, then writes annotations, the job summary, SARIF and outputs.
// Inputs arrive as environment variables, never as shell text, so branch names cannot inject commands.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exitAfterOutput } from '../../plugins/seneed/core/utilities/exit.mjs';
import { findReview, reportPaths } from '../../plugins/seneed/modules/review/report-store.mjs';

const CLI = fileURLToPath(new URL('../../plugins/seneed/scripts/seneed.mjs', import.meta.url));
const SUMMARY_LIMIT = 900 * 1024; // GitHub rejects step summaries over 1 MiB.
const input = (name, fallback = '') => (process.env[`SENEED_${name}`] ?? '').trim() || fallback;
const workspace = process.env.GITHUB_WORKSPACE || process.cwd();
const project = path.resolve(workspace, input('WORKING_DIRECTORY', '.'));

const seneed = (args) => spawnSync(process.execPath, [CLI, ...args, '--project', project], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const append = (file, text) => file && fs.appendFileSync(file, text);
const escape = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
async function stop(message) {
  console.log(`::error title=Seneed::${escape(message)}`);
  await exitAfterOutput(1);
}

const base = input('BASE');
if (!base) await stop('No base branch: set the "base" input.');
const failOn = input('FAIL_ON', 'high');
const args = ['review', 'branch', base, ...input('FILTERS').split(/[\s,]+/).filter(Boolean), '--deterministic-only', '--new-version'];
if (failOn !== 'none') args.push(`--fail-on=${failOn}`);
if (input('MIN_SEVERITY')) args.push(`--min-severity=${input('MIN_SEVERITY')}`);

const review = seneed(args);
// The output quotes file names from the pull request: do not let the runner read commands in it.
const token = randomUUID();
console.log(`::stop-commands::${token}\n${review.stdout}${review.stderr}\n::${token}::`);
if (review.status !== 0 && review.status !== 3) {
  await stop(`The review did not run (exit code ${review.status}). If the base branch was not found, use actions/checkout with fetch-depth: 0.\n${review.stdout}`);
}

const saved = reportPaths(findReview(project, 'latest'));
const report = JSON.parse(fs.readFileSync(path.join(project, saved.json), 'utf8'));
if (input('ANNOTATIONS', 'true') !== 'false') process.stdout.write(seneed(['report', 'latest', '--format', 'annotations']).stdout);

const markdown = fs.readFileSync(path.join(project, saved.markdown));
append(process.env.GITHUB_STEP_SUMMARY, markdown.length > SUMMARY_LIMIT ? `${markdown.subarray(0, SUMMARY_LIMIT).toString('utf8')}\n\n_Report truncated._\n` : markdown);

const sarif = input('SARIF_FILE');
if (sarif) {
  const r = seneed(['report', 'latest', '--format', 'sarif', '--output', path.resolve(workspace, sarif)]);
  if (r.status !== 0) await stop(`Could not write ${sarif}: ${r.stdout}${r.stderr}`);
}

append(process.env.GITHUB_OUTPUT, `recommendation=${report.recommendation}\nintroduced=${report.summary.introduced}\nreport=${path.join(project, saved.markdown)}\n`);
await exitAfterOutput(review.status === 3 ? 1 : 0);
