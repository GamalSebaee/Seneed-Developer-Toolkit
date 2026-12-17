// Findings carried across stacked changes. When a branch starts from another branch that was reviewed here, the open findings
// of that review are not reported again: this review says which are fixed and which are still there.
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot, runGit } from '../../core/git/git.mjs';
import { redact } from '../../core/utilities/redact.mjs';
import { allReviews, reportPaths } from './report-store.mjs';
import { locate, norm, overlaps, similarTitle } from './places.mjs';

const SCOPES = new Set(['branch', 'pull_request', 'compare']);
/** How many branches below this one are followed, and how many commits can be between a review and the branch on top of it. */
const MAX_LEVELS = 5;
const MAX_COMMITS = 50;
const MAX_REPORTS = 200;
const SHA = /^[0-9a-f]{40,64}$/;

/** A finished review says more than one without AI. Of two equal ones the newer counts. */
const weight = (r) => ({ completed: 2, partially_completed: 1 })[r.ai_review?.status] ?? 0;

/** The best saved review of each commit. */
function reviewsByHead(projectRoot) {
  const out = new Map();
  for (const { id } of allReviews(projectRoot).slice(-MAX_REPORTS)) {
    let r;
    try {
      r = JSON.parse(fs.readFileSync(path.join(projectRoot, reportPaths(id).json), 'utf8'));
    } catch {
      continue;
    }
    const head = r?.revisions?.head;
    if (!SHA.test(head ?? '') || !Array.isArray(r.findings)) continue;
    if (!out.has(head) || weight(r) >= weight(out.get(head))) out.set(head, r);
  }
  return out;
}

/** The reviews below this change, the nearest first. */
function stack(projectRoot, base) {
  const root = repoRoot(projectRoot);
  const reviews = root && SHA.test(base ?? '') ? reviewsByHead(projectRoot) : new Map();
  const out = [];
  for (let at = base; reviews.size && out.length < MAX_LEVELS && SHA.test(at ?? ''); ) {
    const commits = (runGit(root, ['rev-list', '--topo-order', `--max-count=${MAX_COMMITS}`, at], { allowFail: true }) ?? '').split('\n');
    const head = commits.find((c) => reviews.has(c));
    if (!head) break;
    const r = reviews.get(head);
    reviews.delete(head);
    out.push(r);
    at = r.revisions.merge_base ?? r.revisions.base;
  }
  return out;
}

/** What the program can see by itself. A fix can also be somewhere else, so a reviewer of the file can correct it. */
function stateOf(f, file, deleted, read) {
  if (!f.file) return { state: 'unclear', note: 'It is about the whole project.' };
  if (deleted) return { state: 'fixed', note: 'The file was deleted.' };
  const source = read(file);
  if (source == null) return { state: 'unclear', note: 'The file is not there any more.' };
  if (!norm(f.evidence)) return { state: 'unclear', note: 'The earlier review quoted no code.' };
  const lines = (f.evidence.includes('[REDACTED]') ? redact(source) : source).split(/\r?\n/);
  const at = locate(lines, f.evidence, f.line ?? 1);
  return at ? { state: 'open', note: null, ...at } : { state: 'unclear', note: 'The code changed.' };
}

/** [{ id, from, finding, title, kind, category, severity, file, line, end_line, touched, state, note }], or [] without a stack. */
export function earlierFindings({ projectRoot, changeSet, changes }) {
  if (!SCOPES.has(changeSet.scope)) return [];
  const moved = new Map(changes.filter((c) => c.old_path).map((c) => [c.old_path, c.path]));
  const byPath = new Map(changes.map((c) => [c.path, c]));
  const settled = new Set();
  const key = (from, finding, title) => JSON.stringify([from, finding, title]);
  const out = [];
  for (const r of stack(projectRoot, changeSet.revisions.merge_base ?? changeSet.revisions.base)) {
    // A review in the middle of the stack can have found that something below it is fixed.
    for (const e of r.earlier_findings ?? []) if (e.state === 'fixed') settled.add(key(e.from, e.finding, e.title));
    for (const f of r.findings) {
      if (settled.has(key(r.review_id, f.id, f.title))) continue;
      const file = f.file ? moved.get(f.file) ?? f.file : null;
      const change = byPath.get(file);
      const s = stateOf(f, file, change?.status === 'deleted', (p) => changeSet.read(p));
      const item = { from: r.review_id, finding: f.id, title: f.title, kind: f.kind, category: f.category, severity: f.severity, file, line: null, end_line: null, touched: Boolean(change), ...s };
      if (!out.some((o) => o.file === item.file && similarTitle(o.title, item.title) && (o.line == null || item.line == null || overlaps(o, item)))) out.push(item);
    }
  }
  return out.map((x, i) => ({ id: `E${i + 1}`, ...x }));
}

/** The reviewer who has the file says if the problem is still there. Fixed needs a reason. The first answer counts. */
export function recordEarlier(report, answers, asked) {
  for (const a of answers ?? []) {
    const e = (report.earlier_findings ?? []).find((x) => x.id === a.id);
    const note = redact(String(a.note ?? '').trim()).slice(0, 500);
    if (!e || e.answered || !asked?.includes(e.id) || (a.result === 'fixed' && !note)) continue;
    Object.assign(e, { state: a.result, note: note || null, answered: true });
  }
}

/** Is this AI finding one that an earlier review already reported, and that is still there? */
export const knownEarlier = (report, f) => (report.earlier_findings ?? []).some((e) => e.state !== 'fixed' && e.line != null && overlaps(e, f) && similarTitle(e.title, f.title));
