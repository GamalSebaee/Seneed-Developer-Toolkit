// /seneed:upgrade: a plan for raising a platform or tool version. It changes nothing.
//
// Each technology describes its targets in upgrades.yaml: what changes in which version, how to find it in code,
// the fix and the official page. This module finds those places and writes ordered tasks, ready to implement.
import fs from 'node:fs';
import path from 'node:path';
import { makeProjectContext, detectComponents } from '../../core/project/project.mjs';
import { loadConfig, fsReader } from '../../core/configuration/config.mjs';
import { resolveOutput } from '../../core/project/output.mjs';
import { validate } from '../../core/validation/schemas.mjs';
import { exists, readYaml } from '../../core/utilities/fs.mjs';
import { matchAny } from '../../core/utilities/glob.mjs';
import { normalizeRelative } from '../../core/utilities/paths.mjs';
import { closest } from '../../core/utilities/naming.mjs';
import { redact } from '../../core/utilities/redact.mjs';
import { lineAt } from '../../core/utilities/source.mjs';
import { nowIso } from '../../core/utilities/toolkit.mjs';

const FILE = 'plan.md';
const SKIP = ['**/build/**', '**/node_modules/**', '**/Pods/**', '**/DerivedData/**', '**/.dart_tool/**', '**/*.g.dart', '**/*.freezed.dart', '.seneed/**'];
const ALIASES = { targetsdk: 'target-sdk', 'android-sdk': 'target-sdk', android: 'target-sdk', 'gradle-plugin': 'agp', 'android-gradle-plugin': 'agp', ios: 'ios-sdk', xcode: 'ios-sdk' };

const argument = (message) => Object.assign(new Error(message), { code: 'E_ARGS' });
const parts = (v) => String(v ?? '').replace(/^\D*/, '').split('.').map((n) => Number.parseInt(n, 10) || 0);
export function compareVersions(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}
const latest = (t) => Object.keys(t.versions).sort(compareVersions).at(-1);

/** Every upgrade target of the project: [{ ...target, component, current }] */
async function targetsOf({ registry, ctx }) {
  const { components } = await detectComponents(registry, ctx);
  const out = [];
  for (const c of components) {
    const tech = registry.technology(c.technology);
    const file = path.join(tech.dir, 'upgrades.yaml');
    if (!exists(file)) continue;
    const platform = tech.adapter.platformVersions?.(ctx, c) ?? {};
    // The native projects inside a Flutter app are upgraded too, so embedded hosts count.
    for (const t of readYaml(file).targets) if (!out.some((x) => x.id === t.id)) out.push({ ...t, component: c, adapter: tech.adapter, current: platform[t.current] != null ? String(platform[t.current]) : null });
  }
  return out;
}

/** The text a pattern is searched in: same length and lines as the file, without comments. */
function view(adapter, text, rel, { strings, raw }) {
  if (raw) return text;
  const views = adapter.codeViews?.(text, rel);
  if (views) return strings ? views.strings : views.code;
  return /\.(xml|plist)$/.test(rel) ? text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' ')) : text.replace(/^\s*#.*$/gm, (c) => ' '.repeat(c.length));
}

function search(ctx, target, files, { files: globs, find, unless, unless_near: near, strings, raw }) {
  const hits = [];
  for (const rel of files.filter((f) => matchAny(globs, f))) {
    const text = ctx.read(rel);
    if (text == null) continue;
    const code = view(target.adapter, text, rel, { strings, raw });
    if (unless && new RegExp(unless, 'm').test(code)) continue;
    const lines = code.split('\n');
    for (const re of [find].flat()) {
      for (const m of code.matchAll(new RegExp(re, 'gm'))) {
        const line = lineAt(code, m.index + (m[0].length - m[0].trimStart().length));
        if (near && new RegExp(near).test(lines.slice(Math.max(0, line - 3), line).join('\n'))) continue;
        if (!hits.some((h) => h.file === rel && h.line === line)) hits.push({ file: rel, line, text: redact(text.split(/\r?\n/)[line - 1]?.trim() ?? '').slice(0, 120) });
      }
    }
  }
  return hits;
}

const fileList = (hits) => [...new Set(hits.map((h) => h.file))].map((file) => ({ path: file, action: 'modify' }));

export function buildTasks({ ctx, target, to }) {
  const root = target.component.root;
  const own = ctx.files.filter((f) => (root === '.' || f.startsWith(`${root}/`)) && !matchAny(SKIP, f));
  const steps = Object.entries(target.versions).filter(([v]) => (target.current === null || compareVersions(v, target.current) > 0) && compareVersions(v, to) <= 0).sort((a, b) => compareVersions(a[0], b[0]));
  const [before, after, checks, clear] = [[], [], [], []];
  for (const [version, info] of steps) {
    for (const c of info.changes) {
      const settled = c.unless_project && own.some((f) => /\.(xml|plist|kt|java|swift|pbxproj|ya?ml)$/.test(f) && new RegExp(c.unless_project).test(ctx.read(f) ?? ''));
      const entry = { ...c, version, source: c.source ?? info.source, hits: c.find && !settled ? search(ctx, target, own, c) : [] };
      if (entry.hits.length && c.kind !== 'check') (c.after ? after : before).push(entry);
      else if (entry.hits.length || c.always) checks.push(entry);
      else clear.push({ title: c.title, version, reason: settled ? 'already done in this project' : 'not found in this project' });
    }
  }
  const declared = (target.declared ?? []).flatMap((d) => search(ctx, target, own, d));
  const prepare = [...(target.prepare ?? []), ...steps.flatMap(([, i]) => i.prepare ?? [])];
  const tasks = [];
  const add = (id, t) => {
    tasks.push({ id, ...t });
    return id;
  };
  const describe = (e) => `${e.fix} Changes in ${target.name} ${e.version}. Source: ${e.source}`;
  const codeTask = (e, on) => add(e.id, { title: e.title, description: describe(e), files: fileList(e.hits), depends_on: on, tests: [e.test], done_when: [`None of the ${e.hits.length} place(s) below uses the old way any more.`, 'The app builds and its tests pass.'] });

  const prep = add('prepare', { title: 'Prepare the tools and libraries', description: 'Work on a new branch. Start only when the project builds and its tests pass.', files: [], depends_on: [], done_when: ['The project builds and its tests pass before anything else changes.', ...prepare] });
  // Fixes that also work with the current version come first: they can be released before the upgrade.
  const early = before.map((e) => codeTask(e, [prep]));
  const raise = add('raise-version', { title: `Raise ${target.name} from ${target.current ?? 'the current version'} to ${to}`, description: declared.length ? 'Change the version in the places below, and nothing else in the same commit.' : `Seneed did not find where the version is set. Find it first. Reference: ${target.reference}`, files: fileList(declared), depends_on: [prep, ...early], done_when: [`The project builds with ${target.name} ${to}.`, 'Somebody looked at every new warning.'] });
  const late = after.map((e) => codeTask(e, [raise]));
  const manual = checks.map((e) => add(`check-${e.id}`, { title: `Check: ${e.title}`, description: describe(e), files: fileList(e.hits), depends_on: [raise], tests: [e.test], done_when: ['A person checked it and wrote down what they found.'] }));
  add('verify', { title: 'Test the whole app', description: 'Test the release build, and update the documentation and the CI.', files: [], depends_on: [raise, ...late, ...manual], tests: [...new Set([...before, ...after].map((e) => e.test))], done_when: ['All automated tests pass.', 'The release build works on the oldest and the newest supported version.', 'The team knows how to go back: the version change is one commit.'] });

  const places = Object.fromEntries([...before, ...after].map((e) => [e.id, e.hits]).concat(checks.map((e) => [`check-${e.id}`, e.hits]), [['raise-version', declared]]));
  return { tasks, steps: steps.map(([v]) => v), places, clear, counts: { code_changes: before.length + after.length, checks: checks.length, places: [...before, ...after, ...checks].reduce((n, e) => n + e.hits.length, 0) } };
}

/** Tasks the AI agent found in the official notes: the format of a feature plan, with real files and a source. */
function extraTasks(projectRoot, input, tasks) {
  if (typeof input !== 'string') return { added: [], risks: [] };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(path.resolve(projectRoot, input), 'utf8'));
  } catch (e) {
    throw argument(`Cannot read ${input}: ${e.message}`);
  }
  const { valid, errors } = validate('planTasks', data);
  if (!valid) throw argument(`${input} does not match the expected format: ${errors.join('; ')}`);
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of data.tasks) {
    if (ids.has(t.id)) throw argument(`The task id "${t.id}" is already used.`);
    ids.add(t.id);
  }
  for (const t of data.tasks) {
    if (!/https?:\/\//.test(t.description)) throw argument(`${t.id}: name the official page the change comes from in its description.`);
    for (const f of t.files) if (f.action !== 'create' && !exists(path.join(projectRoot, normalizeRelative(f.path)))) throw argument(`${t.id} changes ${f.path}, which does not exist.`);
    for (const d of t.depends_on ?? []) if (!ids.has(d)) throw argument(`${t.id} depends on ${d}, which does not exist.`);
  }
  return { added: JSON.parse(redact(JSON.stringify(data.tasks))), risks: (data.risks ?? []).map((r) => redact(r)) };
}

/** Each task after the ones it depends on, otherwise in the given order. */
function inOrder(tasks) {
  const out = [];
  const visit = (t, path_) => {
    if (out.includes(t)) return;
    if (path_.includes(t.id)) throw argument(`The tasks depend on each other in a circle: ${[...path_, t.id].join(' -> ')}`);
    for (const d of t.depends_on ?? []) visit(tasks.find((x) => x.id === d), [...path_, t.id]);
    out.push(t);
  };
  tasks.forEach((t) => visit(t, []));
  return out;
}

export async function upgradeCommand({ projectRoot, registry, op, operation, params, flags }) {
  const ctx = makeProjectContext(projectRoot);
  const targets = await op.step('Read the versions of the project', async () => targetsOf({ registry, ctx }));
  if (!targets.length) return { status: 'skipped', message: 'Seneed has no upgrade notes for the technologies of this project.' };
  const row = (t) => ({ target: t.id, name: t.name, current: t.current, latest_known: latest(t), can_upgrade: t.current === null || compareVersions(latest(t), t.current) > 0, ...(t.store_note ? { store: t.store_note } : {}), reference: t.reference });
  if (operation === 'check') return { status: 'completed', targets: targets.map(row), note: 'latest_known is the newest version Seneed has notes for, not always the newest one released.' };

  const id = params.target.toLowerCase().replace(/[\s_]+/g, '-');
  const wanted = ALIASES[id] ?? id;
  const target = targets.find((t) => t.id === wanted);
  if (!target) return { status: 'not_found', message: `No upgrade target "${params.target}" in this project.`, suggestion: closest(wanted, targets.map((t) => t.id)), targets: targets.map(row) };
  const to = params.version ?? latest(target);
  if (!/^\d+(\.\d+){0,2}$/.test(to)) return { status: 'not_found', message: `"${to}" is not a version. Example: /seneed:upgrade plan ${target.id} ${latest(target)}`, suggestion: null, targets: targets.map(row) };
  if (target.current !== null && compareVersions(to, target.current) <= 0) return { status: 'up_to_date', message: `${target.name} is already ${target.current}. Nothing to plan for ${to}.`, targets: [row(target)] };

  const { config } = loadConfig(fsReader(projectRoot));
  const folder = resolveOutput({ projectRoot, config, kind: 'plans', flags });
  const name = flags.output === undefined ? `upgrade-${target.id}-${to}/${FILE}` : FILE;
  folder.assertWritable([name]);
  const built = await op.step('Find what the new version changes', async (detail) => {
    const b = buildTasks({ ctx, target, to });
    detail(`${b.counts.code_changes} change(s) in code, ${b.counts.checks} to check, ${b.counts.places} place(s)`);
    return b;
  });
  const { added, risks } = extraTasks(projectRoot, flags.input, built.tasks);
  if (added.length) {
    // Without an order, a task of the agent comes after the version change, before the final test.
    built.tasks.splice(-1, 0, ...added.map((t) => ({ ...t, depends_on: t.depends_on ?? ['raise-version'] })));
    const last = built.tasks.at(-1);
    last.depends_on = [...last.depends_on, ...added.map((t) => t.id)];
  }
  const tasks = inOrder(built.tasks);
  const beyond = compareVersions(to, latest(target)) > 0;
  const notes = [
    ...(target.current === null ? ['Seneed could not read the current version, so every known change is listed. Leave out the versions you already passed.'] : []),
    ...(beyond ? [`Seneed has notes up to ${latest(target)}. Read the official notes of the versions after it before you start: ${target.reference}`] : []),
    'The search finds common patterns. Libraries may need changes that are not visible in your code.',
    ...risks,
  ];
  const file = folder.write(name, planMarkdown({ target, to, tasks, built, notes }), op);
  folder.remember([name]);
  return { status: 'completed', target: target.id, name: target.name, from: target.current, to, needs_research: beyond, reference: target.reference, ...built.counts, versions: built.steps, tasks: tasks.map((t, i) => ({ number: i + 1, id: t.id, title: t.title, files: t.files.length, depends_on: t.depends_on ?? [] })), not_affected: built.clear, notes, file };
}

const clean = (s) => String(s ?? '').replace(/\s*\n\s*/g, ' ').replace(/<!--|-->/g, '');
const cell = (s) => clean(s).replace(/\|/g, '\\|');

function planMarkdown({ target, to, tasks, built, notes }) {
  const number = new Map(tasks.map((t, i) => [t.id, i + 1]));
  const L = [
    `# Upgrade ${target.name} to ${to}`,
    '',
    `_Plan written by Seneed DevKit (\`/seneed:upgrade\`) on ${nowIso().slice(0, 10)}. Nothing in the project was changed._`,
    '',
    `From **${target.current ?? 'unknown'}** to **${to}**: ${built.counts.code_changes} change(s) in code, ${built.counts.checks} thing(s) to check.`,
    ...(target.store_note ? ['', `> ${target.store_note}`] : []),
    '',
    '## How to execute this plan',
    '',
    'Do the tasks in order, with one commit for each. A task is finished when its "Done when" list is true. If something does not match the code, stop and ask: do not guess.',
    '',
    '| # | Task | After | Files |',
    '|---|---|---|---|',
    ...tasks.map((t, i) => `| ${i + 1} | ${cell(t.title)} | ${(t.depends_on ?? []).map((d) => number.get(d)).join(', ')} | ${t.files.length || ''} |`),
    '',
  ];
  tasks.forEach((t, i) => {
    L.push(`### ${i + 1}. ${clean(t.title)}`, '', clean(t.description), '');
    const places = built.places[t.id] ?? [];
    if (places.length) {
      L.push('**Places**', '', ...places.slice(0, 30).map((h) => `- \`${h.file}:${h.line}\`: \`${clean(h.text).replace(/`/g, "'")}\``), ...(places.length > 30 ? [`- and ${places.length - 30} more in: ${t.files.map((f) => `\`${f.path}\``).join(', ')}`] : []), '');
    } else if (t.files.length) L.push('**Files**', '', ...t.files.map((f) => `- ${f.action} \`${clean(f.path)}\`${f.note ? `: ${clean(f.note)}` : ''}`), '');
    if (t.tests?.length) L.push('**Tests**', '', ...t.tests.map((x) => `- [ ] ${clean(x)}`), '');
    L.push('**Done when**', '', ...t.done_when.map((x) => `- [ ] ${clean(x)}`), '');
  });
  if (built.clear.length) L.push('## Not affected', '', ...built.clear.map((c) => `- ${c.version}: ${clean(c.title)} (${c.reason})`), '');
  L.push('## Notes', '', ...notes.map((n) => `- ${clean(n)}`), '');
  return L.join('\n');
}

export function upgradeText(operation, res) {
  const rows = (res.targets ?? []).map((t) => `  ${t.target.padEnd(12)} ${String(t.current ?? 'unknown').padEnd(10)} ${t.can_upgrade ? `-> ${t.latest_known}` : "nothing newer in Seneed's notes"}`);
  if (res.status !== 'completed') return [res.message, res.suggestion ? `Did you mean: ${res.suggestion}` : '', ...rows].filter(Boolean).join('\n');
  if (operation === 'check') return ['Versions in this project:', ...rows, ...res.targets.filter((t) => t.store).map((t) => `note: ${t.store}`), `note: ${res.note}`, 'Write a plan: /seneed:upgrade plan <target> [version]'].join('\n');
  return [`${res.name} ${res.from ?? 'unknown'} -> ${res.to}: ${res.code_changes} change(s) in code, ${res.checks} to check`, ...res.tasks.map((t) => `  ${t.number}. ${t.title}${t.files ? ` (${t.files} file(s))` : ''}`), ...res.notes.map((n) => `note: ${n}`), `Plan: ${res.file} (nothing in the project was changed)`].join('\n');
}
