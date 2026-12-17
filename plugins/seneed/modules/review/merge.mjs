// Deterministic validation and merge of AI agent findings into a review report.
// Checks: schema, file in scope, line range, evidence present in the reviewed
// content, rule and document references, duplicates (against deterministic and
// other AI findings), severity justification, introduced-by-change.
// Validation improves quality; it does not guarantee correctness.
import fs from 'node:fs';
import path from 'node:path';
import { validate } from '../../core/validation/schemas.mjs';
import { showFile, repoRoot, repoPrefix } from '../../core/git/git.mjs';
import { redact } from '../../core/utilities/redact.mjs';
import { toPosix, normalizeRelative } from '../../core/utilities/paths.mjs';
import { SEVERITY_RANK, severityAtLeast } from '../../core/utilities/toolkit.mjs';
import { finalizeReport, writeReport } from './report.mjs';
import { sortFindings, numberFindings } from './engine.mjs';
import { missingReviewers, plannedReviewer } from './agents.mjs';
import { MAX_DOUBTS, limitDoubts, prepareSecondCheck } from './verify.mjs';
import { recordAnswers, teamRuleOf } from './team-rules.mjs';
import { locate, norm, overlaps, similarTitle } from './places.mjs';
import { recordCoverage } from './coverage.mjs';
import { knownEarlier, recordEarlier } from './earlier.mjs';
import { recordTokens } from './token-use.mjs';
import { loadConfig, fsReader } from '../../core/configuration/config.mjs';

export function readers(projectRoot, report) {
  const g = repoRoot(projectRoot);
  const prefix = g ? repoPrefix(projectRoot) ?? '' : '';
  const toRepo = (p) => (prefix ? `${prefix}/${p}` : p);
  const rev = report.revisions ?? {};
  const read = (p) => {
    if (rev.head && g) return showFile(g, rev.head, toRepo(p));
    try {
      return fs.readFileSync(path.join(projectRoot, p), 'utf8');
    } catch {
      return null;
    }
  };
  const baseRev = rev.merge_base ?? rev.base;
  const readBase = (p) => (baseRev && g ? showFile(g, baseRev, toRepo(p)) : null);
  return { read, readBase };
}

/**
 * Validates one agent payload against a report. Returns
 * { accepted: Finding[], rejected: [{ title, reasons }], duplicates: n }.
 */
export function validateAgentFindings({ projectRoot, report, payload, registry }) {
  const accepted = [];
  const rejected = [];
  let duplicates = 0;
  const { read, readBase } = readers(projectRoot, report);
  const inScope = new Map(report.changes.filter((c) => c.reviewed).map((c) => [c.path, c]));
  const planned = report.ai_review?.agents_planned ?? [];
  const nameOf = (name) => plannedReviewer(planned, name)?.agent ?? name;
  const reviewer = nameOf(payload.agent);
  const specialists = new Set(planned.filter((a) => a.specialist).map((a) => nameOf(a.result_name)));
  const diffScope = ['local', 'staged', 'branch', 'pull_request', 'compare', 'commit'].includes(report.scope);

  for (const raw of payload.findings) {
    const notes = [];
    const f = { ...raw };
    let status = 'validated';
    if (f.file) {
      try {
        f.file = normalizeRelative(f.file);
      } catch (e) {
        rejected.push({ title: raw.title, reasons: [e.message] });
        continue;
      }
      if (!inScope.has(f.file)) {
        const text = read(f.file);
        if (text == null) {
          rejected.push({ title: raw.title, reasons: [`File ${f.file} does not exist in the reviewed revision.`] });
          continue;
        }
        notes.push('File is outside the review scope (related code).');
      }
      const source = read(f.file) ?? '';
      // Agents see the code without its secrets, so that is also what they quote.
      const text = f.evidence?.includes('[REDACTED]') ? redact(source) : source;
      const lines = text.split(/\r?\n/);
      if (f.line != null && norm(f.evidence) && !norm(lines.slice(Math.max(0, f.line - 1), f.end_line ?? f.line).join('\n')).includes(norm(f.evidence))) {
        const found = locate(lines, f.evidence, f.line);
        if (found && found.line !== f.line) notes.push(`Line corrected from ${f.line} to ${found.line}: the quoted code is there.`);
        Object.assign(f, found);
      }
      if (f.line != null && (f.line < 1 || f.line > lines.length)) {
        notes.push(`Line ${f.line} is outside the file (${lines.length} lines); line removed.`);
        f.line = null;
        f.end_line = null;
        status = 'unverified';
      }
      if (f.end_line != null && f.line != null && f.end_line < f.line) f.end_line = f.line;
      if (f.evidence) {
        const ev = norm(f.evidence);
        const window = f.line != null ? lines.slice(Math.max(0, f.line - 6), (f.end_line ?? f.line) + 5).join('\n') : text;
        if (norm(window).includes(ev) || norm(text).includes(ev)) notes.push('Evidence found in the reviewed source.');
        else {
          const evLines = f.evidence.split(/\r?\n/).map(norm).filter((l) => l.length > 3);
          const hits = evLines.filter((l) => norm(text).includes(l)).length;
          if (evLines.length && hits / evLines.length >= 0.6) notes.push(`Evidence partially matched (${hits}/${evLines.length} lines).`);
          else {
            // Quoted code that does not exist in the reviewed file is treated as fabricated.
            rejected.push({ title: raw.title, reasons: ['The quoted evidence does not exist in the reviewed source.'] });
            continue;
          }
        }
      } else if (f.kind !== 'clarification') {
        notes.push('No code evidence provided.');
        status = 'unverified';
      }
      if (diffScope && f.introduced_by_change == null && f.evidence) {
        const base = readBase(inScope.get(f.file)?.old_path ?? f.file);
        f.introduced_by_change = base == null ? true : !norm(base).includes(norm(f.evidence));
      }
    } else if (f.kind !== 'clarification') {
      rejected.push({ title: raw.title, reasons: ['Findings other than clarification requests must reference a file.'] });
      continue;
    }

    const teamRule = teamRuleOf(report, f.rule_id);
    // The team decides how important its own rules are.
    if (teamRule && f.kind !== 'clarification') f.severity = teamRule.importance;
    if (f.rule_id && !teamRule && !registry.rules.has(f.rule_id)) {
      notes.push(`Unknown rule ${f.rule_id}; reference removed.`);
      f.rule_id = null;
    }
    for (const ref of f.references ?? []) {
      if (/^(rule:|https?:)/.test(ref)) continue;
      // Agents also write "docs/A.md:12" and "docs/A.md (section 5)".
      const p = ref.split('#')[0].replace(/\s+\(.*\)\s*$/, '').replace(/:\d+(-\d+)?$/, '').trim();
      try {
        const file = normalizeRelative(p);
        // The reviewed version can be on a branch that is not in the folder.
        if (!fs.existsSync(path.join(projectRoot, file)) && read(file) == null) {
          notes.push(`Referenced document ${p} does not exist.`);
          status = 'unverified';
        }
      } catch {
        notes.push(`Invalid reference ${ref}.`);
        status = 'unverified';
      }
    }
    if (f.category === 'business' && f.kind === 'defect' && !(f.references ?? []).some((r) => /\.seneed\/context\//.test(r))) {
      notes.push('Business defects must cite approved business documentation; reclassified as a clarification request.');
      f.kind = 'clarification';
    }
    if (status === 'unverified') {
      if (f.kind === 'defect') f.kind = 'risk';
      if (f.confidence === 'high') f.confidence = 'medium';
    }
    if (f.severity === 'critical' && (f.confidence !== 'high' || status !== 'validated')) {
      notes.push('Critical severity requires validated, high-confidence evidence; downgraded to high.');
      f.severity = 'high';
    }

    // A known issue hides an AI finding only when it is clearly the same one: the developer does not see it listed.
    if ((report.baselined_findings ?? []).some((o) => overlaps(o, f) && similarTitle(o.title, f.title)) || knownEarlier(report, f)) {
      duplicates++;
      continue;
    }
    const existing = [...report.findings, ...accepted];
    // Next to each other is not enough: two different problems of one category can be on neighbouring lines. One reviewer
    // reports one problem once, and a specialist looks for several in the same lines: there the title decides too.
    const ownPlace = (o) => accepted.includes(o) || (o.source === 'ai' && (specialists.has(o.agent) || specialists.has(reviewer)));
    const dup = existing.find((o) => (overlaps(o, f, 0) && o.category === f.category && !ownPlace(o)) || (overlaps(o, f) && similarTitle(o.title, f.title)));
    if (dup) {
      duplicates++;
      if (teamRule && dup.rule_id !== teamRule.id) dup.references = [...new Set([...(dup.references ?? []), `rule:${teamRule.id}`])];
      if (dup.source === 'ai' && SEVERITY_RANK[f.severity] > SEVERITY_RANK[dup.severity]) dup.severity = f.severity;
      continue;
    }

    accepted.push({
      id: 'FIND-000',
      kind: f.kind,
      category: f.category,
      severity: f.severity,
      confidence: f.confidence,
      title: f.title,
      description: f.description,
      file: f.file ?? null,
      line: f.line ?? null,
      end_line: f.end_line ?? null,
      evidence: f.evidence ? redact(f.evidence).slice(0, 2000) : null,
      expected: f.expected ?? null,
      actual: f.actual ?? null,
      impact: f.impact ?? null,
      rule_id: f.rule_id ?? null,
      references: f.references ?? [],
      suggested_fix: f.suggested_fix ?? null,
      fix_example: f.fix_example ? redact(f.fix_example).slice(0, 2000) : null,
      ...(f.options?.length ? { options: f.options.map((o) => redact(o)) } : {}),
      introduced_by_change: diffScope ? f.introduced_by_change ?? null : null,
      technology: f.file ? inScope.get(f.file)?.technology ?? null : null,
      feature: f.feature ?? (f.file ? inScope.get(f.file)?.feature ?? null : null),
      source: 'ai',
      agent: reviewer,
      validation: { status, notes },
    });
  }
  return { accepted, rejected, duplicates };
}

/**
 * Merges AI findings files into a stored report and rewrites JSON + Markdown.
 * inputs: [{ agent, status, notes, findings }], tokens: what the AI tool says that these reviewers used, or null.
 */
export function mergeFindings({ projectRoot, registry, reportFile, inputs, tokens = null }) {
  const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  const { config } = loadConfig(fsReader(projectRoot));
  const minSeverity = config.review?.minimum_severity ?? 'low';
  const summary = { accepted: 0, rejected: [], duplicates: 0, below_threshold: 0, agents: [], schema_errors: [] };
  let failedAgents = 0;
  for (const payload of inputs) {
    const { valid, errors } = validate('aiFindings', payload);
    if (!valid) {
      summary.schema_errors.push(`${payload?.agent ?? '(unknown agent)'}: ${errors.join('; ')}`);
      failedAgents++;
      continue;
    }
    if (payload.status === 'failed') failedAgents++;
    recordAnswers(report, payload.team_rules ?? []);
    const done = report.ai_review.agents_completed;
    const planned = plannedReviewer(report.ai_review.agents_planned, payload.agent, done);
    if (payload.status !== 'failed' && planned) {
      recordEarlier(report, payload.earlier, planned.entry.earlier);
      recordCoverage(report, { label: planned.label, cover: planned.entry.cover }, payload.coverage, readers(projectRoot, report).read);
    }
    if (payload.change_summary?.trim()) report.change_summary ??= redact(payload.change_summary).slice(0, 1000);
    const r = validateAgentFindings({ projectRoot, report, payload, registry });
    const kept = r.accepted.filter((f) => severityAtLeast(f.severity, minSeverity));
    summary.below_threshold += r.accepted.length - kept.length;
    report.findings.push(...kept);
    summary.accepted += kept.length;
    summary.duplicates += r.duplicates;
    summary.rejected.push(...r.rejected.map((x) => ({ agent: payload.agent, ...x })));
    summary.agents.push(payload.agent);
    const name = planned?.label ?? payload.agent;
    if (!done.includes(name)) done.push(name);
    for (const w of payload.weak_points ?? []) report.ai_review.notes.push(redact(`${payload.agent}: looked at ${w.file}${w.line ? `:${w.line}` : ''} and found it safe: ${w.question} ${w.why_safe}`).replace(/\s+/g, ' ').slice(0, 600));
    if (planned?.entry.brief && payload.status !== 'failed' && !payload.weak_points?.length && !payload.findings.some((f) => f.confidence === 'low')) report.ai_review.notes.push(`${payload.agent}: reported no doubts and named no weak points, so problems that it could not prove may be missing.`);
    for (const n of payload.notes ?? []) report.ai_review.notes.push(`${payload.agent}: ${redact(n)}`);
  }
  summary.doubts_left_out = limitDoubts(report).map((f) => ({ title: f.title, file: f.file, line: f.line }));
  if (summary.doubts_left_out.length) report.ai_review.notes.push(`Only the ${MAX_DOUBTS} most important doubts were kept. Left out, not proven: ${summary.doubts_left_out.map((f) => `${f.title} (${f.file}${f.line ? `:${f.line}` : ''})`).join('; ')}.`);
  report.summary.below_threshold = (report.summary.below_threshold ?? 0) + summary.below_threshold;
  numberFindings(sortFindings(report.findings));
  const missing = missingReviewers(report.ai_review.agents_planned, report.ai_review.agents_completed);
  report.ai_review.status = failedAgents || summary.schema_errors.length ? 'partially_completed' : missing.length ? 'partially_completed' : 'completed';
  report.ai_review.notes = report.ai_review.notes.filter((n) => !n.startsWith('Planned agents with no merged result'));
  if (missing.length) report.ai_review.notes.push(`Planned agents with no merged result: ${missing.join(', ')}.`);
  if (summary.rejected.length) report.ai_review.notes.push(`${summary.rejected.length} AI finding(s) rejected by validation.`);
  if (summary.duplicates) report.ai_review.notes.push(`${summary.duplicates} duplicate AI finding(s) removed.`);
  summary.second_check = prepareSecondCheck(projectRoot, report, readers(projectRoot, report).read);
  recordTokens(projectRoot, report, tokens, { waiting: Boolean(summary.second_check) });
  finalizeReport(report);
  report.execution.warnings.push(...summary.schema_errors);
  report.execution.status = report.status === 'skipped' ? 'skipped' : report.status;
  writeReport(projectRoot, report);
  return { report, summary };
}
