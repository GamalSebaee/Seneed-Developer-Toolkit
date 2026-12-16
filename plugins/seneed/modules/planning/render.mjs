// The two documents of a feature plan: the details the developer approves, and the final plan.
import { box, hashOf, readBoxes } from '../../core/project/ticks.mjs';

const line = (s) => String(s ?? '').replace(/\s*\n\s*/g, ' ').replace(/<!--|-->/g, '');
const cell = (s) => line(s).replace(/\|/g, '\\|');
const from = (i) => (i.source === 'user' ? '' : i.source === 'file' ? ` _(from ${line(i.ref ?? 'an attached file')})_` : i.source === 'code' ? ` _(existing code: \`${line(i.ref)}\`)_` : ' _(assumption)_');

const projectSection = (plan, heading) => (plan.project ? [`${heading} The project today`, '', line(plan.project.summary), '', ...plan.project.findings.map((f) => `- ${line(f.text)} (\`${line(f.ref)}\`)`), ''] : []);

function topics(plan, TOPICS, heading) {
  const L = [];
  for (const [id, t] of Object.entries(TOPICS)) {
    const topic = plan.topics[id];
    L.push(`${heading} ${t.title}`, '');
    if (topic.status === 'not_applicable') L.push(`Not needed${topic.reason ? `: ${line(topic.reason)}` : '.'}`);
    else L.push(...topic.items.map((i) => `- **${i.id}** ${line(i.text)}${from(i)}`));
    L.push('');
  }
  return L;
}

const count = (plan, id) => (plan.topics[id].status === 'not_applicable' ? 0 : plan.topics[id].items.length);

/** One page for the person who approves. It only repeats and counts the details below: nothing here is new. */
function approverSummary(plan, TOPICS) {
  const all = Object.values(plan.topics).flatMap((t) => (t.status === 'not_applicable' ? [] : t.items));
  const notSaid = all.filter((i) => i.source !== 'user');
  const said = (s) => all.filter((i) => i.source === s).length;
  const skipped = Object.entries(TOPICS).filter(([id]) => plan.topics[id].status === 'not_applicable').map(([, t]) => t.title);
  const items = (id, max) => [...plan.topics[id].items.slice(0, max).map((i) => `- ${line(i.text)}`), ...(plan.topics[id].items.length > max ? [`- and ${plan.topics[id].items.length - max} more below`] : [])];
  const last = plan.change_requests.filter((c) => c.version === plan.version - 1);
  return [
    '## Summary for the person who approves',
    '',
    '**Goal**',
    '',
    ...items('goal', 3),
    '',
    '**In this version, and left out**',
    '',
    ...items('scope', 6),
    '',
    '| Business rules | Screens | Data and API | Edge cases | Acceptance criteria |',
    '|:---:|:---:|:---:|:---:|:---:|',
    `| ${['rules', 'screens', 'data', 'edge_cases', 'acceptance'].map((id) => count(plan, id)).join(' | ')} |`,
    '',
    `**Where the answers come from:** ${said('user')} from you, ${said('file')} from files, ${said('code')} from the existing code.`,
    '',
    ...(notSaid.length ? ['**Please check these first.** You did not say them yourself:', '', ...notSaid.slice(0, 6).map((i) => `- **${i.id}** ${line(i.text)}${from(i)}`), ...(notSaid.length > 6 ? [`- and ${notSaid.length - 6} more, marked below with their source`] : []), ''] : []),
    ...(skipped.length ? [`**Marked as not needed:** ${skipped.join(', ')}.`, ''] : []),
    ...(last.length ? ['**Changed since the last version**', '', ...last.map((c) => `- ${line(c.text)}`), ''] : []),
  ];
}

export function detailsMarkdown(plan, TOPICS) {
  const answered = plan.questions.filter((q) => q.answer);
  const L = [
    `# ${line(plan.feature)}: feature details`,
    '',
    `<!-- seneed:plan id=${plan.id} version=${plan.version} -->`,
    `Version ${plan.version}. Prepared with Seneed DevKit for your approval.`,
    '',
    `> To accept it: \`/seneed:plan approve ${plan.id}\`. To change it: \`/seneed:plan changes ${plan.id} "what to change"\`.`,
    '',
  ];
  L.push(...approverSummary(plan, TOPICS));
  if (plan.description) L.push('## The request', '', line(plan.description), '');
  L.push(...projectSection(plan, '##'), ...topics(plan, TOPICS, '##'));
  if (answered.length) L.push('## Questions answered', '', ...answered.map((q) => `- **${line(q.text)}** ${line(q.answer)}`), '');
  if (plan.change_requests.length) L.push('## Changes since version 1', '', ...plan.change_requests.map((c) => `- After version ${c.version}: ${line(c.text)}`), '');
  if (plan.files.length) L.push('## Files used', '', ...plan.files.map((f) => `- ${f.path ? `\`${f.path}\`` : line(f.name)}`), '');
  return L.join('\n');
}

/** `previous`: the plan written before, so that ticks on points that did not change are kept. */
export function planMarkdown(plan, TOPICS, previous = '') {
  const { items, risks, warnings } = plan.tasks;
  const number = new Map(items.map((t, i) => [t.id, i + 1]));
  const before = readBoxes(previous);
  const mark = (t, kind, x) => {
    const key = `${t.id}:${kind}:${hashOf(x)}`;
    return box({ key, kind, checked: Boolean(before.get(key)?.checked), text: line(x) });
  };
  const files = [...new Map(items.flatMap((t) => t.files.map((f) => [f.path, f.action]))).values()];
  const actions = ['create', 'modify', 'delete'].map((a) => [a, files.filter((f) => f === a).length]).filter(([, n]) => n);
  const L = [
    `# ${line(plan.feature)}: final plan`,
    '',
    `<!-- seneed:plan id=${plan.id} version=${plan.version} -->`,
    `Ready to execute. Details version ${plan.version}, approved by ${line(plan.approval.by)} on ${plan.approval.at.slice(0, 10)}.`,
    '',
    '## Summary',
    '',
    '| Tasks | Files | Acceptance criteria | Risks and gaps |',
    '|:---:|:---:|:---:|:---:|',
    `| ${items.length} | ${actions.map(([a, n]) => `${n} to ${a}`).join(', ') || 'none'} | ${plan.topics.acceptance.items.length} | ${risks.length + warnings.length} |`,
    '',
    ...(risks.length ? ['**Know these risks before you start**', '', ...risks.slice(0, 5).map((r) => `- ${line(r)}`), ''] : []),
    `**Start with:** ${line(items[0]?.title ?? 'nothing')}.`,
    '',
    '## How to execute this plan',
    '',
    'Do the tasks in order. A task is finished when its "Done when" list is true and its tests pass. If something does not match the code or the details, stop and ask: do not guess.',
    '',
    '## Tasks',
    '',
    '| # | Task | After | Files |',
    '|---|---|---|---|',
    ...items.map((t, i) => `| ${i + 1} | ${cell(t.title)} | ${(t.depends_on ?? []).map((d) => number.get(d)).join(', ')} | ${t.files.length} |`),
    '',
  ];
  items.forEach((t, i) => {
    L.push(`### ${i + 1}. ${line(t.title)}`, '', line(t.description), '');
    if (t.files.length) L.push('**Files**', '', ...t.files.map((f) => `- ${f.action} \`${line(f.path)}\`${f.note ? `: ${line(f.note)}` : ''}`), '');
    if (t.tests?.length) L.push('**Tests**', '', ...t.tests.map((x) => mark(t, 'test', x)), '');
    L.push('**Done when**', '', ...t.done_when.map((x) => mark(t, 'done', x)), '');
    if (t.covers?.length) L.push(`Covers: ${t.covers.join(', ')}`, '');
  });
  L.push('## Acceptance criteria', '', '| Criterion | Tasks |', '|---|---|', ...plan.topics.acceptance.items.map((a) => `| **${a.id}** ${cell(a.text)} | ${items.filter((t) => t.covers?.includes(a.id)).map((t) => number.get(t.id)).join(', ')} |`), '');
  if (risks.length || warnings.length) L.push('## Risks and gaps', '', ...[...risks, ...warnings].map((r) => `- ${line(r)}`), '');
  L.push('## Approved details', '', ...projectSection(plan, '###'), ...topics(plan, TOPICS, '###'));
  if (plan.files.length) L.push('## Files used', '', ...plan.files.map((f) => `- ${f.path ? `\`${f.path}\`` : line(f.name)}`), '');
  return L.join('\n');
}
