// /seneed:plan: prepares a new feature before any code is written.
//
//   draft  ->  in_review  ->  approved  ->  ready
//     ^____________|______________|___________|     (changes, or new details, go back to draft)
//
// The AI agent holds the conversation. This module holds the rules the agent cannot skip: the project
// must be understood first, with references to files that exist; every
// topic must be answered by the developer, a file or the code; assumptions stay open until
// confirmed; only the reviewed text can be approved; and tasks are accepted only after approval.
// State lives in .seneed/plans/<id>/plan.json and is meant to be committed.
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, fsReader } from '../../core/configuration/config.mjs';
import { OutputFolder, resolveOutput, textHash } from '../../core/project/output.mjs';
import { untick } from '../../core/project/ticks.mjs';
import { validate } from '../../core/validation/schemas.mjs';
import { exists, isDir, listDirs, readJson, writeInside } from '../../core/utilities/fs.mjs';
import { isInside, normalizeRelative, relativeTo } from '../../core/utilities/paths.mjs';
import { closest } from '../../core/utilities/naming.mjs';
import { redact } from '../../core/utilities/redact.mjs';
import { KNOWLEDGE_DIR, nowIso, toolkitVersion } from '../../core/utilities/toolkit.mjs';
import { hasSource, projectContext } from './context.mjs';
import { detailsMarkdown, planMarkdown } from './render.mjs';

const PLANS = `${KNOWLEDGE_DIR}/plans`;

/** What must be known before a feature can be approved. `prefix` numbers the items (BR-1, AC-2). */
export const TOPICS = {
  goal: { title: 'Goal', prefix: 'G', ask: 'What problem does the feature solve, for whom, and how will you know it works?', required: true },
  users: { title: 'Users and permissions', prefix: 'U', ask: 'Who can use it, and who must not?' },
  scope: { title: 'Scope', prefix: 'S', ask: 'What is included in this version, and what is left out on purpose?', required: true },
  flow: { title: 'User flow', prefix: 'F', ask: 'What does the user do, step by step, from start to finish?' },
  rules: { title: 'Business rules', prefix: 'BR', ask: 'Which conditions, limits, calculations or status changes apply?' },
  screens: { title: 'Screens and UI', prefix: 'UI', ask: 'Which screens are new or change? Is there a design? What do they show while loading, when empty and on error?' },
  data: { title: 'Data and API', prefix: 'D', ask: 'Which endpoints, fields and stored data are needed? Does the backend exist already?' },
  edge_cases: { title: 'Errors and edge cases', prefix: 'E', ask: 'What happens offline, on a failed request, with invalid input, or when the action is repeated?' },
  quality: { title: 'Security, performance and languages', prefix: 'Q', ask: 'Are there needs for security, privacy, speed, accessibility, languages or analytics?' },
  delivery: { title: 'Dependencies and release', prefix: 'R', ask: 'What must be ready first? Is there a deadline, a feature flag, or existing data to migrate?' },
  acceptance: { title: 'Acceptance criteria', prefix: 'AC', ask: 'Which checks must pass before you accept the feature?', required: true },
};

const refuse = (message, extra = {}) => {
  throw Object.assign(new Error(message), { refused: true, extra });
};

// ---------------------------------------------------------------- storage
const slugOf = (name) => String(name).normalize('NFKC').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '');
const stateFile = (id) => `${PLANS}/${id}/plan.json`;

function load(projectRoot, name) {
  const id = slugOf(name);
  const file = path.join(projectRoot, stateFile(id));
  if (id && exists(file)) {
    const plan = readJson(file);
    const { valid, errors } = validate('featurePlan', plan);
    if (!valid) refuse(`${stateFile(id)} was changed and is no longer valid: ${errors.join('; ')}. Restore it from git.`);
    return plan;
  }
  const all = listDirs(path.join(projectRoot, PLANS));
  const near = id ? closest(id, all) : null;
  return refuse(`No plan named "${name}".${near ? ` Did you mean "${near}"?` : ''}${all.length ? ` Plans: ${all.join(', ')}.` : ' Start one with /seneed:plan new <feature>.'}`, { plans: all });
}

function save(projectRoot, plan, event) {
  plan.updated_at = nowIso();
  if (event) plan.history.push({ at: plan.updated_at, ...event });
  const { valid, errors } = validate('featurePlan', plan);
  if (!valid) throw new Error(`The plan state is invalid (toolkit bug): ${errors.join('; ')}`);
  writeInside(projectRoot, stateFile(plan.id), JSON.stringify(plan, null, 2) + '\n');
}

const folderOf = (projectRoot, plan, overwrite) => new OutputFolder({ projectRoot, base: plan.output.folder, outside: plan.output.outside, overwrite });

/** What is in a document of the plan now, or nothing. */
function documentText(projectRoot, plan, which) {
  const file = folderOf(projectRoot, plan).abs(plan.output.files[which]);
  return exists(file) ? fs.readFileSync(file, 'utf8') : '';
}

/** Writes a document, unless the developer edited the version Seneed wrote before. */
function writeDocument(projectRoot, plan, which, text, { op, overwrite }) {
  const folder = folderOf(projectRoot, plan, overwrite);
  const file = plan.output.files[which];
  const previous = plan.documents[which];
  if (exists(folder.abs(file)) && !overwrite) {
    const text = fs.readFileSync(folder.abs(file), 'utf8');
    // Ticking what is done in the final plan is not an edit.
    const current = textHash(which === 'plan' ? untick(text) : text);
    if (!previous) refuse(`${folder.rel(file)} already exists and was not written by this plan. Run again with --overwrite once the developer agrees to replace it.`, { code: 'E_EXISTS' });
    if (current !== previous.hash) refuse(`${folder.rel(file)} was edited by hand. Read the edits, record them with "plan update", then run again with --overwrite to replace the file.`, { code: 'E_EDITED' });
  }
  folder.write(file, text, op);
  plan.documents[which] = { file: folder.rel(file), hash: textHash(which === 'plan' ? untick(text) : text), version: plan.version };
  return folder.rel(file);
}

// ---------------------------------------------------------------- completeness
/** What still prevents approval: [{ topic, title, question, why }] */
export function openPoints(plan) {
  const out = [];
  if (!plan.project) out.push({ topic: 'project', title: 'Understand the project', question: 'Read the whole project, then record a summary and what matters for this feature. This is work for the agent, not a question for the developer.', why: 'not recorded yet' });
  for (const [id, t] of Object.entries(TOPICS)) {
    const topic = plan.topics[id];
    const add = (question, why) => out.push({ topic: id, title: t.title, question, why });
    if (!topic || topic.status === 'open') add(t.ask, 'not answered yet');
    for (const i of topic?.items ?? []) if (i.source === 'assumption') add(`Please confirm or correct: ${i.text}`, `${i.id} is an assumption`);
  }
  for (const q of plan.questions) if (!q.answer) out.push({ topic: q.topic, title: TOPICS[q.topic].title, question: q.text, why: `question ${q.id}`, id: q.id, ...(q.options?.length ? { options: q.options } : {}) });
  for (const c of plan.change_requests) if (!c.handled) out.push({ topic: null, title: 'Requested change', question: c.text, why: 'the details were not updated for it yet' });
  return out;
}

const NEXT = {
  draft: (plan, open) => (!plan.project ? `First understand the whole project: read "context", every part in "read_yourself" and the related code. Record it as "project" with "plan update ${plan.id}", then ask the developer about the open points.` : open.length ? `Discuss the open points with the developer, then record the answers with "plan update ${plan.id}".` : `Nothing is missing. Run "plan review ${plan.id}" and show the details to the developer.`),
  in_review: (plan) => `Ask the developer to approve ${plan.documents.details.file} or to request changes. Only they can decide.`,
  approved: (plan) => `Write the tasks and record them with "plan finalize ${plan.id}".`,
  ready: (plan) => `The final plan is ready to execute: ${plan.documents.plan.file}`,
};

function summary(plan) {
  const open = openPoints(plan);
  return { plan: plan.id, feature: plan.feature, state: plan.state, version: plan.version, open, documents: Object.fromEntries(Object.entries(plan.documents).map(([k, d]) => [k, d.file])), next: NEXT[plan.state](plan, open) };
}

const full = (plan) => ({ ...summary(plan), description: plan.description, project: plan.project ?? null, files: plan.files, details: plan.topics, answered_questions: plan.questions.filter((q) => q.answer), change_requests: plan.change_requests.filter((c) => c.version >= plan.version || !c.handled) });

/** Any new information makes an earlier approval out of date. */
function reopen(plan) {
  if (plan.state === 'draft') return;
  plan.state = 'draft';
  plan.approval = null;
  plan.tasks = null;
  plan.reviewed = null;
  plan.version += 1;
}

// ---------------------------------------------------------------- operations
function attach(projectRoot, plan, list) {
  for (const given of list ?? []) {
    if (given === true || !String(given).trim()) refuse('--file needs a path.');
    const abs = path.resolve(projectRoot, String(given));
    if (!exists(abs) || isDir(abs)) refuse(`File not found: ${given}`);
    const inside = isInside(projectRoot, abs);
    // The state is committed: a path outside the project would show the developer's folders to the team.
    const entry = { name: path.basename(abs), path: inside ? relativeTo(projectRoot, abs) : null, added_at: nowIso() };
    if (!plan.files.some((f) => f.name === entry.name && f.path === entry.path)) plan.files.push(entry);
  }
}

async function start({ projectRoot, registry, op, params, flags }) {
  const { config } = loadConfig(fsReader(projectRoot));
  const id = slugOf(params.name);
  if (!id) refuse('Give the feature a name, for example: /seneed:plan new "cancel order"');
  if (exists(path.join(projectRoot, stateFile(id)))) refuse(`A plan named "${id}" already exists. Continue it with /seneed:plan resume ${id}, or choose another name.`);
  const out = resolveOutput({ projectRoot, config, kind: 'plans', flags, allowFile: true });
  const base = out.file?.replace(/\.\w+$/, '');
  const under = (file) => (out.base ? `${out.base}/${file}` : file);
  const plan = {
    schema_version: 1,
    id,
    feature: redact(params.name.trim()),
    description: typeof flags.describe === 'string' ? redact(flags.describe.trim()) : null,
    state: 'draft',
    version: 1,
    created_at: nowIso(),
    updated_at: nowIso(),
    toolkit_version: toolkitVersion(),
    output: { folder: out.file ? out.base : under(id), outside: out.outside, files: out.file ? { details: `${base}-details.md`, plan: out.file } : { details: 'details.md', plan: 'plan.md' } },
    project: null,
    files: [],
    topics: {},
    questions: [],
    change_requests: [],
    reviewed: null,
    approval: null,
    tasks: null,
    documents: {},
    history: [],
  };
  attach(projectRoot, plan, flags.file);
  const folder = folderOf(projectRoot, plan);
  const taken = Object.values(plan.output.files).filter((f) => exists(folder.abs(f)));
  if (taken.length && !flags.overwrite) refuse(`${taken.map((f) => folder.rel(f)).join(', ')} already exists. Choose another location, or add --overwrite once the developer agrees to replace it.`, { code: 'E_EXISTS' });
  if (flags.overwrite) for (const [which, f] of Object.entries(plan.output.files)) if (taken.includes(f)) plan.documents[which] = { file: folder.rel(f), hash: textHash(fs.readFileSync(folder.abs(f), 'utf8')), version: 0 };
  const context = await op.step('Read the related parts of the project', async () => projectContext({ projectRoot, registry, config, plan, op }));
  save(projectRoot, plan, { event: 'created' });
  op.output(stateFile(id));
  return { status: 'completed', ...full(plan), saves_to: folder.label, context };
}

function readInput(projectRoot, flags, schema) {
  if (typeof flags.input !== 'string') refuse('Give the JSON file with --input <file>.');
  let data;
  try {
    data = JSON.parse(fs.readFileSync(path.resolve(projectRoot, flags.input), 'utf8'));
  } catch (e) {
    refuse(`Cannot read ${flags.input}: ${e.message}`);
  }
  const { valid, errors } = validate(schema, data);
  if (!valid) refuse(`${flags.input} does not match the expected format:\n  - ${errors.join('\n  - ')}`, { errors });
  return data;
}

/** True for a project file, written as path, path:12 or path:12-20. */
function codeExists(projectRoot, ref) {
  const rel = normalizeRelative(String(ref ?? '').replace(/:\d+(?:-\d+)?$/, ''));
  return Boolean(rel) && exists(path.join(projectRoot, rel));
}

function update({ projectRoot, params, flags }) {
  const plan = load(projectRoot, params.name);
  const data = flags.input === undefined && flags.file ? {} : readInput(projectRoot, flags, 'planDetails');
  const before = JSON.stringify([plan.topics, plan.questions, plan.files, plan.description, plan.project]);
  attach(projectRoot, plan, flags.file);
  if (data.description) plan.description = redact(data.description.trim());

  if (data.project) {
    const findings = data.project.findings ?? [];
    for (const f of findings) if (!codeExists(projectRoot, f.ref)) refuse(`The project summary refers to a file that does not exist: ${f.ref}`);
    if (!findings.length && hasSource(projectRoot)) refuse('The project has source code: add "findings" that name the files you read.');
    plan.project = { summary: redact(data.project.summary.trim()), findings: findings.map((f) => ({ text: redact(f.text.trim()), ref: f.ref })) };
  }

  for (const [id, t] of Object.entries(data.topics ?? {})) {
    const { prefix, title, required } = TOPICS[id];
    if (t.status === 'not_applicable' && required) refuse(`"${title}" is needed for every feature and cannot be marked as not applicable.`);
    if (t.status === 'answered' && !t.items?.length) refuse(`"${title}" is marked as answered but has no items.`);
    const old = plan.topics[id]?.items ?? [];
    const used = old.map((i) => Number(i.id.split('-')[1]));
    let next = Math.max(0, plan.topics[id]?.last_id ?? 0, ...used) + 1;
    const taken = new Set();
    const items = (t.items ?? []).map((i) => {
      const text = redact(i.text.trim());
      if (i.source === 'file' && i.ref && !plan.files.some((f) => f.name === i.ref || f.path === i.ref || i.ref.startsWith(`${f.path}:`) || i.ref.startsWith(`${f.name}:`) || i.ref.startsWith(`${f.name} `))) refuse(`"${text}" refers to the file "${i.ref}", which is not attached. Attach it with --file.`);
      if (i.source === 'code' && !codeExists(projectRoot, i.ref)) refuse(`"${text}" refers to code that does not exist: ${i.ref}`);
      // An item keeps its number while its text or id is the same, so tasks and comments can refer to it.
      const same = old.find((o) => !taken.has(o.id) && (i.id ? o.id === i.id : o.text === text));
      const itemId = same?.id ?? `${prefix}-${next++}`;
      taken.add(itemId);
      return { id: itemId, text, source: i.source, ...(i.ref ? { ref: redact(i.ref) } : {}) };
    });
    plan.topics[id] = { status: t.status, items, last_id: next - 1, ...(t.reason ? { reason: redact(t.reason) } : {}) };
  }
  for (const a of data.answers ?? []) {
    const q = plan.questions.find((x) => x.id === a.id);
    if (!q) refuse(`There is no question ${a.id} in this plan.`);
    q.answer = redact(a.answer.trim());
  }
  for (const q of data.questions ?? []) {
    const text = redact(q.text.trim());
    if (!plan.questions.some((x) => x.text === text)) plan.questions.push({ id: `Q-${plan.questions.length + 1}`, topic: q.topic, text, ...(q.options?.length ? { options: q.options } : {}), answer: null });
  }
  if (before !== JSON.stringify([plan.topics, plan.questions, plan.files, plan.description, plan.project])) {
    reopen(plan);
    for (const c of plan.change_requests) c.handled = true;
    save(projectRoot, plan, { event: 'updated', version: plan.version });
  }
  return { status: 'completed', ...full(plan) };
}

function review({ projectRoot, op, params, flags }) {
  const plan = load(projectRoot, params.name);
  const open = openPoints(plan);
  if (open.length) refuse(`${open.length} point(s) are still open, so the details are not ready for approval.`, { open });
  if (plan.state === 'approved' || plan.state === 'ready') return { status: 'completed', message: `Version ${plan.version} is already approved.`, ...summary(plan) };
  const text = detailsMarkdown(plan, TOPICS);
  const file = writeDocument(projectRoot, plan, 'details', text, { op, overwrite: Boolean(flags.overwrite) });
  plan.state = 'in_review';
  plan.reviewed = { version: plan.version, hash: textHash(text), at: nowIso() };
  save(projectRoot, plan, { event: 'sent_for_review', version: plan.version });
  return { status: 'completed', ...summary(plan), review_file: file, text };
}

function changes({ projectRoot, params }) {
  const plan = load(projectRoot, params.name);
  if (plan.state === 'draft') refuse(`Version ${plan.version} was not reviewed yet. Record the new details with "plan update ${plan.id}".`);
  const from = plan.version;
  reopen(plan);
  plan.change_requests.push({ version: from, text: redact(params.text.trim()), at: nowIso(), handled: false });
  save(projectRoot, plan, { event: 'changes_requested', version: from });
  return { status: 'completed', ...full(plan), next: `Apply the requested change to the details with "plan update ${plan.id}", ask about anything it leaves unclear, then run "plan review ${plan.id}" again.` };
}

function approve({ projectRoot, params, flags }) {
  const plan = load(projectRoot, params.name);
  if (plan.state === 'approved' || plan.state === 'ready') return { status: 'completed', message: `Version ${plan.version} was already approved by ${plan.approval.by}.`, ...summary(plan) };
  if (plan.state !== 'in_review') refuse(`There is nothing to approve yet: version ${plan.version} is still a draft. Run /seneed:plan review ${plan.id} first.`, { open: openPoints(plan) });
  const folder = folderOf(projectRoot, plan);
  const file = folder.abs(plan.output.files.details);
  if (!exists(file) || textHash(fs.readFileSync(file, 'utf8')) !== plan.reviewed.hash) refuse(`${plan.documents.details.file} is not the text that was reviewed: it was edited or removed. Record the edits with "plan changes ${plan.id}", then review it again.`, { code: 'E_EDITED' });
  if (!flags.by) refuse('Could not tell who is approving. Pass --by "<name>".');
  plan.state = 'approved';
  plan.approval = { by: flags.by, at: nowIso(), version: plan.version };
  save(projectRoot, plan, { event: 'approved', version: plan.version, by: flags.by });
  return { status: 'completed', approved_by: flags.by, ...full(plan) };
}

/** Checks tasks against the project and the approved details, and returns them in the order to do them. */
export function checkTasks(projectRoot, plan, tasks) {
  const errors = [];
  const warnings = [];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  if (byId.size !== tasks.length) errors.push('Two tasks have the same id.');
  const known = new Set(Object.values(plan.topics).flatMap((t) => t.items.map((i) => i.id)));
  const createdBy = new Map();
  for (const t of tasks) for (const f of t.files) if (f.action === 'create') createdBy.set(f.path.replace(/\\/g, '/').replace(/^\.\//, ''), t.id);
  for (const t of tasks) {
    for (const d of t.depends_on ?? []) if (!byId.has(d)) errors.push(`${t.id} depends on ${d}, which does not exist.`);
    for (const c of t.covers ?? []) if (!known.has(c)) errors.push(`${t.id} covers ${c}, which is not in the approved details.`);
    for (const f of t.files) {
      let rel;
      try {
        rel = normalizeRelative(f.path);
      } catch (e) {
        errors.push(`${t.id}: ${e.message}`);
        continue;
      }
      const there = exists(path.join(projectRoot, rel));
      if (f.action === 'create' && there) errors.push(`${t.id} creates ${rel}, but it already exists. Use "modify".`);
      if (f.action !== 'create' && !there && !createdBy.has(rel)) errors.push(`${t.id} changes ${rel}, but it does not exist. Use "create", or correct the path.`);
    }
  }
  for (const i of plan.topics.acceptance.items) {
    const by = tasks.filter((t) => t.covers?.includes(i.id));
    if (!by.length) errors.push(`No task covers ${i.id}: ${i.text}`);
    else if (!by.some((t) => t.tests?.length)) warnings.push(`No test is planned for ${i.id}: ${i.text}`);
  }
  for (const i of plan.topics.rules?.items ?? []) if (!tasks.some((t) => t.covers?.includes(i.id))) errors.push(`No task covers the business rule ${i.id}: ${i.text}`);

  const ordered = [];
  const visiting = new Set();
  const visit = (t) => {
    if (ordered.includes(t)) return true;
    if (visiting.has(t.id)) return false;
    visiting.add(t.id);
    const ok = (t.depends_on ?? []).every((d) => !byId.has(d) || visit(byId.get(d)));
    visiting.delete(t.id);
    if (ok) ordered.push(t);
    return ok;
  };
  if (!tasks.every(visit)) errors.push('The tasks depend on each other in a circle.');
  return { errors, warnings, ordered };
}

function finalize({ projectRoot, op, params, flags }) {
  const plan = load(projectRoot, params.name);
  if (plan.state !== 'approved' && plan.state !== 'ready') refuse(`The details of "${plan.feature}" are not approved yet, so the final plan cannot be written.`, summary(plan));
  const data = readInput(projectRoot, flags, 'planTasks');
  const { errors, warnings, ordered } = checkTasks(projectRoot, plan, data.tasks);
  if (errors.length) refuse(`The tasks are not ready:\n  - ${errors.join('\n  - ')}`, { errors });
  plan.tasks = { items: JSON.parse(redact(JSON.stringify(ordered))), risks: (data.risks ?? []).map(redact), warnings };
  const file = writeDocument(projectRoot, plan, 'plan', planMarkdown(plan, TOPICS, documentText(projectRoot, plan, 'plan')), { op, overwrite: Boolean(flags.overwrite) });
  plan.state = 'ready';
  save(projectRoot, plan, { event: 'plan_written', version: plan.version });
  return { status: 'completed', ...summary(plan), plan_file: file, tasks: ordered.map((t) => ({ id: t.id, title: t.title, files: t.files.length, depends_on: t.depends_on ?? [] })), warnings };
}

async function resume({ projectRoot, registry, op, params }) {
  const plan = load(projectRoot, params.name);
  const { config } = loadConfig(fsReader(projectRoot));
  const missing = plan.files.filter((f) => f.path && !exists(path.join(projectRoot, f.path))).map((f) => `${f.path} was attached but no longer exists.`);
  const context = plan.state === 'ready' ? undefined : await op.step('Read the related parts of the project', async () => projectContext({ projectRoot, registry, config, plan, op }));
  return { status: 'completed', ...full(plan), ...(missing.length ? { warnings: missing } : {}), context };
}

function list({ projectRoot }) {
  return { status: 'completed', plans: listDirs(path.join(projectRoot, PLANS)).filter((id) => exists(path.join(projectRoot, stateFile(id)))).map((id) => {
    try {
      const s = summary(load(projectRoot, id));
      return { plan: s.plan, feature: s.feature, state: s.state, version: s.version, open: s.open.length, documents: s.documents };
    } catch (e) {
      return { plan: id, feature: id, state: 'invalid', version: null, open: 0, documents: {}, error: e.message };
    }
  }) };
}

const OPERATIONS = { new: start, list, resume, update, review, changes, approve, finalize };

export async function planCommand(args) {
  try {
    return await OPERATIONS[args.operation](args);
  } catch (e) {
    // A bad path or location is something to correct, not a failure of the tool.
    if (!e.refused && !['E_PATH', 'E_ARGS', 'E_OUTSIDE', 'E_EXISTS'].includes(e.code)) throw e;
    return { status: 'refused', message: e.message, ...(e.code ? { code: e.code } : {}), ...e.extra };
  }
}

const STATES = { draft: 'draft', in_review: 'waiting for approval', approved: 'approved', ready: 'ready to execute', invalid: 'damaged' };

/** Terminal output. */
export function planText(operation, res) {
  const open = (res.open ?? []).map?.((o) => `  - ${o.title}: ${o.question}`) ?? [];
  if (res.status === 'refused') return [res.message, ...open].join('\n');
  if (operation === 'list') return res.plans.length ? res.plans.map((p) => `${p.plan.padEnd(28)} ${STATES[p.state].padEnd(22)} version ${p.version ?? '-'}${p.open ? `  ${p.open} open point(s)` : ''}${p.error ? `  ${p.error}` : ''}`).join('\n') : 'No plans yet. Start one with /seneed:plan new <feature>.';
  const L = [`${res.feature}: ${STATES[res.state]} (version ${res.version})`];
  if (res.message) L.push(res.message);
  if (res.saves_to) L.push(`Documents will be saved in ${res.saves_to}/`);
  if (open.length) L.push(`Open points (${open.length}):`, ...open);
  if (res.review_file) L.push(`Read it here: ${res.review_file}`);
  if (res.tasks) L.push(...res.tasks.map((t, i) => `  ${i + 1}. ${t.title} (${t.files} file(s))`));
  for (const w of res.warnings ?? []) L.push(`note: ${w}`);
  L.push(`Next: ${res.next}`);
  return L.join('\n');
}
