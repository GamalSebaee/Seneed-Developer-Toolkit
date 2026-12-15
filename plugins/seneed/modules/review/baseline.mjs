// Review baseline: the known issues a team accepted when it adopted Seneed
// (.seneed/review-baseline.json, committed). Reviews leave them out and count them.
//
// - Matching ignores line numbers: rule, file, title and quoted code must be the same, and each
//   entry hides only as many findings as were recorded.
// - Security findings and mandatory rules are never baselined.
// - PR and branch reviews read the baseline from the base revision (see engine.mjs), so a change
//   cannot hide its own findings.
import { sha256 } from '../../core/utilities/fs.mjs';
import { KNOWLEDGE_DIR, nowIso, toolkitVersion } from '../../core/utilities/toolkit.mjs';
import { validate } from '../../core/validation/schemas.mjs';

export const BASELINE_PATH = `${KNOWLEDGE_DIR}/review-baseline.json`;

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export function findingFingerprint(f) {
  return sha256(JSON.stringify([f.rule_id ?? null, f.category, f.file ?? null, norm(f.title), norm(f.evidence)]));
}

/** isMandatory(rule_id): whether the rule is mandatory under the effective standards. */
export function canBaseline(f, isMandatory) {
  return f.source !== 'ai' && f.category !== 'security' && !(f.rule_id && isMandatory(f.rule_id));
}

/** read(path) -> text | null. Returns { found, entries, error }. */
export function loadBaseline(read) {
  const text = read(BASELINE_PATH);
  if (text == null) return { found: false, entries: [], error: null };
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    return { found: true, entries: [], error: `${BASELINE_PATH} is not valid JSON (${e.message}); it was ignored.` };
  }
  const { valid, errors } = validate('reviewBaseline', doc);
  if (!valid) return { found: true, entries: [], error: `${BASELINE_PATH} is invalid (${errors.join('; ')}); it was ignored.` };
  return { found: true, entries: doc.findings, error: null };
}

/** Splits findings into { kept, baselined }. Findings introduced by the reviewed change are always kept. */
export function applyBaseline(findings, entries, isMandatory) {
  const left = new Map();
  for (const e of entries) left.set(e.fingerprint, (left.get(e.fingerprint) ?? 0) + e.count);
  const kept = [];
  const baselined = [];
  for (const f of findings) {
    const fp = findingFingerprint(f);
    const n = left.get(fp) ?? 0;
    if (n > 0 && f.introduced_by_change !== true && canBaseline(f, isMandatory)) {
      left.set(fp, n - 1);
      baselined.push(f);
    } else kept.push(f);
  }
  return { kept, baselined };
}

/** Builds the baseline document. Sorted, so that updating it produces small diffs. */
export function buildBaseline(findings, isMandatory) {
  const byPrint = new Map();
  const excluded = [];
  for (const f of findings) {
    if (!canBaseline(f, isMandatory)) {
      excluded.push(f);
      continue;
    }
    const fingerprint = findingFingerprint(f);
    const e = byPrint.get(fingerprint);
    if (e) e.count++;
    else byPrint.set(fingerprint, { fingerprint, rule_id: f.rule_id ?? null, category: f.category, file: f.file ?? null, title: f.title, count: 1 });
  }
  const key = (e) => `${e.file ?? ''}\0${e.rule_id ?? ''}\0${e.title}\0${e.fingerprint}`;
  const entries = [...byPrint.values()].sort((a, b) => (key(a) < key(b) ? -1 : 1));
  return { doc: { schema_version: 1, created_at: nowIso(), toolkit_version: toolkitVersion(), findings: entries }, excluded };
}
