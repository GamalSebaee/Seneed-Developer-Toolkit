// /seneed:test: what the project does not test yet.
//
// Finds classes with logic, screens and documented business rules that no test mentions, and proposes where each
// missing test belongs and what it should cover. It reads code; it never runs or writes tests. "Mentioned in a
// test" is weaker than coverage, and the result says so.
import { makeProjectContext, detectComponents } from '../../core/project/project.mjs';
import { loadConfig, fsReader } from '../../core/configuration/config.mjs';
import { resolveOutput } from '../../core/project/output.mjs';
import { listDirs, exists, readJson } from '../../core/utilities/fs.mjs';
import { closest } from '../../core/utilities/naming.mjs';
import { KNOWLEDGE_DIR, nowIso } from '../../core/utilities/toolkit.mjs';
import { parseKnowledge } from '../documentation/facts.mjs';
import { syncProject } from '../project-intelligence/scan.mjs';
import { buildUi } from '../ui/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const FILE = 'test-gaps.md';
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

export async function testCommand({ projectRoot, registry, op, operation, params, flags }) {
  const { config } = loadConfig(fsReader(projectRoot));
  const out = operation === 'report' ? resolveOutput({ projectRoot, config, kind: 'tests', flags }) : null;
  out?.assertWritable([FILE]);
  const g = await findGaps({ projectRoot, registry, op });
  if (!g) return { status: 'skipped', message: 'No supported app was found in this project.' };
  let classes = g.classes;
  if (operation === 'feature') {
    const ids = [...new Set(classes.map((c) => c.feature).filter(Boolean))];
    const wanted = ids.find((i) => i.toLowerCase() === params.name.toLowerCase());
    if (!wanted) return { status: 'not_found', message: `No feature named "${params.name}" with code to test.`, suggestion: closest(params.name, ids), features: ids };
    classes = classes.filter((c) => c.feature === wanted);
  }
  const missing = classes.filter((c) => !c.tests.length).sort(order);
  const partial = classes.filter((c) => c.tests.length && c.not_mentioned.length).sort(order);
  const rules = operation === 'feature' ? [] : g.rules.filter((r) => !r.tests.length);
  const res = {
    status: 'completed',
    summary: { checked: classes.length, without_tests: missing.length, partly_tested: partial.length, high_priority: missing.filter((c) => c.priority === 'high').length, rules: g.rules.length, rules_without_tests: g.rules.filter((r) => !r.tests.length).length, test_files: g.test_files },
    frameworks: g.frameworks,
    without_tests: missing,
    partly_tested: partial.map((c) => ({ name: c.name, role: c.role, source: c.source, tests: c.tests, not_mentioned: c.not_mentioned })),
    rules_without_tests: rules.map(({ plan, tests, ...r }) => r),
    notes: ['A class counts as tested when a test file names it. Use the coverage tool of your platform to measure executed lines.', ...(g.rules.length ? [] : ['No business rules are documented, so they could not be checked. Write them in .seneed/context/business.md as "- **ORD-001**: ...".']), ...(g.rules.length ? ['A rule counts as tested when a test names its id, for example ORD-001.'] : [])],
  };
  if (operation === 'report') {
    const text = gapsMarkdown(res);
    out.write(FILE, text, op);
    out.remember([FILE]);
    return { ...res, file: out.rel(FILE) };
  }
  return { ...res, without_tests: missing.slice(0, 40), more: Math.max(0, missing.length - 40) };
}

function gapsMarkdown(r) {
  const s = r.summary;
  const L = ['# Missing tests', '', `_Generated by Seneed DevKit (\`/seneed:test report\`) on ${nowIso().slice(0, 10)}. Run it again after adding tests._`, '', `${s.without_tests} of ${s.checked} classes and screens have no test, ${s.high_priority} of them with logic that matters most. ${s.partly_tested} are partly tested.`, ''];
  if (r.rules_without_tests.length) L.push('## Business rules without a test', '', ...r.rules_without_tests.map((x) => `- [ ] **${x.id}** ${x.text}`), '');
  for (const [p, title] of [['high', 'First: logic'], ['medium', 'Then: screens and data']]) {
    const list = r.without_tests.filter((c) => c.priority === p);
    if (!list.length) continue;
    L.push(`## ${title}`, '');
    for (const c of list) L.push(`### ${c.name}`, '', `- [ ] ${c.role.replace(/_/g, ' ')} in \`${c.source}\`${c.feature ? `, feature ${c.feature}` : ''}`, ...(c.suggested_file ? [`- **Write in:** \`${c.suggested_file}\``] : []), ...(c.methods.length ? [`- **Functions:** ${c.methods.map((m) => `\`${m}\``).join(', ')}`] : []), `- **Cover:** ${c.cases.join('; ')}`, '');
  }
  if (r.partly_tested.length) L.push('## Partly tested', '', '| Class | Functions no test names | Tests |', '|---|---|---|', ...r.partly_tested.map((c) => `| ${c.name} | ${c.not_mentioned.map((m) => `\`${m}\``).join(', ')} | ${c.tests.map((t) => `\`${t}\``).join(', ')} |`), '');
  L.push('## How this was measured', '', ...r.notes.map((n) => `- ${n}`), '');
  return L.join('\n');
}

export function testText(operation, res) {
  if (res.status === 'skipped') return `test: ${res.message}`;
  if (res.status === 'not_found') return [res.message, res.suggestion ? `Did you mean: ${res.suggestion}` : '', `Features: ${res.features.join(', ') || 'none'}`].filter(Boolean).join('\n');
  const s = res.summary;
  const L = [`${s.without_tests} of ${s.checked} classes and screens have no test (${s.high_priority} high priority); ${s.partly_tested} partly tested; ${s.test_files} test file(s)`];
  for (const r of res.rules_without_tests) L.push(`  rule ${r.id}: ${r.text}`);
  for (const c of res.without_tests.slice(0, 25)) L.push(`  ${c.priority.toUpperCase().padEnd(7)} ${c.name.padEnd(30)} ${c.source}${c.suggested_file ? `\n          write in ${c.suggested_file}` : ''}`);
  if (res.without_tests.length > 25 || res.more) L.push(`  ... more: /seneed:test report`);
  if (res.file) L.push(`Report: ${res.file}`);
  for (const n of res.notes) L.push(`note: ${n}`);
  return L.join('\n');
}
