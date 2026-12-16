// /seneed:test: what the project does not test yet.
//
// Finds classes with logic, screens and documented business rules that no test mentions, and proposes where each
// missing test belongs and what it should cover. It reads code; it never runs or writes tests. "Mentioned in a
// test" is weaker than coverage, and the result says so.
import { makeProjectContext, detectComponents } from '../../core/project/project.mjs';
import { loadConfig, fsReader } from '../../core/configuration/config.mjs';
import { resolveOutput } from '../../core/project/output.mjs';
import { listDirs, exists, readJson } from '../../core/utilities/fs.mjs';
import { AskDeveloper, chooseStem, dayOf } from '../../core/project/dated.mjs';
import { box, readBoxes } from '../../core/project/ticks.mjs';
import { list, plural, renderPeopleReport, text as plain } from '../../core/project/people-report.mjs';
import { route } from '../../core/registry/commands.mjs';
import { detectReviewTarget } from '../../core/git/detect.mjs';
import { resolveChangeSet } from '../../core/git/changes.mjs';
import { exportRevision, repoPrefix, repoRoot, revParse } from '../../core/git/git.mjs';
import { reportFolder } from '../review/report-store.mjs';
import { closest } from '../../core/utilities/naming.mjs';
import { KNOWLEDGE_DIR } from '../../core/utilities/toolkit.mjs';
import { parseKnowledge } from '../documentation/facts.mjs';
import { syncProject } from '../project-intelligence/scan.mjs';
import { buildUi } from '../ui/index.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SUFFIX = '-report.md';
const PRIORITY = {
  high: ['usecase', 'viewmodel', 'bloc', 'cubit', 'notifier', 'reducer', 'repository', 'presenter', 'service', 'guard', 'middleware'],
  medium: ['screen', 'view_controller', 'controller', 'datasource', 'api', 'dao', 'worker', 'activity', 'fragment'],
};
const CASES = {
  usecase: ['the normal result', 'every business rule and its limit values', 'an error from the repository'],
  repository: ['data mapped correctly', 'a failed request', 'cached or offline data, if there is any'],
  service: ['the normal result', 'every business rule and its limit values', 'an error from a dependency'],
  screen: ['loading, empty, error and filled states', 'each button does its action', 'large text and a small window'],
  controller: ['a valid request', 'invalid input', 'a request without permission'],
  datasource: ['a valid response', 'missing or null fields', 'an error status'],
  default: ['the first state', 'loading, then the result', 'an error', 'the same action twice'],
};
for (const r of ['view_controller', 'activity', 'fragment']) CASES[r] = CASES.screen;
for (const r of ['api', 'dao']) CASES[r] = CASES.datasource;
for (const r of ['guard', 'middleware']) CASES[r] = CASES.controller;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (name) => new RegExp(`(?<![\\w$])${esc(name)}(?![\\w$])`);
const KEYWORDS = new Set('if for while switch catch return super call invoke this get set build dispose initState close constructor function await new assert init deinit encode hash toString equals hashCode copy copyWith toJson fromJson main'.split(' '));

/** Public functions of a type, so the report can name what is not called by any test. */
function methodsOf(code, name) {
  const at = code.search(new RegExp(`\\b(?:class|object|struct|actor|enum)\\s+${esc(name)}(?![\\w$])`));
  if (at < 0) return [];
  // The body is the first brace outside parentheses: constructor parameters come before it.
  let depth = 0;
  let open = -1;
  for (let i = at; i < code.length; i++) {
    if (code[i] === '(') depth++;
    else if (code[i] === ')') depth--;
    else if (code[i] === '{' && depth === 0) {
      open = i;
      break;
    }
  }
  if (open < 0) return [];
  let level = 0;
  let round = 0;
  let top = '';
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (c === '{') level++;
    if (level === 1) top += c;
    if (c === '(') round++;
    if (c === ')') round--;
    if (c === '}') {
      level--;
      if (level === 1) top += '}';
      if (!level) break;
    }
  }
  const out = [];
  const add = (n) => n && !KEYWORDS.has(n) && !n.startsWith('_') && !out.includes(n) && out.push(n);
  for (const m of top.matchAll(/^[ \t]*((?:[\w@]+(?:\([^()]*\))?[ \t]+)*)(?:fun|func)[ \t]+(?:<[^>]*>[ \t]*)?(\w+)[ \t]*[<(]/gm)) if (!/\b(?:private|fileprivate|protected|override)\b/.test(m[1])) add(m[2]);
  for (const m of top.matchAll(/^[ \t]*((?:(?:public|static|final|async|Future|Stream|void|[A-Z]\w*)(?:<[^\n;=(]*>)?\??[ \t]+)*)(\w+)[ \t]*(?:<[^()]*>)?\([^\n;]*(?:\}|=>|async|:)/gm)) if (!/\b(?:private|protected)\b/.test(m[0]) && m[2] !== name) add(m[2]);
  for (const m of top.matchAll(/\bon<(\w+)>\s*\(/g)) add(m[1]);
  return out.slice(0, 20);
}

/** "- **ORD-001**: An order can be cancelled only while it is pending." in the approved knowledge */
function businessRules(projectRoot) {
  const read = fsReader(projectRoot);
  const files = [`${KNOWLEDGE_DIR}/context/business.md`, ...(fs.existsSync(path.join(projectRoot, KNOWLEDGE_DIR, 'context', 'features')) ? fs.readdirSync(path.join(projectRoot, KNOWLEDGE_DIR, 'context', 'features')).filter((f) => f.endsWith('.md')).map((f) => `${KNOWLEDGE_DIR}/context/features/${f}`) : [])];
  const rules = files.flatMap((file) => Object.values(parseKnowledge(read(file)).sections).flatMap((text) => [...text.matchAll(/^\s*[-*]\s+\*\*([A-Z][A-Z0-9]*-\d+)\*\*:?\s*(.+)$/gm)].map((m) => ({ id: m[1], text: m[2].trim(), source: file }))));
  // Approved plans number their rules per plan, so the plan's name is part of the id: cancel-order BR-1.
  for (const id of listDirs(path.join(projectRoot, KNOWLEDGE_DIR, 'plans'))) {
    const file = path.join(projectRoot, KNOWLEDGE_DIR, 'plans', id, 'plan.json');
    if (!exists(file)) continue;
    try {
      const plan = readJson(file);
      if (!['approved', 'ready'].includes(plan.state)) continue;
      for (const topic of ['rules', 'acceptance']) for (const i of plan.topics?.[topic]?.items ?? []) rules.push({ id: `${id} ${i.id}`, text: i.text, source: plan.documents?.plan?.file ?? plan.documents?.details?.file ?? null, plan: id });
    } catch {
      /* a damaged plan is reported by /seneed:plan */
    }
  }
  return rules;
}

const FALLBACK_TEST = /(^|\/)(?:test|tests|__tests__|integration_test|androidTest)\/|[._-](?:test|spec)\.\w+$|Tests?\.\w+$/;

export async function findGaps({ projectRoot, registry, op }) {
  const { config } = loadConfig(fsReader(projectRoot));
  await op.step('Refresh project index', async () => syncProject({ projectRoot, registry, config, op }));
  const ctx = makeProjectContext(projectRoot);
  const { components } = await detectComponents(registry, ctx);
  if (!components.length) return null;
  const index = readJson(path.join(projectRoot, KNOWLEDGE_DIR, 'index', 'project.json'));
  // Which SwiftUI views are screens is known only from the navigation.
  const screens = new Set(components.some((c) => c.technology === 'ios') ? (await buildUi({ projectRoot, registry, op })).apps.flatMap((a) => a.screens.map((s) => `${s.file}#${s.name}`)) : []);
  return op.step('Compare code with its tests', async (detail) => {
    const adapter = (t) => registry.technology(t)?.adapter;
    const isTest = (p, t) => adapter(t)?.isTestFile?.(p) ?? FALLBACK_TEST.test(p);
    const views = (p, t) => adapter(t)?.codeViews?.(ctx.read(p) ?? '', p)?.code ?? ctx.read(p) ?? '';
    const tests = Object.entries(index.files).filter(([p, e]) => isTest(p, e.technology) && e.hash).map(([p, e]) => ({ path: p, technology: e.technology, raw: ctx.read(p) ?? '', code: views(p, e.technology) }));
    const classes = [];
    for (const [file, e] of Object.entries(index.files)) {
      const component = components.find((c) => c.technology === e.technology && c.root === e.component);
      if (!e.hash || e.generated || component?.role === 'embedded_host' || isTest(file, e.technology)) continue;
      const source = ctx.read(file) ?? '';
      for (const declared of e.declarations ?? []) {
        const d = declared.role === 'view' && screens.has(`${file}#${declared.name}`) ? { ...declared, role: 'screen' } : declared;
        const priority = Object.keys(PRIORITY).find((p) => PRIORITY[p].includes(d.role));
        if (!priority || ['interface', 'protocol'].includes(d.kind) || new RegExp(`\\babstract\\s+(?:interface\\s+|base\\s+)?class\\s+${esc(d.name)}\\b|\\binterface\\s+${esc(d.name)}\\b`).test(source)) continue;
        const by = tests.filter((t) => t.technology === e.technology && word(d.name).test(t.code));
        const methods = d.kind === 'function' ? [] : methodsOf(views(file, e.technology), d.name);
        const called = methods.filter((m) => by.some((t) => word(m).test(t.code)));
        classes.push({ name: d.name, role: d.role, priority, feature: e.feature ?? null, technology: e.technology, source: `${file}:${d.line}`, tests: by.map((t) => t.path), methods, not_mentioned: methods.filter((m) => !called.includes(m)), suggested_file: by.length ? by[0].path : adapter(e.technology)?.testPathFor?.(file, d, { tests: tests.map((t) => t.path), component }) ?? null, cases: CASES[d.role] ?? CASES.default });
      }
    }
    const rules = businessRules(projectRoot).map((r) => ({ ...r, tests: tests.filter((t) => (r.plan ? t.raw.includes(r.id) : word(r.id).test(t.raw))).map((t) => t.path) }));
    const frameworks = {};
    for (const c of components.filter((x) => x.role !== 'embedded_host')) {
      const r = await registry.invoke(c.technology, 'detectDependencies', ctx, c);
      if (r.status === 'ok') frameworks[c.technology] = [...new Set([...(frameworks[c.technology] ?? []), ...(r.result.categories?.testing ?? [])])];
    }
    detail(`${classes.length} class(es) and ${rules.length} rule(s) checked against ${tests.length} test file(s)`);
    return { test_files: tests.length, frameworks, classes, rules };
  });
}

const order = (a, b) => (a.priority === b.priority ? 0 : a.priority === 'high' ? -1 : 1) || b.methods.length - a.methods.length || a.source.localeCompare(b.source);

const badTarget = (message) => Object.assign(new Error(`${message} Example: /seneed:test changes pr 42`), { code: 'E_ARGS' });
const CHANGE_SCOPES = ['auto', 'local', 'staged', 'branch', 'pr', 'compare', 'commit', 'last', 'since'];

/**
 * The files of a pull request or branch, found like /seneed:review finds them. `target` uses the same words:
 * "pr 42", "branch feature/login against dev", "local". Empty means: find it.
 */
function changesOf({ projectRoot, config, target, prRunner }) {
  const asked = route('review', [target || 'auto']);
  if (asked.status !== 'ok') throw badTarget(asked.message);
  if (asked.filters.length || !CHANGE_SCOPES.includes(asked.operation)) throw badTarget(`"${target}" is not a pull request or branch.`);
  let scope = { type: asked.operation, ...asked.params };
  let detected = null;
  let notes = [];
  if (scope.type === 'auto') {
    const found = detectReviewTarget(projectRoot, { config, prRunner });
    if (found.choice) throw new AskDeveloper({ ...found.choice, message: found.choice.message.replace('should be reviewed?', 'do you want the missing tests of?'), options: found.choice.options.map((o) => ({ ...o, arguments: `changes ${o.arguments}` })) });
    ({ scope, detected, notes } = found);
  }
  if (scope.type === 'branch' && !scope.base) scope.base = config.git.base_branch;
  if (['branch', 'pr'].includes(scope.type)) scope.default_base = config.git.base_branch;
  const set = resolveChangeSet(projectRoot, scope, { prRunner, remote: config.git.remote ?? 'origin' });
  // Some notes name the review command, which does not help here.
  notes = [...notes, ...set.limitations].map((n) => n.replace(/ Run \/seneed:review to review them\.|: use "review local" to review them/g, ''));
  return { set, detected, notes, folder: reportFolder(projectRoot, set) };
}

/** Finds the gaps in the code of the change. A branch that is not checked out is read from a temporary copy. */
async function gapsOfChange({ projectRoot, registry, op, set }) {
  const g = repoRoot(projectRoot);
  const head = set.revisions.head;
  if (!head || head === revParse(g, 'HEAD')) return findGaps({ projectRoot, registry, op });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seneed-tests-'));
  try {
    const files = await op.step('Read the branch without checking it out', async () => exportRevision(g, head, dir));
    return await findGaps({ projectRoot: path.join(files, repoPrefix(projectRoot) ?? ''), registry, op });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const fileOf = (c) => c.source.replace(/:\d+$/, '');
const classKey = (c) => `class:${fileOf(c)}/${c.name}`;
const ruleKey = (r) => `rule:${r.id}`;

/** What changed since the report before this one. A ticked point without a test is open again. */
function progress(res, boxes, date) {
  if (!boxes.size) return null;
  const points = [...[...res.without_tests, ...res.partly_tested].map((c) => [classKey(c), c.name]), ...res.rules_without_tests.map((x) => [ruleKey(x), x.id])];
  const now = readBoxes(points.map(([key, text]) => box({ key, text })).join('\n'));
  const old = boxes.entries();
  return {
    date,
    solved: old.filter(([k]) => !now.has(k)).map(([, b]) => b.text.replace(/^Test written: /, '')),
    added: points.filter(([k]) => !boxes.has(k)).map(([, name]) => name),
    found_again: old.filter(([k, b]) => b.checked && now.has(k)).map(([k]) => now.get(k).text),
  };
}

export async function testCommand({ projectRoot, registry, op, operation, params, flags, prRunner }) {
  const { config } = loadConfig(fsReader(projectRoot));
  const out = operation === 'report' || operation === 'changes' ? resolveOutput({ projectRoot, config, kind: 'tests', flags }) : null;
  const change = operation === 'changes' ? changesOf({ projectRoot, config, target: params.target, prRunner }) : null;
  const folder = change?.folder ?? 'whole-project';
  const name = out && chooseStem({ dir: out.abs(folder), rel: out.rel(folder), prefix: 'TEST', suffix: SUFFIX, what: `the missing tests of ${folder}`, flags });
  const g = change ? await gapsOfChange({ projectRoot, registry, op, set: change.set }) : await findGaps({ projectRoot, registry, op });
  if (!g) return { status: 'skipped', message: 'No supported app was found in this project.' };
  let classes = g.classes;
  if (operation === 'feature') {
    const ids = [...new Set(classes.map((c) => c.feature).filter(Boolean))];
    const wanted = ids.find((i) => i.toLowerCase() === params.name.toLowerCase());
    if (!wanted) return { status: 'not_found', message: `No feature named "${params.name}" with code to test.`, suggestion: closest(params.name, ids), features: ids };
    classes = classes.filter((c) => c.feature === wanted);
  }
  if (change) {
    const files = new Set(change.set.files.filter((f) => f.status !== 'deleted').map((f) => f.path));
    classes = classes.filter((c) => files.has(fileOf(c)));
  }
  const missing = classes.filter((c) => !c.tests.length).sort(order);
  const partial = classes.filter((c) => c.tests.length && c.not_mentioned.length).sort(order);
  const rules = operation === 'feature' || change ? [] : g.rules.filter((r) => !r.tests.length);
  const about = change
    ? ['Only classes and screens in the changed files are listed. Business rules are checked for the whole project: /seneed:test report.', ...change.notes]
    : g.rules.length
      ? ['A rule counts as tested when a test names its id, for example ORD-001.']
      : ['No business rules are documented, so they could not be checked. Write them in .seneed/context/business.md as "- **ORD-001**: ...".'];
  const res = {
    status: 'completed',
    ...(change ? { scope: change.set.scope, scope_details: { ...change.set.details, ...(change.detected ? { detected: change.detected } : {}) }, changed_files: change.set.files.length } : {}),
    summary: { checked: classes.length, without_tests: missing.length, partly_tested: partial.length, high_priority: missing.filter((c) => c.priority === 'high').length, rules: g.rules.length, rules_without_tests: g.rules.filter((r) => !r.tests.length).length, test_files: g.test_files },
    frameworks: g.frameworks,
    without_tests: missing,
    partly_tested: partial.map((c) => ({ name: c.name, role: c.role, source: c.source, tests: c.tests, not_mentioned: c.not_mentioned })),
    rules_without_tests: rules.map(({ plan, tests, ...r }) => r),
    notes: ['A class counts as tested when a test file names it. Use the coverage tool of your platform to measure executed lines.', ...about],
  };
  if (out) {
    const boxes = readBoxes(name.previous ? fs.readFileSync(out.abs(`${folder}/${name.previous}${SUFFIX}`), 'utf8') : '');
    res.since = progress(res, boxes, name.previous && dayOf(name.previous));
    res.file = out.write(`${folder}/${name.stem}${SUFFIX}`, gapsMarkdown(res, dayOf(name.stem)), op);
  }
  if (operation === 'report') return res;
  return { ...res, without_tests: missing.slice(0, 40), more: Math.max(0, missing.length - 40) };
}

const changeTitle = (d) => (d.pr ? `pull request #${d.pr.number}, \`${d.pr.head_ref}\` → \`${d.pr.base_ref}\`` : d.branch ? `\`${d.branch}\` → \`${d.base_branch}\`` : d.to ? `\`${d.from}\` → \`${d.to}\`` : d.commit ? `commit \`${d.commit.slice(0, 7)}\`` : 'your uncommitted changes');

function gapsMarkdown(r, date) {
  const s = r.summary;
  const high = r.without_tests.filter((c) => c.priority === 'high');
  const medium = r.without_tests.filter((c) => c.priority === 'medium');
  const tested = s.checked - s.without_tests;
  const percent = s.checked ? Math.round((tested / s.checked) * 100) : 100;
  const first = high.length + r.rules_without_tests.length;
  const open = first + medium.length + r.partly_tested.length;
  const decision = first
    ? `⛔ Write ${plural(first, 'important test')} first`
    : open
      ? `⚠️ The important code is named in tests. ${plural(open, 'point')} left`
      : s.checked ? '✅ Every class and screen is named in a test' : '✅ Nothing here needs a test of its own';
  const base = (file) => `\`${file.split('/').pop()}\``;
  const tick = (key, label, kind) => ({ key, kind, label: `Test written: ${plain(label)}` });
  const issues = [
    ...r.rules_without_tests.map((x) => ({ priority: 'must', title: `Business rule ${x.id}`, where: x.source ? base(x.source) : 'Approved plan', problem: `No test names this rule: ${x.text}`, why: 'A later change could break the rule and nobody would notice.', solution: `Write a test that has ${x.id} in its name.`, tick: tick(ruleKey(x), x.id, 'rule') })),
    ...[...high, ...medium].map((c) => ({
      priority: c.priority === 'high' ? 'must' : 'should',
      title: `${c.name} (${c.role.replace(/_/g, ' ')})`,
      where: base(c.source),
      solution: `Cover: ${c.cases.join('; ')}`,
      extra: [`- **Code:** \`${c.source}\`${c.feature ? `, feature ${c.feature}` : ''}`, ...(c.suggested_file ? [`- **Write in:** \`${c.suggested_file}\``] : []), ...(c.methods.length ? [`- **Functions:** ${c.methods.map((m) => `\`${m}\``).join(', ')}`] : [])],
      tick: tick(classKey(c), c.name, c.priority),
    })),
    ...r.partly_tested.map((c) => ({ priority: 'optional', title: `${c.name}: partly tested`, where: base(c.source), solution: `Also test: ${c.not_mentioned.join(', ')}`, extra: [`- **Tests today:** ${c.tests.map((t) => `\`${t}\``).join(', ')}`], tick: tick(classKey(c), c.name, 'partly') })),
  ];
  const line = (names, label) => (names.length ? [`- ${label}: ${list(names.map(plain))}`] : []);
  const since = !r.since ? [] : [
    `**Since the last report (${r.since.date}):** ${r.since.solved.length} solved, ${r.since.added.length} new.`,
    '',
    ...line(r.since.solved, '✅ Now tested, or removed from the code'),
    ...line(r.since.added, '🆕 New'),
    ...line(r.since.found_again, '⚠️ Ticked before, but no test was found, so the box is empty again'),
  ];
  const steps = [];
  if (first) steps.push(`**Write the ${plural(first, 'test')} marked 🔴.** Start with up to five.`);
  if (medium.length) steps.push(`**Then the ${plural(medium.length, 'test')} marked 🟡.**`);
  if (r.partly_tested.length) steps.push(`Complete the ${plural(r.partly_tested.length, 'class', 'classes')} marked 🔵 when you change ${r.partly_tested.length === 1 ? 'it' : 'them'}.`);
  if (open) steps.push('**Run the report again.** It shows the progress.');
  const bar = '█'.repeat(Math.round(percent / 10)).padEnd(10, '░');
  const d = r.scope_details;
  return renderPeopleReport({
    title: d ? `Missing tests: ${changeTitle(d)}` : 'Missing tests: the whole project',
    command: d ? '/seneed:test changes' : '/seneed:test report',
    date,
    decision,
    summary: [
      s.checked ? `**${tested} of ${plural(s.checked, 'class or screen', 'classes and screens')} named in a test** \`${bar}\` ${percent}%` : `${plural(r.changed_files ?? 0, 'changed file')}, none with a class or screen that needs a test.`,
      ...(d?.detected ? [`*Branches ${d.detected.confirmed ? 'chosen' : 'detected, not confirmed'}:* ${plain(d.detected.reason)}`] : []),
    ],
    counts: [['🔴 First', first], ['🟡 Next', medium.length], ['🔵 Partly tested', r.partly_tested.length], ['✅ Tested', tested - r.partly_tested.length]],
    since,
    issues,
    steps,
    notes: r.notes,
    labels: { must: 'First', should: 'Next', optional: 'Partly tested' },
  });
}

export function testText(operation, res) {
  if (res.status === 'skipped') return `test: ${res.message}`;
  if (res.status === 'not_found') return [res.message, res.suggestion ? `Did you mean: ${res.suggestion}` : '', `Features: ${res.features.join(', ') || 'none'}`].filter(Boolean).join('\n');
  const s = res.summary;
  const d = res.scope_details;
  const L = [...(d ? [`Changed files of ${changeTitle(d).replace(/`/g, '').replace('→', '->')}.${d.detected ? ` ${d.detected.reason}` : ''}`] : []), `${s.without_tests} of ${s.checked} classes and screens have no test (${s.high_priority} high priority); ${s.partly_tested} partly tested; ${s.test_files} test file(s)`];
  for (const r of res.rules_without_tests) L.push(`  rule ${r.id}: ${r.text}`);
  for (const c of res.without_tests.slice(0, 25)) L.push(`  ${c.priority.toUpperCase().padEnd(7)} ${c.name.padEnd(30)} ${c.source}${c.suggested_file ? `\n          write in ${c.suggested_file}` : ''}`);
  if (res.without_tests.length > 25 || res.more) L.push(`  ... more: /seneed:test report`);
  if (res.since) L.push(`since ${res.since.date}: ${res.since.solved.length} solved, ${res.since.added.length} new`);
  if (res.file) L.push(`Report: ${res.file}`);
  for (const n of res.notes) L.push(`note: ${n}`);
  return L.join('\n');
}
