// The review report for people: a decision, a short summary, every issue with why it matters and how to
// solve it, what to discuss, and what to do next. The full report (report.mjs) keeps every technical detail.
import { SETUP_STEPS } from './setup-note.mjs';
import { teamRuleResults } from './team-rules.mjs';
import { coverageGaps } from './coverage.mjs';
import path from 'node:path';

const MAX_ITEMS = 30;
const GROUP_FROM = 3;
const MAX_PLACES = 15;
const MERGEABLE = new Set(['local', 'staged', 'branch', 'pull_request', 'compare']);

const PRIORITY = {
  must: { icon: '🔴', label: 'Must fix' },
  should: { icon: '🟡', label: 'Should fix' },
  optional: { icon: '🔵', label: 'Optional' },
};

const LANG = { '.dart': 'dart', '.kt': 'kotlin', '.kts': 'kotlin', '.java': 'java', '.swift': 'swift', '.m': 'objectivec', '.ts': 'ts', '.tsx': 'tsx', '.js': 'js', '.mjs': 'js', '.jsx': 'jsx', '.json': 'json', '.yaml': 'yaml', '.yml': 'yaml', '.xml': 'xml', '.gradle': 'groovy', '.graphql': 'graphql' };

/** Text from code or agents, safe inside Markdown: List<String> must not become an HTML tag. */
const text = (s) => String(s ?? '').replace(/\s*\r?\n\s*/g, ' ').replace(/`[^`]*`|[<>]/g, (m) => (m === '<' ? '&lt;' : m === '>' ? '&gt;' : m)).trim();
const cell = (s) => text(s).replace(/\|/g, '\\|');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function code(body, file) {
  const longest = Math.max(2, ...(String(body).match(/`+/g) ?? []).map((m) => m.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${LANG[path.extname(file ?? '')] ?? ''}\n${String(body).replace(/\s+$/, '')}\n${fence}`;
}

const place = (f) => (f.file ? `\`${f.file}${f.line ? `:${f.line}` : ''}\`` : 'Whole project');
const shortPlace = (f) => (f.file ? `\`${path.posix.basename(f.file)}${f.line ? `:${f.line}` : ''}\`` : 'Whole project');

/** Same limits as the recommendation in report.mjs: only confirmed high or critical problems block. */
function priorityOf(f) {
  if (f.kind === 'defect' && (f.severity === 'critical' || f.severity === 'high')) return 'must';
  return f.severity === 'low' || f.severity === 'info' ? 'optional' : 'should';
}

/** The same rule broken in many places is one thing to understand and one decision. */
function toIssues(findings, names) {
  const issues = [];
  for (const priority of Object.keys(PRIORITY)) {
    const list = findings.filter((f) => priorityOf(f) === priority);
    const byRule = new Map();
    for (const f of list) if (f.rule_id && f.source !== 'ai') byRule.set(f.rule_id, [...(byRule.get(f.rule_id) ?? []), f]);
    const done = new Set();
    for (const f of list) {
      const same = f.source !== 'ai' ? byRule.get(f.rule_id) ?? [] : [];
      if (same.length < GROUP_FROM) issues.push({ priority, title: f.title, first: f, all: [f] });
      else if (!done.has(f.rule_id)) {
        done.add(f.rule_id);
        issues.push({ priority, title: names.get(f.rule_id) ?? f.title, first: f, all: same });
      }
    }
  }
  return issues.map((x, i) => ({ ...x, number: i + 1 }));
}

function headline(r) {
  const d = r.scope_details ?? {};
  if (d.pr) return `Pull request #${d.pr.number}: \`${d.pr.head_ref}\` → \`${d.pr.base_ref}\``;
  if (d.branch) return `\`${d.branch}\` → \`${d.base_branch}\``;
  if (r.scope === 'compare') return `\`${d.from}\` → \`${d.to}\``;
  if (r.scope === 'commit') return `Commit \`${String(d.commit).slice(0, 10)}\``;
  if (d.feature) return `Feature ${d.feature}`;
  if (d.path) return `\`${d.path}\``;
  return { local: 'Uncommitted changes', staged: 'Staged changes', project: 'The whole project' }[r.scope] ?? r.scope;
}

function decision(r, must, open) {
  const merge = MERGEABLE.has(r.scope);
  if (r.recommendation === 'changes_required') return `⛔ Fix ${plural(must, 'issue')}${merge ? ' before merging' : ''}`;
  if (r.recommendation === 'review_suggested') return `⚠️ No blocking issues, but look at ${plural(open, 'point')}${merge ? ' before merging' : ''}`;
  if (r.recommendation === 'no_blocking_issues') return `✅ No blocking issues found${merge ? '. Ready for your approval' : ''}`;
  return r.summary.files_in_scope ? '⏸️ No decision yet: some checks did not run' : '⏸️ Nothing to review: no changed files were found';
}

function issueMd(issue) {
  const f = issue.first;
  const many = issue.all.length > 1;
  const out = [`### ${PRIORITY[issue.priority].icon} ${issue.number}. ${text(issue.title)}`, ''];
  out.push(`- **Where:** ${many ? `${issue.all.length} places, listed below` : place(f)}`);
  const problem = f.description || f.actual;
  if (problem) out.push(`- **Problem:** ${text(problem)}${many ? ' *(first place)*' : ''}`);
  if (f.impact) out.push(`- **Why it matters:** ${text(f.impact)}`);
  const solution = f.suggested_fix || f.expected;
  out.push(`- **Suggested solution:** ${solution ? text(solution) : 'None was suggested. Decide it with the author.'}`);
  if (f.kind === 'risk') out.push('- **How sure:** this is a possible problem. Check it before changing the code.');
  if (f.fix_example) {
    if (f.evidence) out.push('', '**Now**', '', code(f.evidence, f.file));
    out.push('', '**Suggested**', '', code(f.fix_example, f.file));
  } else if (f.evidence && !many && f.line) out.push('', '**Code**', '', code(f.evidence, f.file));
  if (many) {
    out.push('', '<details><summary>All places</summary>', '');
    for (const x of issue.all.slice(0, MAX_PLACES)) out.push(`- ${place(x)}: ${text(x.suggested_fix || x.title)}`);
    if (issue.all.length > MAX_PLACES) out.push(`- ${issue.all.length - MAX_PLACES} more, in the full report`);
    out.push('', '</details>');
  }
  out.push('', `<sub>${issue.all.slice(0, 5).map((x) => x.id).join(', ')}${issue.all.length > 5 ? '…' : ''} · ${f.severity} · ${f.category}${f.rule_id ? ` · ${f.rule_id}` : ''}</sub>`, '');
  return out;
}

const numbers = (issues) => {
  // Not "#1": GitHub and GitLab would link it to an issue of the project.
  const n = issues.map((i) => i.number);
  return `${n.length === 1 ? 'issue' : 'issues'} ${n.slice(0, 8).join(', ')}${n.length > 8 ? '…' : ''}`;
};

function ruleResult({ state, findings, note }) {
  const first = findings[0];
  if (state === 'problem') return `${findings.some((f) => ['critical', 'high'].includes(f.severity)) ? '🔴' : '🟡'} ${plural(findings.length, 'problem')}${first.file ? `, ${place(first)}` : ''}${findings.every((f) => f.introduced_by_change === false) ? ', in older code' : ''}`;
  const why = note ? `: ${text(note)}` : '';
  if (state === 'ok') return `✅ No problem found${why}`;
  if (state === 'unconfirmed') return `🟡 Look at this${why}`;
  return state === 'not_applicable' ? `➖ Not part of this change${why}` : `⏸️ Not checked${why}`;
}

export function renderHumanReport(r, { fullReport, benignSkip }) {
  const names = new Map((r.executed_checks ?? []).filter((c) => c.name).map((c) => [c.id, c.name]));
  const questions = r.findings.filter((f) => f.kind === 'clarification');
  const older = r.findings.filter((f) => f.introduced_by_change === false && f.kind !== 'clarification');
  const issues = toIssues(r.findings.filter((f) => f.introduced_by_change !== false && f.kind !== 'clarification'), names);
  const of = (p) => issues.filter((i) => i.priority === p);
  const [must, should, optional] = [of('must'), of('should'), of('optional')];
  const merge = MERGEABLE.has(r.scope);
  const d = r.scope_details ?? {};
  const out = [`# Code review: ${headline(r)}`, ''];

  // 1. Decision
  out.push(`> ## ${decision(r, must.length, should.length + questions.length)}`, '>', ...(['pending', 'failed', 'partially_completed'].includes(r.ai_review?.status) ? ['> **So far:** the review is not finished, so more issues are possible.', '>'] : []), `> Suggested by Seneed. The final decision is the reviewer's.`, '');

  // 2. Summary
  out.push('## Summary', '');
  if (d.pr?.title) out.push(`**${text(d.pr.title)}**${/^https?:\/\/[^\s<>()]+$/.test(d.pr.url ?? '') ? ` ([open the pull request](${d.pr.url}))` : ''}`, '');
  if (r.change_summary) out.push(text(r.change_summary), '');
  const size = [d.commits ? plural(d.commits, 'commit') : null, `${plural(r.summary.files_in_scope, merge || r.scope === 'commit' ? 'changed file' : 'file')}, ${r.summary.files_reviewed} reviewed`, r.affected_features?.length ? `features: ${r.affected_features.map(text).join(', ')}` : null];
  out.push(size.filter(Boolean).join(' · '), '');
  if (d.detected) out.push(`*Branches ${d.detected.confirmed ? 'chosen' : 'detected, not confirmed'}:* ${text(d.detected.reason)}`, '');
  out.push('| 🔴 Must fix | 🟡 Should fix | 🔵 Optional | 💬 To discuss |', '|:---:|:---:|:---:|:---:|', `| ${must.length} | ${should.length} | ${optional.length} | ${questions.length} |`, '');

  // The team's own rules, each with its result: "nothing found" must not look the same as "not checked".
  const rules = teamRuleResults(r);
  if (rules.length) {
    out.push('## Your rules', '', '| Rule | Result |', '|---|---|');
    for (const x of rules) out.push(`| **${x.rule.id}** ${cell(x.rule.title)} | ${cell(ruleResult(x))} |`);
    out.push('', r.team_rules.source === 'once' ? `Only for this review: [the rules](${path.posix.basename(r.team_rules.file)})` : `Saved in \`${r.team_rules.file}\``, '');
  }

  // 3. All points
  if (issues.length) {
    out.push('## All issues', '', '| # | Priority | Issue | Where | Solution |', '|:---:|---|---|---|---|');
    for (const i of issues.slice(0, MAX_ITEMS)) {
      const fix = i.first.suggested_fix || i.first.expected || '';
      out.push(`| ${i.number} | ${PRIORITY[i.priority].icon} ${PRIORITY[i.priority].label} | ${cell(i.title)} | ${i.all.length > 1 ? `${i.all.length} places` : cell(shortPlace(i.first))} | ${cell(i.all.length > 1 ? 'See the list below' : fix) || 'To decide'} |`);
    }
    out.push('');
    if (issues.length > MAX_ITEMS) out.push(`*${issues.length - MAX_ITEMS} more issues are in the [full report](${fullReport}).*`, '');
    out.push('## Details', '');
    const shown = issues.slice(0, MAX_ITEMS);
    for (const i of shown.filter((x) => x.priority !== 'optional')) out.push(...issueMd(i));
    const small = shown.filter((x) => x.priority === 'optional');
    if (small.length) {
      out.push(`<details><summary>🔵 Optional improvements (${small.length})</summary>`, '');
      for (const i of small) out.push(...issueMd(i));
      out.push('</details>', '');
    }
  }

  // 4. Questions only people can answer
  if (questions.length) {
    out.push('## 💬 To discuss with the team', '');
    questions.forEach((q, n) => {
      out.push(`**Question ${n + 1}: ${text(q.title)}**`, '', text(q.description), '');
      if (q.file) out.push(`- **Where:** ${place(q)}`);
      (q.options ?? []).forEach((o, k) => out.push(`- **Option ${String.fromCharCode(65 + k)}:** ${text(o)}`));
      if (q.impact) out.push(`- **Why it matters:** ${text(q.impact)}`);
      if (q.suggested_fix) out.push(`- **Suggestion:** ${text(q.suggested_fix)}`);
      out.push('');
    });
  }

  // 5. What reviews of the branches below this one found
  const before = r.earlier_findings ?? [];
  if (before.length) {
    const state = { open: '🟡 Still there', unclear: '❔ Not sure', fixed: '✅ Fixed' };
    const count = (s) => before.filter((e) => e.state === s).length;
    // A problem in a file that this change does not touch is only counted.
    const shown = before.filter((e) => e.touched || e.state === 'fixed').sort((a, b) => Object.keys(state).indexOf(a.state) - Object.keys(state).indexOf(b.state));
    const rest = before.length - shown.length;
    out.push('## From earlier reviews', '', `This change builds on work that was reviewed before. Of ${plural(before.length, 'finding')} there: ${count('fixed')} fixed, ${count('open')} still there, ${count('unclear')} not sure. They are not counted above.`, '');
    if (shown.length) {
      out.push('| Now | Finding | Where | Why |', '|---|---|---|---|');
      for (const e of shown.slice(0, MAX_ITEMS)) out.push(`| ${state[e.state]} | ${cell(e.title)} | ${cell(shortPlace(e))} | ${cell(e.note ?? (e.state === 'open' ? 'The code is the same' : ''))} |`);
      out.push('');
    }
    if (rest || shown.length > MAX_ITEMS) out.push(`${plural(rest + Math.max(0, shown.length - MAX_ITEMS), 'more finding')}${rest ? ', mostly in files that this change does not touch,' : ''} in the [full report](${fullReport}).`, '');
  }

  // 6. What was there before is not the author's fault
  if (older.length) {
    out.push('## Older problems, not from this change', '', 'These were in the code before. They do not block this change.', '');
    for (const f of older.slice(0, 10)) out.push(`- ${text(f.title)} (${place(f)})`);
    if (older.length > 10) out.push(`- ${older.length - 10} more, in the full report`);
    out.push('');
  }

  // 7. Next steps
  const ai = r.ai_review?.status;
  const steps = [];
  if (must.length) steps.push(`**Fix ${numbers(must)}**${merge ? ' before merging' : ' first'}.`);
  if (questions.length) steps.push(`**Agree on** ${questions.length === 1 ? 'the open question' : `the ${questions.length} open questions`} above.`);
  if (should.length) steps.push(`**Check ${numbers(should)}**, and fix ${should.length === 1 ? 'it' : 'them'} in this change if you can.`);
  if (optional.length) steps.push(`Optional: ${numbers(optional)} can wait.`);
  if (r.standards_changes?.length) steps.push(`**Approve separately:** this change edits the project's rules (${r.standards_changes.map((c) => `\`${c.file}\``).join(', ')}).`);
  if (r.recommendation === 'incomplete' && r.summary.files_in_scope) steps.push('**Finish the review:** see what was not checked below.');
  if (must.length) steps.push('**Review again** after the fixes.');
  if (!steps.length && r.summary.files_in_scope) steps.push(merge ? 'Nothing has to change. Read the code once yourself, then approve it.' : 'Nothing has to change.');
  const setup = SETUP_STEPS[r.setup?.status];
  if (setup) steps.push(`**Once for this project, so that more is checked next time:** ${setup}`);
  if (steps.length) out.push('## ✅ Final recommendation', '', ...steps.map((s, i) => `${i + 1}. ${s}`), '');

  // 8. Never look more complete than it is
  const gaps = [];
  if (ai === 'pending') gaps.push('The AI review has not finished: only the fixed checks ran.');
  if (ai === 'not_requested') gaps.push('The AI review was not requested: only the fixed checks ran.');
  if (ai === 'failed' || ai === 'partially_completed') gaps.push('Parts of the AI review did not finish. The full report names them.');
  for (const g of coverageGaps(r)) gaps.push(text(g));
  for (const c of r.skipped_checks ?? []) if (c.status === 'error' || !benignSkip.test(c.reason ?? '')) gaps.push(`${text(c.name ?? c.id)}: ${text(c.reason)}`);
  if (r.summary.below_threshold) gaps.push(`${plural(r.summary.below_threshold, 'finding')} below the minimum severity ${r.summary.below_threshold === 1 ? 'is' : 'are'} not listed.`);
  for (const l of r.limitations ?? []) gaps.push(text(l));
  if (gaps.length) out.push('## Not checked, and good to know', '', ...[...new Set(gaps)].map((x) => `- ${x}`), '');

  out.push('---', '', `Full technical report: [${fullReport}](${fullReport}) · ${r.review_id} · Read-only review: nothing was changed, merged or published.`);
  return out.join('\n') + '\n';
}
