#!/usr/bin/env node
// Deterministic review evaluation: applies seeded issues (cases.json) to fresh
// copies of the sample Flutter app and measures detected, missed, false-positive
// and duplicate findings plus review duration. AI-assisted review is evaluated
// with the manual protocol in README.md; this script never claims AI results.
// Usage: node tests/evaluation/run-eval.mjs [--out tests/evaluation/results/latest.json]
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, initApproved, cli, read, write, git, cleanup, FLUTTER_EXAMPLE, REPO_ROOT } from '../helpers.mjs';

const { cases } = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'tests/evaluation/cases.json'), 'utf8'));
const outArg = process.argv.indexOf('--out');
const out = outArg > 0 ? process.argv[outArg + 1] : path.join(REPO_ROOT, 'tests/evaluation/results/latest.json');

const results = [];
for (const c of cases) {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    initApproved(dir);
    for (const o of c.operations) {
      if (o.op === 'write') write(dir, o.file, o.content);
      else if (o.op === 'replace') write(dir, o.file, read(dir, o.file).split(o.find).join(o.with));
      else if (o.op === 'git-mv') git(dir, 'mv', o.from, o.to);
      else if (o.op === 'move') fs.renameSync(path.join(dir, o.from), path.join(dir, o.to));
    }
    const t0 = Date.now();
    const r = cli(dir, ['review', ...c.review, '--deterministic-only']);
    const duration = Date.now() - t0;
    const report = JSON.parse(read(dir, '.seneed/reports/reviews/latest.json'));
    const found = report.findings.map((f) => ({ rule: f.rule_id, file: f.file }));
    const key = (x) => `${x.rule}|${x.file}`;
    const foundKeys = found.map(key);
    const expectedKeys = c.expected.map(key);
    const detected = expectedKeys.filter((k) => foundKeys.includes(k));
    const missed = expectedKeys.filter((k) => !foundKeys.includes(k));
    const falsePositives = [...new Set(foundKeys)].filter((k) => !expectedKeys.includes(k));
    const duplicates = foundKeys.length - new Set(foundKeys).size;
    results.push({ id: c.id, status: r.json?.status ?? 'error', expected: expectedKeys.length, detected: detected.length, missed, false_positives: falsePositives, duplicates, duration_ms: duration });
  } finally {
    cleanup(dir);
  }
}

const tot = results.reduce((a, r) => ({ expected: a.expected + r.expected, detected: a.detected + r.detected, missed: a.missed + r.missed.length, fp: a.fp + r.false_positives.length, dup: a.dup + r.duplicates, ms: a.ms + r.duration_ms }), { expected: 0, detected: 0, missed: 0, fp: 0, dup: 0, ms: 0 });
const summary = {
  generated_at: new Date().toISOString(),
  scope: 'deterministic review only',
  cases: results.length,
  expected_issues: tot.expected,
  detected: tot.detected,
  missed: tot.missed,
  false_positives: tot.fp,
  duplicates: tot.dup,
  recall: tot.expected ? +(tot.detected / tot.expected).toFixed(3) : null,
  precision: tot.detected + tot.fp ? +(tot.detected / (tot.detected + tot.fp)).toFixed(3) : null,
  mean_review_ms: Math.round(tot.ms / results.length),
  results,
};
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(summary, null, 2) + '\n');
for (const r of results) console.log(`${r.id.padEnd(32)} detected ${r.detected}/${r.expected}  missed ${r.missed.length}  false+ ${r.false_positives.length}  dup ${r.duplicates}  ${r.duration_ms} ms${r.missed.length ? `\n    missed: ${r.missed.join(', ')}` : ''}${r.false_positives.length ? `\n    false+: ${r.false_positives.join(', ')}` : ''}`);
console.log(`\nrecall ${summary.recall}  precision ${summary.precision}  mean ${summary.mean_review_ms} ms  -> ${path.relative(REPO_ROOT, out)}`);
process.exit(tot.missed || tot.fp ? 1 : 0);
