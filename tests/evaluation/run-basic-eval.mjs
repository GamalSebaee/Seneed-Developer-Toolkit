#!/usr/bin/env node
// Live evaluation of basic mode: runs the seeded issues of cases.json through Claude Code with Node.js
// hidden from it, and compares the report with the issues full mode finds (see run-eval.mjs).
// Not run in CI: it needs a signed-in `claude`, uses AI tokens, and results vary between runs.
// Usage: node tests/evaluation/run-basic-eval.mjs [--case <id>]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempProject, initApproved, read, write, git, cleanup, FLUTTER_EXAMPLE, PLUGIN_ROOT, REPO_ROOT } from '../helpers.mjs';

const only = process.argv.includes('--case') ? process.argv[process.argv.indexOf('--case') + 1] : null;
const { cases } = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'tests/evaluation/cases.json'), 'utf8'));
const hasNode = (d) => ['node', 'node.exe'].some((f) => fs.existsSync(path.join(d, f)));
const env = { ...process.env };
for (const k of Object.keys(env)) if (k.toLowerCase() === 'path') env[k] = env[k].split(path.delimiter).filter((d) => d && !hasNode(d)).join(path.delimiter);

const claude = (cwd, prompt) => spawnSync('claude', ['-p', prompt, '--plugin-dir', PLUGIN_ROOT, '--permission-mode', 'acceptEdits', '--allowedTools', 'Read,Grep,Glob,Write,Bash(node:*),Bash(git status:*),Bash(git diff:*),Bash(git show:*),Bash(git log:*),Bash(git merge-base:*),Bash(git rev-parse:*)'], { cwd, env, encoding: 'utf8', timeout: 15 * 60 * 1000 });

const total = { expected: 0, detected: 0, extra: 0 };
for (const c of cases.filter((x) => !only || x.id === only)) {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    initApproved(dir);
    for (const o of c.operations) {
      if (o.op === 'write') write(dir, o.file, o.content);
      else if (o.op === 'replace') write(dir, o.file, read(dir, o.file).split(o.find).join(o.with));
      else if (o.op === 'git-mv') git(dir, 'mv', o.from, o.to);
      else if (o.op === 'move') fs.renameSync(path.join(dir, o.from), path.join(dir, o.to));
    }
    write(dir, '.seneed/cache/basic-mode', 'evaluation\n');
    const before = git(dir, 'status', '--porcelain', '--', 'lib', 'android', 'ios');
    const t0 = Date.now();
    const r = claude(dir, `/seneed:review ${c.review.join(' ')}`.trim());
    const reports = path.join(dir, '.seneed/reports/reviews');
    const file = fs.existsSync(reports) ? fs.readdirSync(reports, { recursive: true }).map(String).find((f) => /(^|[\\/])BASIC-/.test(f) && !f.endsWith('-report.md')) : null;
    if (!file) {
      console.error(`${c.id}: no basic-mode report (exit ${r.status}).\n${(r.stdout + r.stderr).slice(-800)}`);
      process.exitCode = 2;
      if (/authenticate|log ?in/i.test(r.stdout + r.stderr)) break;
      continue;
    }
    const text = fs.readFileSync(path.join(reports, file), 'utf8');
    const found = new Set(text.split(/^### /m).slice(1).map((s) => `${s.match(/\*\*Rule:\*\*\s*`?([A-Z]+-[A-Z]+-\d{3})/)?.[1]}|${s.match(/\*\*File:\*\*\s*`([^`:]+)/)?.[1]}`).filter((k) => !k.startsWith('undefined')));
    const expected = c.expected.map((e) => `${e.rule}|${e.file}`);
    const missed = expected.filter((k) => !found.has(k));
    const extra = [...found].filter((k) => !expected.includes(k));
    total.expected += expected.length;
    total.detected += expected.length - missed.length;
    total.extra += extra.length;
    const problems = [];
    if (!/Basic mode: AI only/.test(text)) problems.push('report is not labelled');
    if (!/Basic mode/i.test(r.stdout)) problems.push('answer is not labelled');
    if (git(dir, 'status', '--porcelain', '--', 'lib', 'android', 'ios') !== before) problems.push('SOURCE WAS CHANGED');
    console.log(`${c.id.padEnd(32)} detected ${expected.length - missed.length}/${expected.length}  extra ${extra.length}  ${Math.round((Date.now() - t0) / 1000)} s${missed.length ? `\n    missed: ${missed.join(', ')}` : ''}${extra.length ? `\n    extra: ${extra.join(', ')}` : ''}${problems.length ? `\n    PROBLEM: ${problems.join('; ')}` : ''}`);
  } finally {
    cleanup(dir);
  }
}
if (total.expected) console.log(`\nbasic mode found ${total.detected} of ${total.expected} seeded issues, ${total.extra} extra finding(s) with a rule id`);
