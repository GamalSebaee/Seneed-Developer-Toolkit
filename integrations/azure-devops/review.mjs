// The step of seneed-pr-review.yml: runs the fixed checks on a pull request in Azure Pipelines, shows the new problems in
// the run, adds the report to its summary, and fails when one is serious. No AI, no tokens, no project code.
// Settings arrive as environment variables, never as shell text, so branch names cannot run commands.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exitAfterOutput } from '../../plugins/seneed/core/utilities/exit.mjs';

const CLI = fileURLToPath(new URL('../../plugins/seneed/scripts/seneed.mjs', import.meta.url));
const MAX_ISSUES = 50;
// Azure leaves "$(name)" in place when a variable does not exist.
const input = (name, fallback = '') => {
  const v = (process.env[name] ?? '').trim();
  return !v || /^\$\(.*\)$/.test(v) ? fallback : v;
};

/** Names and texts of the pull request must not be read as commands by the pipeline. */
const plain = (s) => String(s ?? '').replace(/##(vso)?\[/gi, '## $1[');
/** Text of a logging command. */
const escape = (s) => plain(s).replace(/%/g, '%AZP25').replace(/\r/g, '%0D').replace(/\n/g, '%0A').replace(/;/g, '%3B').replace(/\]/g, '%5D');
const issue = (type, message, place = '') => console.log(`##vso[task.logissue type=${type};${place}]${escape(message)}`);
async function stop(message) {
  issue('error', message);
  await exitAfterOutput(1);
}

const root = input('BUILD_SOURCESDIRECTORY', process.cwd());
const folder = input('SENEED_WORKING_DIRECTORY', '.');
const project = path.resolve(root, folder);
const base = (input('SENEED_BASE') || input('SYSTEM_PULLREQUEST_TARGETBRANCH')).replace(/^refs\/heads\//, '');
if (!base) await stop('This run is not for a pull request, so there is no target branch. Add the pipeline as a build validation policy, or set SENEED_BASE.');

const failOn = input('SENEED_FAIL_ON', 'high');
const args = ['review', 'branch', base, ...input('SENEED_FILTERS').split(/[\s,]+/).filter(Boolean), '--deterministic-only', '--new-version', '--json', '--project', project];
if (failOn !== 'none') args.push(`--fail-on=${failOn}`);

const run = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
let answer = null;
try {
  answer = JSON.parse(run.stdout);
} catch {
  /* explained below */
}
if (![0, 3].includes(run.status) || !answer?.reports) {
  await stop(`The review did not run (exit code ${run.status}): ${answer?.message ?? (run.stderr || run.stdout).slice(0, 2000)} If the target branch was not found, the checkout step needs fetchDepth: 0.`);
}

const report = JSON.parse(fs.readFileSync(path.join(project, answer.reports.json), 'utf8'));
const found = report.findings.filter((f) => f.introduced_by_change !== false);
for (const f of found.slice(0, MAX_ISSUES)) {
  const file = f.file ? path.posix.join(folder.replace(/\\/g, '/'), f.file) : null;
  const place = file ? `sourcepath=${escape(file)};${f.line ? `linenumber=${f.line};` : ''}` : '';
  issue(['critical', 'high'].includes(f.severity) ? 'error' : 'warning', `${f.severity}: ${f.title}. ${f.suggested_fix ?? ''}${f.rule_id ? ` (${f.rule_id})` : ''}`, place);
}
if (found.length > MAX_ISSUES) console.log(`${found.length - MAX_ISSUES} more are in the report.`);
for (const l of report.limitations) console.log(plain(`Note: ${l}`));
console.log(`${found.length} new problem(s) in ${report.summary.files_reviewed} file(s) against ${plain(base)}. Fails on: ${failOn}.`);
console.log(`##vso[task.uploadsummary]${path.join(project, answer.reports.human)}`);
await exitAfterOutput(run.status === 3 ? 1 : 0);
