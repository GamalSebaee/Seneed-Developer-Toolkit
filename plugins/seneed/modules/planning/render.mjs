// The two documents of a feature plan: the details the developer approves, and the final plan.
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
  if (plan.description) L.push(line(plan.description), '');
  L.push(...projectSection(plan, '##'), ...topics(plan, TOPICS, '##'));
  if (answered.length) L.push('## Questions answered', '', ...answered.map((q) => `- **${line(q.text)}** ${line(q.answer)}`), '');
  if (plan.change_requests.length) L.push('## Changes since version 1', '', ...plan.change_requests.map((c) => `- After version ${c.version}: ${line(c.text)}`), '');
  if (plan.files.length) L.push('## Files used', '', ...plan.files.map((f) => `- ${f.path ? `\`${f.path}\`` : line(f.name)}`), '');
  return L.join('\n');
}

export function planMarkdown(plan, TOPICS) {
  const { items, risks, warnings } = plan.tasks;
  const number = new Map(items.map((t, i) => [t.id, i + 1]));
  const L = [
    `# ${line(plan.feature)}: final plan`,
    '',
    `<!-- seneed:plan id=${plan.id} version=${plan.version} -->`,
    `Ready to execute. Details version ${plan.version}, approved by ${line(plan.approval.by)} on ${plan.approval.at.slice(0, 10)}.`,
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
    if (t.tests?.length) L.push('**Tests**', '', ...t.tests.map((x) => `- [ ] ${line(x)}`), '');
    L.push('**Done when**', '', ...t.done_when.map((x) => `- [ ] ${line(x)}`), '');
    if (t.covers?.length) L.push(`Covers: ${t.covers.join(', ')}`, '');
  });
  L.push('## Acceptance criteria', '', '| Criterion | Tasks |', '|---|---|', ...plan.topics.acceptance.items.map((a) => `| **${a.id}** ${cell(a.text)} | ${items.filter((t) => t.covers?.includes(a.id)).map((t) => number.get(t.id)).join(', ')} |`), '');
  if (risks.length || warnings.length) L.push('## Risks and gaps', '', ...[...risks, ...warnings].map((r) => `- ${line(r)}`), '');
  L.push('## Approved details', '', ...projectSection(plan, '###'), ...topics(plan, TOPICS, '###'));
  if (plan.files.length) L.push('## Files used', '', ...plan.files.map((f) => `- ${f.path ? `\`${f.path}\`` : line(f.name)}`), '');
  return L.join('\n');
}
