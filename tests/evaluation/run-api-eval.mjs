#!/usr/bin/env node
// Deterministic API change evaluation: applies seeded contract changes
// (api-cases.json) to a v1 contract and checks that `diff` reports each one
// with the right classification, given the fields the sample app reads.
// Usage: node tests/evaluation/run-api-eval.mjs [--out tests/evaluation/results/api-latest.json]
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, FLUTTER_EXAMPLE } from '../helpers.mjs';
import { extractDartApi } from '../../plugins/seneed/packs/mobile/flutter/extractors/dart-api.mjs';
import { fromOpenApi } from '../../plugins/seneed/modules/api/importers.mjs';
import { diffIndexes } from '../../plugins/seneed/modules/api/diff.mjs';

const { base, cases } = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'tests/evaluation/api-cases.json'), 'utf8'));
const outArg = process.argv.indexOf('--out');
const out = outArg > 0 ? process.argv[outArg + 1] : path.join(REPO_ROOT, 'tests/evaluation/results/api-latest.json');

const files = [];
const walk = (d) => {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.dart')) files.push({ path: path.relative(FLUTTER_EXAMPLE, p).split(path.sep).join('/'), text: fs.readFileSync(p, 'utf8'), feature: null });
  }
};
walk(path.join(FLUTTER_EXAMPLE, 'lib'));
const client = { schema_version: 1, source: 'source_code', ...extractDartApi(files) };

/** Mutations name their target as a key array, e.g. ["paths", "/api/v1/orders/{orderId}/cancel"]. */
function locate(obj, keys) {
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  return { parent: o, key: keys.at(-1) };
}

const t0All = Date.now();
const results = [];
const before = { ...fromOpenApi(base), schema_version: 1 };
for (const c of cases) {
  const doc = structuredClone(base);
  for (const m of c.mutations) {
    const { parent, key } = locate(doc, m.set ?? m.delete);
    if (m.delete) delete parent[key];
    else parent[key] = m.value;
  }
  const t0 = Date.now();
  const d = diffIndexes(before, { ...fromOpenApi(doc), schema_version: 1 }, { client });
  const duration = Date.now() - t0;
  const reported = d.changes.filter((x) => x.kind !== 'possible_rename_hint');
  const same = (e, r) => e.endpoint === r.endpoint && e.kind === r.kind && (e.field ?? null) === (r.field ?? null);
  const detected = [];
  const misclassified = [];
  const missed = [];
  for (const e of c.expected) {
    const r = reported.find((x) => same(e, x));
    if (!r) missed.push(e);
    else if (r.classification !== e.classification) misclassified.push({ ...e, reported: r.classification });
    else detected.push(e);
  }
  const unexpected = reported.filter((r) => !c.expected.some((e) => same(e, r))).map((r) => ({ endpoint: r.endpoint, kind: r.kind, field: r.field ?? null, classification: r.classification }));
  results.push({ id: c.id, expected: c.expected.length, detected: detected.length, misclassified, missed, unexpected, duration_ms: duration });
}

const total = (k) => results.reduce((n, r) => n + (Array.isArray(r[k]) ? r[k].length : r[k]), 0);
const summary = { cases: results.length, expected: total('expected'), correctly_classified: total('detected'), misclassified: total('misclassified'), missed: total('missed'), unexpected: total('unexpected'), duration_ms: Date.now() - t0All };
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ generated_at: new Date().toISOString(), summary, results }, null, 2) + '\n');
for (const r of results) {
  const ok = !r.missed.length && !r.misclassified.length && !r.unexpected.length;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${r.id}: ${r.detected}/${r.expected}${r.misclassified.length ? ` misclassified ${JSON.stringify(r.misclassified)}` : ''}${r.missed.length ? ` missed ${JSON.stringify(r.missed)}` : ''}${r.unexpected.length ? ` unexpected ${JSON.stringify(r.unexpected)}` : ''}`);
}
console.log(`\n${summary.correctly_classified}/${summary.expected} correctly classified, ${summary.misclassified} misclassified, ${summary.missed} missed, ${summary.unexpected} unexpected (${summary.cases} cases, ${summary.duration_ms} ms). Results: ${path.relative(REPO_ROOT, out)}`);
process.exitCode = summary.misclassified || summary.missed || summary.unexpected ? 1 : 0;
