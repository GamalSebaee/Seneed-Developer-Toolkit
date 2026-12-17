// Review report assembly: status, recommendation, summary, JSON + Markdown output.
import path from 'node:path';
import { writeInside } from '../../core/utilities/fs.mjs';
import { SEVERITIES } from '../../core/utilities/toolkit.mjs';
import { reportPaths, removeOldCopies } from './report-store.mjs';
import { renderHumanReport } from './human-report.mjs';
import { teamRuleResults } from './team-rules.mjs';
import { coverageGaps } from './coverage.mjs';
import { validate } from '../../core/validation/schemas.mjs';

/** Why a rule did not run before the team approved its standards. Listed once for all of them, in the limitations. */
export const NO_STANDARD = 'No approved standard to compare with yet.';
const BENIGN_SKIP = /(disabled|not requested|No .+ in scope|dry run|No approved standard)/i;

export function computeSummary(report) {
  const s = { ...report.summary, critical: 0, high: 0, medium: 0, low: 0, info: 0, introduced: 0, pre_existing: 0 };
  for (const f of report.findings) {
    s[f.severity]++;
    if (f.introduced_by_change === true) s.introduced++;
    if (f.introduced_by_change === false) s.pre_existing++;
  }
  return s;
}

/** Sets summary, status and recommendation. Never reports a clean result when important checks did not run. */
export function finalizeReport(report) {
  report.summary = computeSummary(report);
  const errors = report.executed_checks.filter((c) => c.status === 'error').length + report.skipped_checks.filter((c) => c.status === 'error').length;
  const importantSkips = report.skipped_checks.filter((c) => c.status === 'skipped' && !c.optional && !BENIGN_SKIP.test(c.reason ?? ''));
  const executedAny = report.executed_checks.length > 0;
  const aiIncomplete = ['pending', 'failed', 'partially_completed'].includes(report.ai_review.status);

  if (!executedAny && errors) report.status = 'failed';
  else if (!report.summary.files_in_scope) report.status = 'skipped';
  else if (errors || importantSkips.length || aiIncomplete || report.summary.files_skipped > 0 && report.changes.some((c) => c.skip_reason?.startsWith('review.max_files'))) report.status = 'partially_completed';
  else report.status = 'completed';

  const relevant = report.findings.filter((f) => f.introduced_by_change !== false);
  const blocking = relevant.some((f) => f.kind === 'defect' && (f.severity === 'critical' || f.severity === 'high'));
  const notable = relevant.some((f) => f.severity !== 'info' && f.severity !== 'low') || relevant.some((f) => f.kind === 'clarification');
  if (report.status === 'failed') report.recommendation = 'incomplete';
  else if (blocking) report.recommendation = 'changes_required';
  else if (notable) report.recommendation = 'review_suggested';
  else if (report.status === 'partially_completed') report.recommendation = 'incomplete';
  else report.recommendation = 'no_blocking_issues';

  return report;
}

export function writeReport(projectRoot, report) {
  const { valid, errors } = validate('report', report);
  if (!valid) {
    const e = new Error(`Review report failed schema validation: ${errors.join('; ')}`);
    e.code = 'E_SCHEMA';
    throw e;
  }
  const json = JSON.stringify(report, null, 2) + '\n';
  const md = renderMarkdown(report);
  const files = reportPaths(report.review_id);
  writeInside(projectRoot, files.json, json);
  writeInside(projectRoot, files.markdown, md);
  writeInside(projectRoot, files.human, renderHumanReport(report, { fullReport: path.posix.basename(files.markdown), benignSkip: BENIGN_SKIP }));
  removeOldCopies(projectRoot);
  return Object.values(files);
}

const REC = {
  changes_required: '⛔ Changes required',
  review_suggested: '⚠️ Review suggested',
  no_blocking_issues: '✅ No blocking issues found',
  incomplete: '⏸️ Incomplete: some checks did not run',
};

function fence(text) {
  const t = String(text ?? '').replace(/```/g, '`​``');
  return '```\n' + t + '\n```';
}

function findingMd(f) {
  const loc = f.file ? `\`${f.file}${f.line ? `:${f.line}${f.end_line && f.end_line !== f.line ? `-${f.end_line}` : ''}` : ''}\`` : '(project)';
  const lines = [`#### ${f.id} · ${f.severity.toUpperCase()} · ${f.title}`, '', `- **Location:** ${loc}`, `- **Category:** ${f.category}${f.rule_id ? ` · **Rule:** ${f.rule_id}` : ''} · **Confidence:** ${f.confidence} · **Source:** ${f.source}${f.agent ? ` (${f.agent})` : ''}`];
  if (f.introduced_by_change !== null) lines.push(`- **Introduced by this change:** ${f.introduced_by_change ? 'yes' : 'no (pre-existing)'}`);
  if (f.description) lines.push('', f.description);
  if (f.evidence) lines.push('', fence(f.evidence));
  if (f.expected) lines.push(`- **Expected:** ${f.expected}`);
  if (f.actual) lines.push(`- **Actual:** ${f.actual}`);
  if (f.impact) lines.push(`- **Impact:** ${f.impact}`);
  if (f.suggested_fix) lines.push(`- **Suggested fix:** ${f.suggested_fix}`);
  if (f.references?.length) lines.push(`- **References:** ${f.references.join(', ')}`);
  if (f.validation?.status && f.validation.status !== 'validated') lines.push(`- **Validation:** ${f.validation.status}${f.validation.notes?.length ? ` (${f.validation.notes.join('; ')})` : ''}`);
  return lines.join('\n');
}

export function renderMarkdown(r) {
  const out = [];
  const scope = r.scope_details?.pr ? `pull request #${r.scope_details.pr.number} (${r.scope_details.pr.head_ref} → ${r.scope_details.pr.base_ref})` : r.scope === 'commit' ? `commit ${r.scope_details.commit.slice(0, 12)}${r.scope_details.subject ? ` (${r.scope_details.subject})` : ''}` : r.scope === 'compare' ? `${r.scope_details.from} → ${r.scope_details.to}` : r.scope_details?.branch ? `${r.scope_details.branch} against ${r.scope_details.base_branch}` : r.scope_details?.base_branch ? `branch vs ${r.scope_details.base_branch}` : r.scope_details?.feature ? `feature ${r.scope_details.feature}` : r.scope_details?.path ? `${r.scope} ${r.scope_details.path}` : r.scope;
  out.push(`# Seneed Review ${r.review_id}`, '');
  out.push(`**${REC[r.recommendation]}** · status: \`${r.status}\` · scope: ${scope}${r.filters.length ? ` · filters: ${r.filters.join(', ')}` : ''}`, '');
  out.push(`Technologies: ${r.technologies.join(', ') || 'none detected'} · Domain: ${r.domain}`);
  const rev = r.revisions ?? {};
  if (rev.head || rev.base) out.push(`Revisions: base \`${(rev.base ?? '').slice(0, 12)}\`${rev.merge_base ? ` · merge-base \`${rev.merge_base.slice(0, 12)}\`` : ''}${rev.head ? ` · head \`${rev.head.slice(0, 12)}\`` : ' · head: working tree'} · standards from: ${rev.standards_revision === 'working_tree' ? 'working tree' : `\`${String(rev.standards_revision).slice(0, 12)}\``}`);
  out.push('');
  const s = r.summary;
  out.push('| Files reviewed | Critical | High | Medium | Low | Info | Introduced | Pre-existing |', '|---|---|---|---|---|---|---|---|');
  out.push(`| ${s.files_reviewed}/${s.files_in_scope} | ${s.critical} | ${s.high} | ${s.medium} | ${s.low} | ${s.info} | ${s.introduced} | ${s.pre_existing} |`, '');
  if (s.below_threshold) out.push(`_${s.below_threshold} finding(s) below the minimum severity were omitted._`, '');
  if (s.baselined) out.push(`_${s.baselined} known issue(s) from the review baseline are not listed._`, '');

  const groups = [
    ['Confirmed defects', (f) => f.kind === 'defect' && f.introduced_by_change !== false],
    ['Potential risks', (f) => f.kind === 'risk' && f.introduced_by_change !== false],
    ['Clarification requests', (f) => f.kind === 'clarification'],
    ['Pre-existing issues (technical debt, not introduced by this change)', (f) => f.introduced_by_change === false && f.kind !== 'clarification'],
  ];
  for (const [title, pred] of groups) {
    const list = r.findings.filter(pred);
    if (!list.length) continue;
    out.push(`## ${title} (${list.length})`, '');
    for (const f of list) out.push(findingMd(f), '');
  }
  if (!r.findings.length) out.push('## Findings', '', r.status === 'completed' ? 'No findings.' : 'No findings from the checks that ran. See skipped checks and limitations: this is not a clean bill of health.', '');

  if (r.earlier_findings?.length) {
    out.push(`## Findings of earlier reviews below this change (${r.earlier_findings.length})`, '');
    for (const e of r.earlier_findings) out.push(`- ${e.state}: ${e.title}${e.file ? ` (\`${e.file}${e.line ? `:${e.line}` : ''}\`)` : ''} · ${e.severity} · ${e.from} ${e.finding}${e.note ? `. ${e.note}` : ''}`);
    out.push('');
  }

  if (r.standards_changes?.length) {
    out.push('## Changes to approved standards or knowledge', '', 'These files changed in the reviewed change. They were not applied to this review and need separate approval.', '');
    for (const c of r.standards_changes) out.push(`- \`${c.file}\` (${c.status})`);
    out.push('');
  }
  if (r.affected_features?.length) out.push(`**Affected features:** ${r.affected_features.join(', ')}`, '');

  if (r.team_rules) {
    out.push(`## Rules of the team (${r.team_rules.source === 'once' ? 'only this review' : 'saved'}: ${r.team_rules.file})`, '');
    for (const x of teamRuleResults(r)) out.push(`- ${x.rule.id} (${x.rule.importance}) ${x.rule.title}: ${x.state}${x.findings.length ? ` (${x.findings.map((f) => f.id).join(', ')})` : ''}${x.note ? `. ${x.note}` : ''}`);
    out.push('');
  }

  out.push('## AI review', '', `Status: \`${r.ai_review.status}\``);
  if (r.ai_review.agents_completed?.length) out.push(`Completed: ${r.ai_review.agents_completed.join(', ')}`);
  else if (r.ai_review.agents_planned?.length) out.push(`Planned: ${[...new Set(r.ai_review.agents_planned.map((a) => a.agent))].join(', ')}`);
  if (r.ai_review.actual_tokens) out.push(`Tokens used: ${r.ai_review.actual_tokens.toLocaleString('en-US')} (estimate: ${r.ai_review.estimated_cost})`);
  else if (r.ai_review.token_use?.reviewers) out.push(`Tokens used: ${r.ai_review.token_use.reviewers.toLocaleString('en-US')}, without the second check (estimate: ${r.ai_review.estimated_cost})`);
  for (const c of r.ai_review.coverage ?? []) if (!c.missing.length) out.push(`- ${c.reviewer} named code that it followed in all ${c.files} changed code files.`);
  for (const g of coverageGaps(r)) out.push(`- ${g}`);
  for (const n of r.ai_review.notes ?? []) out.push(`- ${n}`);
  out.push('');

  out.push('## Checks', '', '| Check | Status | Findings | Note |', '|---|---|---|---|');
  for (const c of r.executed_checks) out.push(`| ${c.id}${c.name ? ` ${c.name}` : ''} | ${c.status} | ${c.findings ?? ''} | ${c.reason ?? ''} |`);
  for (const c of r.skipped_checks) out.push(`| ${c.id}${c.name ? ` ${c.name}` : ''} | ${c.status} | | ${c.reason ?? ''} |`);
  out.push('');
  if (r.limitations.length) {
    out.push('## Limitations', '');
    for (const l of r.limitations) out.push(`- ${l}`);
    out.push('');
  }
  const changed = r.changes.filter((c) => c.status !== 'unchanged');
  if (changed.length) {
    out.push('<details><summary>Files in scope</summary>', '');
    for (const c of r.changes) out.push(`- \`${c.path}\` ${c.status}${c.old_path ? ` from \`${c.old_path}\`` : ''}${c.reviewed ? '' : ` · not reviewed: ${c.skip_reason}`}`);
    out.push('', '</details>', '');
  }
  out.push('<details><summary>Execution</summary>', '');
  for (const st of r.execution.steps) out.push(`${st.index}. ${st.name}: ${st.status}${st.detail ? ` (${st.detail})` : ''}`);
  out.push('', `Operation ${r.execution.operation_id} · toolkit ${r.execution.toolkit_version} · ${r.execution.duration_ms ?? '?'} ms`, '', '</details>', '');
  out.push('_Generated by Seneed DevKit. Read-only review: no files were modified and nothing was published._');
  return out.join('\n') + '\n';
}

export { SEVERITIES };
