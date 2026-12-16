// API reports for people: what breaks, which screens are affected, what to do, and what to ask the backend team.
import { list, plural, renderPeopleReport, text } from '../../core/project/people-report.mjs';

const SCREENS = ['screen', 'view_controller', 'activity', 'fragment'];
const baseName = (f) => `\`${f.split('/').pop()}\``;
const words = (c) => `${c.kind.replace(/_/g, ' ')}${c.side ? ` (${c.side})` : ''}${c.field ? ` \`${c.field}\`` : ''}${!c.kind.startsWith('endpoint_') && (c.before != null || c.after != null) ? `: ${c.before ?? 'nothing'} → ${c.after ?? 'removed'}` : ''}`;

/** d: a comparison; impact: analyzeImpact results, or null when the app's side is not known. */
export function changesReport({ title, command, date, d, impact, technical }) {
  const relevant = d.changes.filter((c) => c.classification === 'breaking' || c.classification === 'potentially_breaking');
  const questions = d.changes.filter((c) => c.classification === 'unknown' || c.kind === 'possible_rename_hint');
  const byEndpoint = new Map();
  for (const c of relevant) byEndpoint.set(c.endpoint ?? 'All endpoints', [...(byEndpoint.get(c.endpoint ?? 'All endpoints') ?? []), c]);
  const impactOf = new Map((impact ?? []).map((i) => [i.endpoint, i]));
  const order = { must: 0, should: 1, optional: 2 };
  const issues = [...byEndpoint].map(([endpoint, changes]) => {
    const i = impactOf.get(endpoint);
    const unused = i?.client_usage === false;
    const files = (i?.confirmed ?? []).filter((x) => x.kind !== 'test');
    const screens = files.filter((x) => SCREENS.includes(x.kind));
    // Same feature, but no import leads there, for example with dependency injection.
    const probable = (i?.inferred ?? []).filter((x) => SCREENS.includes(x.kind));
    return {
      priority: unused ? 'optional' : changes.some((c) => c.classification === 'breaking') ? 'must' : 'should',
      title: endpoint,
      where: unused ? 'Not used by the app' : screens.length ? list(screens.map((s) => baseName(s.file)), 3) : probable.length ? `Probably ${list(probable.map((s) => baseName(s.file)), 3)}` : files.length ? plural(files.length, 'file') : i ? 'No screen found' : '',
      problem: changes.map(words).join('; '),
      why: unused ? 'The app does not call this endpoint, so nothing breaks in it.' : i?.features?.length ? `It affects: ${i.features.join(', ')}.` : null,
      solution: [...new Set(changes.map((c) => c.migration).filter(Boolean))].join(' '),
      places: files.map((x) => x.file),
      extra: [
        ...(!unused && i?.inferred?.length ? [`- **Probably also** (same feature, please check): ${list(i.inferred.map((x) => `\`${x.file}\``))}`] : []),
        ...(i && !unused && !i.tests?.length ? ['- **Tests:** no test covers this code yet.'] : []),
      ],
    };
  }).sort((a, b) => order[a.priority] - order[b.priority]);
  const of = (p) => issues.filter((i) => i.priority === p);
  const [must, should, unused] = [of('must'), of('should'), of('optional')];
  const decision = must.length
    ? `⛔ ${plural(must.length, 'endpoint')} will break the app`
    : should.length
      ? `⚠️ ${plural(should.length, 'endpoint')} may break the app`
      : questions.length
        ? `⚠️ No known breaking change, but ${plural(questions.length, 'question')} for the backend team`
        : '✅ No breaking change was found';
  const steps = [];
  if (questions.length) steps.push(`**Ask the backend team** the ${plural(questions.length, 'question')} above.`);
  if (must.length) steps.push(`**Update the app** for the ${plural(must.length, 'endpoint')} marked 🔴, so it accepts the old and the new version.`);
  if (should.length) steps.push(`**Check** the ${plural(should.length, 'endpoint')} marked 🟡.`);
  if (must.length || should.length) steps.push('**Add tests** for the changed answers: `/seneed:test`.', '**Release the app before** the old version of the API is switched off.');
  if (!steps.length) steps.push('Nothing has to change in the app.');
  return renderPeopleReport({
    title,
    command,
    date,
    decision,
    decisionNote: 'Seneed compares descriptions and code. It sent no request to the API.',
    summary: [`**From:** ${text(d.from)}  \n**To:** ${text(d.to)}`, `Endpoints: ${d.summary.endpoints_added} added, ${d.summary.endpoints_removed} removed, ${d.summary.endpoints_modified} modified.`],
    counts: [['🔴 Breaks the app', must.length], ['🟡 May break it', should.length], ['🔵 Not used by the app', unused.length], ['💬 To ask', questions.length]],
    issues,
    sections: [{ title: '💬 Questions for the backend team', lines: questions.map((c) => `- ${c.endpoint ? `\`${c.endpoint}\`` : 'General'}${c.field ? ` \`${c.field}\`` : ''}: ${text(c.evidence)}`) }],
    steps,
    notes: [...(impact ? [] : ['The app\'s own calls are not known here, so every change counts as if the app uses it.']), `Every change, with the safe ones: ${technical}`],
    labels: { must: 'Breaks', should: 'May break', optional: 'Not used' },
  });
}

/** r: the result of matchBackend. */
export function backendReport({ label, date, r, notes, technical }) {
  const s = r.summary;
  const issues = [...r.problems].sort((a, b) => Number(b.severity === 'problem') - Number(a.severity === 'problem')).map((p) => ({
    priority: p.severity === 'problem' ? 'must' : 'should',
    title: p.endpoint,
    where: p.app ? baseName(p.app) : p.backend ? baseName(p.backend) : '',
    problem: p.message,
    solution: 'Open both places, and decide which side is right before you change one.',
    extra: [...(p.app ? [`- **App:** \`${p.app}\``] : []), ...(p.backend ? [`- **Backend:** \`${p.backend}\``] : [])],
  }));
  const problems = issues.filter((i) => i.priority === 'must').length;
  const warnings = issues.length - problems;
  const steps = [];
  if (r.assumed_prefix) steps.push(`**Confirm** that the app's base URL ends with \`${r.assumed_prefix}\`. If not, this result is wrong.`);
  if (issues.length) steps.push('**Meet with the backend developer**, and decide for each point which side changes.');
  if (problems) steps.push(`**Fix** the ${plural(problems, 'problem')} marked 🔴.`);
  if (warnings) steps.push(`**Look at** the ${plural(warnings, 'point')} marked 🟡.`);
  if (issues.length) steps.push('**Compare again** after the fixes.');
  if (!steps.length) steps.push('Nothing has to change.');
  return renderPeopleReport({
    title: `The app against its backend: ${label}`,
    command: '/seneed:api backend',
    date,
    decision: problems ? `⛔ ${plural(problems, 'problem')} between the app and the backend` : warnings ? `⚠️ No clear problem, but look at ${plural(warnings, 'point')}` : '✅ The app fits its backend',
    decisionNote: 'Seneed read the code of both sides. It sent no request.',
    summary: [`**${s.matched} of ${s.app_calls} calls** of the app match one of the ${s.backend_endpoints} endpoints of the backend.`],
    counts: [['🔴 Must fix', problems], ['🟡 Look at', warnings], ['Not used by the app', r.not_used.length]],
    issues,
    steps,
    notes: [...notes, ...(r.responses_not_compared.length ? [`${plural(r.responses_not_compared.length, 'answer')} could not be compared, because one side names no type for it.`] : []), `All details: ${technical}`],
  });
}
