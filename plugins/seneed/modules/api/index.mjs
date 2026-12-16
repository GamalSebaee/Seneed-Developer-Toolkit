// /seneed:api: API intelligence orchestration.
import fs from 'node:fs';
import path from 'node:path';
import { makeProjectContext, detectComponents } from '../../core/project/project.mjs';
import { loadConfig, fsReader } from '../../core/configuration/config.mjs';
import { writeInside, readJson, exists, parseYaml, sha256 } from '../../core/utilities/fs.mjs';
import { resolveOutput } from '../../core/project/output.mjs';
import { chooseStem, dayOf, slug } from '../../core/project/dated.mjs';
import { backendReport, changesReport } from './human.mjs';
import { KNOWLEDGE_DIR, nowIso, toolkitVersion, PLUGIN_ROOT } from '../../core/utilities/toolkit.mjs';
import { repoRoot, repoPrefix, lsTree, showFile, revParse, headSha } from '../../core/git/git.mjs';
import { redact } from '../../core/utilities/redact.mjs';
import { loadFeatures, syncProject } from '../project-intelligence/scan.mjs';
import { toOpenApi, toPostman } from './generate.mjs';
import { validateOpenApi, validatePostmanCollection, validatePostmanEnvironment, validateApiIndex, detectKind } from './validate.mjs';
import { fromOpenApi, fromPostman, fromPostmanEnvironment } from './importers.mjs';
import { diffIndexes, migrationFor } from './diff.mjs';
import { buildGraph, analyzeImpact, impactChain } from './impact.mjs';

const INDEX = `${KNOWLEDGE_DIR}/index/api.json`;
const CONTRACTS = `${KNOWLEDGE_DIR}/api/contracts`;
const REGISTRY = `${CONTRACTS}/registry.json`;
const SNAPSHOTS = `${KNOWLEDGE_DIR}/api/snapshots`;
const IMPORTS = `${KNOWLEDGE_DIR}/api/imports`;
const REPORTS = `${KNOWLEDGE_DIR}/reports/api`;
export const CLASSIFICATIONS = ['baseline', 'new_version', 'proposed', 'reference'];

const err = (message, code = 'E_API') => Object.assign(new Error(message), { code });

/** The API folder. A folder chosen for one run may hold the developer's own files, so those are protected. */
function apiOutput(projectRoot, config, flags, files) {
  const out = resolveOutput({ projectRoot, config, kind: 'api', flags });
  if (out.custom) out.assertWritable(files);
  return out;
}

const writeApi = (out, file, obj, op) => out.write(file, JSON.stringify(obj, null, 2) + '\n', op);

function environmentsFor(config) {
  return (config.api?.environments ?? []).map((e) => ({ name: e.name, base_url: e.base_url, production: Boolean(e.production) }));
}

function readJsonFile(root, rel) {
  return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
}

function writeJson(root, rel, obj, op) {
  writeInside(root, rel, JSON.stringify(obj, null, 2) + '\n');
  op?.output(rel);
  return rel;
}

// ---------------------------------------------------------------- extraction
/** direction: 'consumed' (what the app calls), 'exposed' (what a backend offers), or null for what the project has. */
async function extract({ projectRoot, registry, ctx, features, direction = null }) {
  const { components } = await detectComponents(registry, ctx);
  const featureOf = (p) => {
    const hit = (features ?? []).flatMap((f) => f.paths.map((x) => ({ x, id: f.id }))).sort((a, b) => b.x.length - a.x.length).find((e) => p === e.x || p.startsWith(e.x + '/'));
    return hit?.id ?? null;
  };
  const parts = [];
  const skipped = [];
  for (const c of components) {
    const r = await registry.invoke(c.technology, 'extractApiEndpoints', ctx, c, { featureOf });
    if (r.status === 'ok') parts.push({ component: c, ...r.result });
    else skipped.push(`${c.technology}@${c.root}: ${r.reason}`);
  }
  // An app and its backend in one project are two sides of the same API: they are never mixed.
  const wanted = direction ?? (parts.length && parts.every((p) => p.direction === 'exposed') ? 'exposed' : 'consumed');
  for (let i = parts.length - 1; i >= 0; i--) if ((parts[i].direction ?? 'consumed') !== wanted) parts.splice(i, 1);
  const endpoints = [];
  const models = {};
  const base_urls = [];
  const notes = [...skipped];
  for (const p of parts) {
    for (const e of p.endpoints) if (!endpoints.some((x) => x.id === e.id)) endpoints.push(e);
    Object.assign(models, p.models);
    base_urls.push(...(p.base_urls ?? []));
    notes.push(...(p.notes ?? []));
  }
  const domain = components[0] ? registry.technology(components[0].technology).domain : 'unknown';
  return {
    schema_version: 1,
    source: 'source_code',
    authority: wanted === 'exposed' ? 'authoritative_contract' : 'observed_client_usage',
    domain,
    technology: parts.length === 1 ? parts[0].technology : null,
    direction: wanted,
    metadata: { generated_at: nowIso(), toolkit_version: toolkitVersion(), components: parts.map((p) => `${p.component.technology}@${p.component.root}`), authentication: parts.find((p) => p.authentication)?.authentication ?? null, notes },
    base_urls,
    endpoints: endpoints.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method)),
    models,
  };
}

/** Builds a project context for a git revision (files and contents come from git objects). */
function revisionContext(projectRoot, rev) {
  const g = repoRoot(projectRoot);
  if (!g) throw err('Revision comparisons need a git repository.');
  const sha = revParse(g, rev);
  if (!sha) throw err(`Unknown git revision: ${rev}`);
  const prefix = repoPrefix(projectRoot) ?? '';
  const files = lsTree(g, sha).map((f) => (prefix ? (f.startsWith(prefix + '/') ? f.slice(prefix.length + 1) : null) : f)).filter(Boolean);
  const set = new Set(files);
  const cache = new Map();
  return {
    sha,
    ctx: {
      projectRoot: path.resolve(projectRoot),
      files,
      read(rel) {
        if (!cache.has(rel)) cache.set(rel, set.has(rel) ? showFile(g, sha, prefix ? `${prefix}/${rel}` : rel) : null);
        return cache.get(rel);
      },
      exists: (rel) => set.has(rel),
    },
  };
}

export async function scanApi({ projectRoot, registry, op, write = true }) {
  const { config } = loadConfig(fsReader(projectRoot));
  await op.step('Refresh project index', async () => syncProject({ projectRoot, registry, config, op }));
  const index = await op.step('Extract APIs from source code', async (detail) => {
    const idx = await extract({ projectRoot, registry, ctx: makeProjectContext(projectRoot), features: loadFeatures(projectRoot) });
    const g = repoRoot(projectRoot);
    idx.metadata.source_commit = g ? headSha(g) : null;
    detail(`${idx.endpoints.length} endpoint(s), ${Object.keys(idx.models).length} model(s)`);
    return idx;
  });
  const v = validateApiIndex(index);
  if (!v.valid) op.warn(`API index validation: ${v.errors.join('; ')}`);
  if (write) {
    writeJson(projectRoot, INDEX, index, op);
    const snapName = `${index.metadata.source_commit ? index.metadata.source_commit.slice(0, 12) : 'worktree'}-${sha256(JSON.stringify(index.endpoints) + JSON.stringify(index.models)).slice(0, 8)}`;
    const snapRel = `${SNAPSHOTS}/${snapName}.json`;
    if (!exists(path.join(projectRoot, snapRel))) writeJson(projectRoot, snapRel, index, op);
  }
  return index;
}

function loadIndexOrNull(projectRoot) {
  const p = path.join(projectRoot, INDEX);
  return exists(p) ? readJson(p) : null;
}

// ---------------------------------------------------------------- generation
export async function generateOpenApi({ projectRoot, registry, op, index, flags }) {
  const { config } = loadConfig(fsReader(projectRoot));
  const out = apiOutput(projectRoot, config, flags, ['openapi.json']);
  const idx = index ?? (await scanApi({ projectRoot, registry, op }));
  const doc = toOpenApi(idx, { title: `${config.project?.name ?? path.basename(projectRoot)} API`, version: idx.metadata?.app_version ?? '0.0.0', environments: environmentsFor(config) });
  const v = validateOpenApi(doc);
  if (!v.valid) throw err(`Generated OpenAPI is invalid (toolkit bug): ${v.errors.join('; ')}`);
  const rel = writeApi(out, 'openapi.json', doc, op);
  if (out.custom) out.remember(['openapi.json']);
  return { index: idx, doc, file: rel, validation: v, out };
}

export async function generateSwagger({ projectRoot, registry, op, flags }) {
  const { config } = loadConfig(fsReader(projectRoot));
  const files = ['openapi.json', 'index.html', 'environments.json', 'README.md'];
  const folder = apiOutput(projectRoot, config, flags, files);
  const g = await generateOpenApi({ projectRoot, registry, op, flags });
  const out = folder.label;
  const src = path.join(PLUGIN_ROOT, 'tools', 'swagger-explorer');
  folder.write('index.html', fs.readFileSync(path.join(src, 'index.html')), op);
  for (const f of fs.readdirSync(path.join(src, 'assets'))) folder.write(`assets/${f}`, fs.readFileSync(path.join(src, 'assets', f)));
  op.output(`${out}/assets/`);
  const envs = environmentsFor(config);
  const environments = { environments: envs, default_environment: config.api?.default_environment ?? 'development', allow_production_testing: Boolean(config.api?.allow_production_testing) };
  writeApi(folder, 'environments.json', environments, op);
  const readme = `# API explorer

Generated by Seneed DevKit (\`/seneed:api swagger\`). Regenerate after API changes; do not edit \`index.html\` (it is a shared template).

| File | Purpose |
|---|---|
| \`openapi.json\` | OpenAPI ${g.doc.openapi} generated from ${g.index.authority === 'observed_client_usage' ? 'client source code (observed usage, **not** an authoritative backend contract)' : 'the source code of the backend'} |
| \`environments.json\` | Environments for the selector (from \`api.environments\` in \`.seneed/config.yaml\`) |
| \`index.html\`, \`assets/\` | Swagger UI ${fs.readFileSync(path.join(src, 'assets', 'VERSION'), 'utf8').trim().split('@')[1]} (bundled locally, Apache-2.0) |

## Open it

\`\`\`bash
python -m http.server 8080 --bind 127.0.0.1 --directory ${out}
\`\`\`

or, without Python:

\`\`\`bash
node "<seneed plugin>/tools/swagger-explorer/serve.mjs" ${out} --port 8080
\`\`\`

Then browse to http://localhost:8080.

## Notes

- **Environments**: ${envs.length ? envs.map((e) => `${e.name}${e.production ? ' (production)' : ''}`).join(', ') : 'none configured: add `api.environments` to `.seneed/config.yaml` (name, base_url, production)'}.
- **Production** environments have *Try it out* disabled${environments.allow_production_testing ? ' (currently enabled by `api.allow_production_testing: true`)' : ' unless `api.allow_production_testing: true`'}.
- Requests are sent only when you press *Execute*. Tokens you enter stay in the page's memory and are never written to disk.
- **CORS**: browsers block calls to APIs that do not allow the explorer's origin (\`http://localhost:8080\`). If requests fail with a CORS error, ask the backend team to allow that origin for development/staging, or use the Postman collection (\`/seneed:api postman\`).
- Status codes are not known from client code; responses are documented as \`default\`.
`;
  folder.write('README.md', readme, op);
  if (folder.custom) folder.remember(files);
  return { ...g, explorer: `${out}/index.html`, environments: envs.length, command: `python -m http.server 8080 --bind 127.0.0.1 --directory ${/\s/.test(out) ? `"${out}"` : out}`, url: 'http://localhost:8080' };
}

export async function generatePostman({ projectRoot, registry, op, flags }) {
  const { config } = loadConfig(fsReader(projectRoot));
  const names = ['postman_collection.json', 'postman_environment.json'];
  const out = apiOutput(projectRoot, config, flags, names);
  const idx = await scanApi({ projectRoot, registry, op });
  const { collection, environment } = toPostman(idx, { name: `${config.project?.name ?? 'API'} API`, environments: environmentsFor(config) });
  const vc = validatePostmanCollection(collection);
  const ve = validatePostmanEnvironment(environment);
  if (!vc.valid || !ve.valid) throw err(`Generated Postman files are invalid (toolkit bug): ${[...vc.errors, ...ve.errors].join('; ')}`);
  const files = [writeApi(out, names[0], collection, op), writeApi(out, names[1], environment, op)];
  if (out.custom) out.remember(names);
  return { files, requests: idx.endpoints.length };
}

// ---------------------------------------------------------------- contracts
function loadContracts(root) {
  const p = path.join(root, REGISTRY);
  return exists(p) ? readJson(p) : { schema_version: 1, contracts: [] };
}

export function importContract({ projectRoot, file, as, name, force = false, op }) {
  if (!as || !CLASSIFICATIONS.includes(as)) throw err(`Choose how to classify the imported document with --as: ${CLASSIFICATIONS.join(' | ')}.`, 'E_ARGS');
  const abs = path.resolve(projectRoot, file);
  if (!exists(abs)) throw err(`File not found: ${file}`, 'E_ARGS');
  const text = fs.readFileSync(abs, 'utf8');
  let doc;
  try {
    doc = /\.ya?ml$/i.test(abs) ? parseYaml(text, file) : JSON.parse(text);
  } catch (e) {
    throw err(`Cannot parse ${file}: ${e.message}`, 'E_ARGS');
  }
  const kind = detectKind(doc);
  if (!kind) throw err(`${file} is not an OpenAPI 3.x, Swagger 2.0 or Postman document.`, 'E_ARGS');
  const stamp = nowIso().replace(/[:.]/g, '-');
  const base = (name ?? path.basename(abs).replace(/\.(json|ya?ml)$/i, '')).replace(/[^A-Za-z0-9_.-]/g, '_');
  const reg = loadContracts(projectRoot);

  if (kind === 'postman_environment') {
    const env = fromPostmanEnvironment(doc);
    const rel = writeJson(projectRoot, `${CONTRACTS}/environments/${base}.json`, { ...env, imported_at: nowIso(), imported_from: path.basename(abs) }, op);
    return { kind, file: rel, note: 'Environment variable names were imported; values were dropped (they may contain secrets).', variables: env.variables.length };
  }

  const validation = kind === 'postman' ? validatePostmanCollection(doc) : validateOpenApi(doc);
  const imported = kind === 'postman' ? fromPostman(doc, { file: path.basename(abs) }) : fromOpenApi(doc, { file: path.basename(abs) });
  // Original kept as-is, except obvious credentials (headers/auth values) which are redacted.
  const original = `${IMPORTS}/${stamp}-${path.basename(abs)}`;
  writeInside(projectRoot, original, kind === 'postman' ? redact(stripPostmanSecrets(text)) : text);
  op?.output(original);
  const index = {
    schema_version: 1,
    source: imported.source,
    authority: as === 'baseline' || as === 'new_version' ? 'authoritative_contract' : as === 'proposed' ? 'proposed_contract' : 'reference',
    domain: 'unknown',
    technology: null,
    direction: 'exposed',
    metadata: { title: imported.title, version: imported.version, imported_from: path.basename(abs), imported_at: nowIso(), classification: as, notes: imported.notes },
    base_urls: imported.base_urls,
    endpoints: imported.endpoints,
    models: imported.models,
  };
  const iv = validateApiIndex(index);
  let target = `${CONTRACTS}/${as === 'baseline' ? 'baseline' : base}.json`;
  if (as === 'baseline' && exists(path.join(projectRoot, target)) && !force) {
    throw err('An approved baseline contract already exists. Re-run with --force to replace it (the current one is archived), or import as new_version / proposed.', 'E_CONFLICT');
  }
  if (as === 'baseline' && exists(path.join(projectRoot, target))) {
    const archived = `${CONTRACTS}/baseline-${stamp}.json`;
    fs.renameSync(path.join(projectRoot, target), path.join(projectRoot, archived));
    for (const c of reg.contracts) if (c.file === target) Object.assign(c, { name: `baseline-${stamp}`, file: archived, classification: 'archived_baseline' });
  } else if (as !== 'baseline' && exists(path.join(projectRoot, target)) && !force) {
    target = `${CONTRACTS}/${base}-${stamp}.json`;
  }
  writeJson(projectRoot, target, index, op);
  reg.contracts = reg.contracts.filter((c) => c.file !== target);
  reg.contracts.push({ name: as === 'baseline' ? 'baseline' : base, classification: as, file: target, original, kind, imported_at: nowIso(), endpoints: index.endpoints.length });
  writeJson(projectRoot, REGISTRY, reg, op);
  return { kind, classification: as, file: target, original, endpoints: index.endpoints.length, models: Object.keys(index.models).length, validation, index_validation: iv, notes: imported.notes };
}

function stripPostmanSecrets(text) {
  try {
    const col = JSON.parse(text);
    const scrub = (node) => {
      if (Array.isArray(node)) return node.forEach(scrub);
      if (!node || typeof node !== 'object') return;
      if (node.auth) for (const k of Object.keys(node.auth)) if (Array.isArray(node.auth[k])) node.auth[k] = node.auth[k].map((v) => ({ ...v, value: v.value ? '[REDACTED]' : v.value }));
      if (Array.isArray(node.header)) node.header = node.header.map((h) => (/authorization|token|api[-_]?key|secret|cookie/i.test(h.key ?? '') ? { ...h, value: '[REDACTED]' } : h));
      Object.values(node).forEach(scrub);
    };
    scrub(col);
    return JSON.stringify(col, null, 2);
  } catch {
    return text;
  }
}

// ---------------------------------------------------------------- comparisons
async function resolveSource({ projectRoot, registry, spec, op }) {
  const reg = loadContracts(projectRoot);
  if (spec === 'source' || spec === 'current') return { label: 'source code (current)', index: await scanApi({ projectRoot, registry, op }) };
  if (spec === 'backend') return { label: 'backend code', index: (await backendIndex({ projectRoot, registry })).index };
  if (spec === 'baseline') {
    const c = reg.contracts.find((x) => x.classification === 'baseline');
    if (!c) throw err('No approved baseline contract. Import one with /seneed:api import <file> --as baseline.', 'E_ARGS');
    const index = readJsonFile(projectRoot, c.file);
    return { label: `baseline (${index.metadata?.imported_from ?? c.file}${index.metadata?.version ? ` v${index.metadata.version}` : ''})`, index };
  }
  if (spec === 'latest') {
    const c = [...reg.contracts].reverse().find((x) => x.classification === 'new_version' || x.classification === 'proposed');
    if (!c) throw err('No new_version or proposed contract imported yet.', 'E_ARGS');
    const index = readJsonFile(projectRoot, c.file);
    return { label: `${c.classification} ${c.name}${index.metadata?.version ? ` v${index.metadata.version}` : ''}`, index };
  }
  if (spec.startsWith('rev:')) {
    const { sha, ctx } = revisionContext(projectRoot, spec.slice(4));
    const idx = await extract({ projectRoot, registry, ctx, features: loadFeatures(projectRoot) });
    return { label: `source code at ${spec.slice(4)} (${sha.slice(0, 12)})`, index: idx };
  }
  if (spec.startsWith('snapshot:')) {
    const rel = `${SNAPSHOTS}/${spec.slice(9).replace(/\.json$/, '')}.json`;
    if (!exists(path.join(projectRoot, rel))) throw err(`Snapshot not found: ${rel}`, 'E_ARGS');
    return { label: spec, index: readJsonFile(projectRoot, rel) };
  }
  const byName = reg.contracts.find((x) => x.name === spec);
  if (byName) return { label: `${byName.classification} ${byName.name}`, index: readJsonFile(projectRoot, byName.file) };
  const abs = path.resolve(projectRoot, spec);
  if (exists(abs)) {
    const text = fs.readFileSync(abs, 'utf8');
    const doc = /\.ya?ml$/i.test(abs) ? parseYaml(text, spec) : JSON.parse(text);
    const kind = detectKind(doc);
    if (kind === 'seneed_index') return { label: spec, index: doc };
    if (kind === 'openapi' || kind === 'swagger2') return { label: spec, index: { ...fromOpenApi(doc, { file: path.basename(abs) }), schema_version: 1, direction: 'exposed' } };
    if (kind === 'postman') return { label: spec, index: { ...fromPostman(doc, { file: path.basename(abs) }), schema_version: 1, direction: 'exposed' } };
    throw err(`${spec} is not an API document.`, 'E_ARGS');
  }
  throw err(`Unknown API source "${spec}". Use: source, backend, baseline, latest, a contract name, a file path, rev:<git-ref> or snapshot:<name>.`, 'E_ARGS');
}

async function defaultSources({ projectRoot }) {
  const reg = loadContracts(projectRoot);
  const hasBaseline = reg.contracts.some((c) => c.classification === 'baseline');
  const hasNew = reg.contracts.some((c) => c.classification === 'new_version' || c.classification === 'proposed');
  if (hasBaseline && hasNew) return ['baseline', 'latest'];
  if (hasBaseline) return ['baseline', 'source'];
  const snaps = exists(path.join(projectRoot, SNAPSHOTS)) ? fs.readdirSync(path.join(projectRoot, SNAPSHOTS)).filter((f) => f.endsWith('.json')).map((f) => ({ f, t: fs.statSync(path.join(projectRoot, SNAPSHOTS, f)).mtimeMs })).sort((a, b) => a.t - b.t) : [];
  if (snaps.length >= 1) return [`snapshot:${snaps.at(-1).f.replace(/\.json$/, '')}`, 'source'];
  throw err('Nothing to compare yet. Import a contract (/seneed:api import <file> --as baseline), run /seneed:api scan to create a snapshot, or name two sources: /seneed:api diff <from> <to>.', 'E_ARGS');
}

export async function compare({ projectRoot, registry, from, to, op }) {
  const [f, t] = from && to ? [from, to] : from ? [from, 'source'] : await defaultSources({ projectRoot });
  const a = await op.step(`Load "${f}"`, async () => resolveSource({ projectRoot, registry, spec: f, op }));
  const b = await op.step(`Load "${t}"`, async () => resolveSource({ projectRoot, registry, spec: t, op }));
  // Client usage (which fields the app reads) decides whether a contract change breaks it.
  const isClient = (x) => x.index.source === 'source_code' && x.index.direction !== 'exposed';
  const needsClient = !isClient(a) && !isClient(b);
  const client = loadIndexOrNull(projectRoot) ?? (needsClient ? await scanApi({ projectRoot, registry, op }) : null);
  const usage = needsClient ? client : isClient(a) ? a.index : b.index;
  const useClient = usage?.direction === 'exposed' ? null : usage;
  const result = await op.step('Compare', async (detail) => {
    const d = diffIndexes(a.index, b.index, { client: useClient });
    detail(`${d.changes.length} change(s): ${d.summary.breaking} breaking, ${d.summary.potentially_breaking} potentially breaking`);
    return d;
  });
  for (const c of result.changes) c.migration = migrationFor(c);
  return { from: a.label, to: b.label, client_usage_considered: Boolean(useClient), ...result };
}

const CLS_LABEL = { breaking: '⛔ Breaking', potentially_breaking: '⚠️ Potentially breaking', non_breaking: '✅ Non-breaking', informational: 'ℹ️ Informational', unknown: '❓ Unknown' };

function changesTable(changes) {
  if (!changes.length) return '_None._';
  return ['| ID | Endpoint | Change | Before | After | Classification |', '|---|---|---|---|---|---|', ...changes.map((c) => `| ${c.id} | ${c.endpoint ? `\`${c.endpoint}\`` : ''} | ${c.kind.replace(/_/g, ' ')}${c.side ? ` (${c.side})` : ''}${c.field ? ` \`${c.field}\`` : ''} | ${c.before ?? ''} | ${c.after ?? ''} | ${CLS_LABEL[c.classification]} |`)].join('\n');
}

/** source, snapshot:3aa61017c40a-e91e4a91, backend/v2.yaml -> part of a folder name */
const sourceName = (spec) => (spec.startsWith('snapshot:') ? 'last-snapshot' : spec);

/**
 * What is compared, and where its report goes: one folder for each pair of sources. Asks before the comparison runs
 * when today's report is already there.
 */
async function prepareComparison(args, prefix) {
  const { projectRoot, from, to, flags = {} } = args;
  const pair = from && to ? [from, to] : from ? [from, 'source'] : await defaultSources({ projectRoot });
  const folder = slug(pair.map(sourceName).join(' to '), 'comparison');
  return { ...args, from: pair[0], to: pair[1], place: reportPlace({ projectRoot, folder, prefix, what: pair.join(' -> '), flags }) };
}

function reportPlace({ projectRoot, folder, prefix, what, flags }) {
  const dir = `${REPORTS}/${folder}`;
  const { stem } = chooseStem({ dir: path.join(projectRoot, dir), rel: dir, prefix, suffix: '-report.md', what, flags });
  return { base: `${dir}/${stem}`, stem, date: dayOf(stem), technical: `[${stem}.md](${stem}.md)` };
}

function writeReports(projectRoot, place, { json, md, human }, op) {
  const files = { json: `${place.base}.json`, markdown: `${place.base}.md`, human: `${place.base}-report.md` };
  writeJson(projectRoot, files.json, json, op);
  writeInside(projectRoot, files.markdown, md);
  writeInside(projectRoot, files.human, human);
  op.output(files.markdown);
  op.output(files.human);
  return files;
}

/** Which files and screens each change reaches. Null when this project is the API itself, not an app that calls it. */
async function impactOf(args, d) {
  const client = loadIndexOrNull(args.projectRoot) ?? (await scanApi(args));
  if (client.direction === 'exposed') return null;
  const graph = await args.op.step('Build dependency graph', async () => buildGraph(args));
  return analyzeImpact({ graph, client, changes: d.changes });
}

export async function diffCommand(given) {
  const args = await prepareComparison(given, 'API-DIFF');
  const d = await compare(args);
  const md = [`# API diff`, '', `**From:** ${d.from}  \n**To:** ${d.to}`, '', `Breaking ${d.summary.breaking} · Potentially breaking ${d.summary.potentially_breaking} · Non-breaking ${d.summary.non_breaking} · Informational ${d.summary.informational} · Unknown ${d.summary.unknown}`, '', `Endpoints added ${d.summary.endpoints_added}, removed ${d.summary.endpoints_removed}, modified ${d.summary.endpoints_modified}.${d.client_usage_considered ? ' Response compatibility considers the fields the app actually reads.' : ''}`, '', changesTable(d.changes), ''].join('\n');
  const human = changesReport({ title: 'API comparison', command: '/seneed:api diff', date: args.place.date, d, impact: await impactOf(args, d), technical: args.place.technical });
  return { ...d, reports: writeReports(args.projectRoot, args.place, { json: d, md, human }, args.op) };
}

export async function breakingCommand(given) {
  const args = await prepareComparison(given, 'API-BREAKING');
  const d = await compare(args);
  const relevant = d.changes.filter((c) => ['breaking', 'potentially_breaking', 'unknown'].includes(c.classification));
  const hints = d.changes.filter((c) => c.kind === 'possible_rename_hint');
  const md = [
    '# Breaking change analysis',
    '',
    `**From:** ${d.from}  \n**To:** ${d.to}`,
    '',
    relevant.length ? '' : 'No breaking or potentially breaking changes found.',
    ...relevant.map((c) => [`## ${c.id} · ${CLS_LABEL[c.classification]} · \`${c.endpoint ?? ''}\``, '', `- **Change:** ${c.kind.replace(/_/g, ' ')}${c.side ? ` (${c.side})` : ''}${c.field ? ` \`${c.field}\`` : ''}`, `- **Previous:** ${c.before ?? 'n/a'}`, `- **New:** ${c.after ?? 'n/a'}`, `- **Evidence:** ${c.evidence}`, c.models?.filter(Boolean).length ? `- **Affected models:** ${[...new Set(c.models.filter(Boolean))].join(', ')}` : '', c.feature ? `- **Affected feature:** ${c.feature}` : '', c.client_usage ? `- **Client usage:** ${c.client_usage}` : '', `- **Required action:** ${c.migration}`, ''].filter(Boolean).join('\n')),
    hints.length ? `## Possible renames (not assumed)\n\n${hints.map((h) => `- \`${h.endpoint}\`: ${h.evidence}`).join('\n')}\n` : '',
  ].join('\n');
  const human = changesReport({ title: 'Breaking API changes', command: '/seneed:api breaking', date: args.place.date, d, impact: await impactOf(args, d), technical: args.place.technical });
  return { from: d.from, to: d.to, summary: d.summary, breaking: relevant, rename_hints: hints, reports: writeReports(args.projectRoot, args.place, { json: { ...d, changes: relevant }, md, human }, args.op) };
}

export async function impactCommand(given) {
  const args = await prepareComparison(given, 'API-IMPACT');
  const d = await compare(args);
  const client = loadIndexOrNull(args.projectRoot) ?? (await scanApi(args));
  const graph = await args.op.step('Build dependency graph', async () => buildGraph(args));
  const results = analyzeImpact({ graph, client, changes: d.changes });
  const md = [
    '# API impact analysis',
    '',
    `**From:** ${d.from}  \n**To:** ${d.to}`,
    '',
    results.length ? '' : 'No breaking, potentially breaking or unknown changes to trace.',
    ...results.map((r) => [
      `## \`${r.endpoint}\``,
      '',
      `Changes: ${r.changes.join(', ')}${r.client_usage ? ` · Chain: ${impactChain(r)}` : ''}`,
      '',
      r.client_usage ? `**Features:** ${r.features.join(', ') || 'none mapped'} · **Models:** ${r.models.join(', ') || 'none'}` : r.note,
      '',
      r.confirmed?.length ? ['| Kind | File | Why |', '|---|---|---|', ...r.confirmed.map((x) => `| ${x.kind} | \`${x.file}\` | ${x.reason} (confirmed) |`)].join('\n') : '',
      r.inferred?.length ? `\nInferred (same feature, no import path found): ${r.inferred.map((x) => `\`${x.file}\``).join(', ')}` : '',
      r.client_usage && !r.tests?.length ? '\n⚠️ No tests reference this code path.' : '',
      '',
    ].join('\n')),
  ].join('\n');
  const human = changesReport({ title: 'What the API changes mean for the app', command: '/seneed:api impact', date: args.place.date, d, impact: client.direction === 'exposed' ? null : results, technical: args.place.technical });
  return { from: d.from, to: d.to, summary: d.summary, impact: results, reports: writeReports(args.projectRoot, args.place, { json: { diff: d, impact: results }, md, human }, args.op) };
}

export async function changelogCommand(given) {
  const { config } = loadConfig(fsReader(given.projectRoot));
  const target = resolveOutput({ projectRoot: given.projectRoot, config, kind: 'api', flags: given.flags }); // refuse a bad location before comparing
  const pair = given.from && given.to ? [given.from, given.to] : given.from ? [given.from, 'source'] : await defaultSources(given);
  const folder = `changelog/${slug(pair.map(sourceName).join(' to '), 'comparison')}`;
  const { stem, replaced } = chooseStem({ dir: target.abs(folder), rel: target.rel(folder), prefix: 'API-CHANGES', suffix: '.md', what: pair.join(' -> '), flags: given.flags ?? {} });
  const args = { ...given, from: pair[0], to: pair[1], flags: { ...given.flags, ...(replaced ? { overwrite: true } : {}) } };
  const d = await compare(args);
  const group = (kinds) => d.changes.filter((c) => kinds.includes(c.kind));
  const added = group(['endpoint_added']);
  const removed = group(['endpoint_removed']);
  const modifiedEps = [...new Set(d.changes.filter((c) => c.endpoint && !['endpoint_added', 'endpoint_removed'].includes(c.kind)).map((c) => c.endpoint))];
  const req = d.changes.filter((c) => c.side === 'request' || c.kind.startsWith('parameter'));
  const res = d.changes.filter((c) => c.side === 'response' || c.kind.startsWith('response'));
  const breaking = d.changes.filter((c) => c.classification === 'breaking' || c.classification === 'potentially_breaking');
  const features = [...new Set(d.changes.map((c) => c.feature).filter(Boolean))];
  const questions = d.changes.filter((c) => c.classification === 'unknown' || c.kind === 'possible_rename_hint');
  const md = [
    `# What's new in the API`,
    '',
    `**Previous version:** ${d.from}  \n**New version:** ${d.to}  \n**Generated:** ${nowIso()} by Seneed DevKit`,
    '',
    `> ## ${d.summary.breaking ? `⛔ ${d.summary.breaking} breaking change(s): update the app first` : d.summary.potentially_breaking ? `⚠️ ${d.summary.potentially_breaking} change(s) may break the app` : questions.length ? `⚠️ ${questions.length} open question(s)` : '✅ No breaking change was found'}`,
    '',
    '## Summary',
    '',
    `${added.length} endpoint(s) added, ${removed.length} removed, ${modifiedEps.length} modified. ${d.summary.breaking} breaking and ${d.summary.potentially_breaking} potentially breaking change(s).`,
    '',
    '## Added endpoints',
    '',
    added.length ? added.map((c) => `- \`${c.endpoint}\``).join('\n') : '_None._',
    '',
    '## Removed endpoints',
    '',
    removed.length ? removed.map((c) => `- \`${c.endpoint}\` (${CLS_LABEL[c.classification]})`).join('\n') : '_None._',
    '',
    '## Modified endpoints',
    '',
    modifiedEps.length ? modifiedEps.map((e) => `- \`${e}\``).join('\n') : '_None._',
    '',
    '## Request changes',
    '',
    changesTable(req),
    '',
    '## Response changes',
    '',
    changesTable(res),
    '',
    '## Breaking and potentially breaking changes',
    '',
    changesTable(breaking),
    '',
    '## Affected features',
    '',
    features.length ? features.map((f) => `- ${f}`).join('\n') : '_None mapped._',
    '',
    '## Required developer actions',
    '',
    breaking.length ? [...new Set(breaking.map((c) => `- \`${c.endpoint ?? ''}\`: ${c.migration}`))].join('\n') : '_None._',
    '',
    '## Migration recommendations',
    '',
    breaking.length ? '- Ship client changes that tolerate both versions (optional fields, default enum branches) before the backend deploys.\n- Run `/seneed:api impact` to list the files to update, and add tests for the changed responses.' : '- No migration needed.',
    '',
    '## Unresolved contract questions',
    '',
    questions.length ? questions.map((c) => `- \`${c.endpoint ?? ''}\` ${c.field ?? ''}: ${c.evidence}`).join('\n') : '_None._',
    '',
  ].join('\n');
  const names = [`${folder}/${stem}.md`, `${folder}/${stem}.json`];
  const out = apiOutput(args.projectRoot, config, args.flags, names);
  out.write(names[0], md, args.op);
  const json = { from: d.from, to: d.to, generated_at: nowIso(), summary: d.summary, added: added.map((c) => c.endpoint), removed: removed.map((c) => c.endpoint), modified: modifiedEps, request_changes: req, response_changes: res, breaking, affected_features: features, actions: breaking.map((c) => ({ endpoint: c.endpoint, action: c.migration })), questions };
  writeApi(out, names[1], json, args.op);
  if (out.custom) out.remember(names);
  return { from: d.from, to: d.to, summary: d.summary, files: [out.rel(names[0]), out.rel(names[1])] };
}

export function validateCommand({ projectRoot, file }) {
  const { config } = loadConfig(fsReader(projectRoot));
  const out = config.output.api;
  const targets = file ? [file] : [`${out}/openapi.json`, `${out}/postman_collection.json`, `${out}/postman_environment.json`, INDEX, ...loadContracts(projectRoot).contracts.map((c) => c.file)];
  const results = [];
  for (const rel of targets) {
    const abs = path.resolve(projectRoot, rel);
    if (!exists(abs)) {
      if (file) results.push({ file: rel, valid: false, errors: ['File not found.'] });
      continue;
    }
    let doc;
    try {
      const text = fs.readFileSync(abs, 'utf8');
      doc = /\.ya?ml$/i.test(abs) ? parseYaml(text, rel) : JSON.parse(text);
    } catch (e) {
      results.push({ file: rel, kind: null, valid: false, errors: [e.message] });
      continue;
    }
    const kind = detectKind(doc);
    const v = kind === 'openapi' || kind === 'swagger2' ? validateOpenApi(doc) : kind === 'postman' ? validatePostmanCollection(doc) : kind === 'postman_environment' ? validatePostmanEnvironment(doc) : kind === 'seneed_index' ? validateApiIndex(doc) : { valid: false, errors: ['Unrecognised document type.'], warnings: [] };
    results.push({ file: rel, kind, ...v });
  }
  if (!results.length) return { status: 'skipped', message: 'Nothing to validate yet. Run /seneed:api openapi, postman or scan first, or pass a file.', results };
  return { status: results.every((r) => r.valid) ? 'valid' : 'invalid', results };
}

// ---------------------------------------------------------------- the app against its backend
/** The API of a backend in this project, or in another folder such as ../backend. Only reads files. */
async function backendIndex({ projectRoot, registry, folder = null }) {
  const root = folder ? path.resolve(projectRoot, folder) : projectRoot;
  if (folder && !(exists(root) && fs.statSync(root).isDirectory())) throw err(`Folder not found: ${folder}`, 'E_ARGS');
  const index = await extract({ projectRoot: root, registry, ctx: makeProjectContext(root), features: folder ? [] : loadFeatures(projectRoot), direction: 'exposed' });
  if (!index.metadata.components.length) throw err(`${folder ? `No supported backend was found in ${folder}` : 'This project has no backend that Seneed can read'}. Supported: Node.js with NestJS, Express or Fastify. Name its folder (/seneed:api backend ../server), or export its OpenAPI file and use /seneed:api import.`, 'E_ARGS');
  return { index };
}

export async function backendCommand({ projectRoot, registry, op, folder, flags = {} }) {
  const place = reportPlace({ projectRoot, folder: `backend-${slug(folder ? path.basename(path.resolve(projectRoot, folder)) : 'of this project', 'server')}`, prefix: 'API-BACKEND', what: 'the app against this backend', flags });
  const { matchBackend, backendMarkdown } = await import('./backend.mjs');
  const server = await op.step('Read the backend', async (detail) => {
    const b = await backendIndex({ projectRoot, registry, folder });
    detail(`${b.index.endpoints.length} endpoint(s)`);
    return b.index;
  });
  const client = await scanApi({ projectRoot, registry, op });
  if (client.direction === 'exposed') throw err('This project is the backend. Run the command in the project of the app, and name the folder of this backend.', 'E_ARGS');
  if (!client.endpoints.length) return { status: 'skipped', message: 'No API calls were found in the app, so there is nothing to compare.' };
  const result = await op.step('Compare the app with the backend', async () => matchBackend(client, server));
  const label = folder ? path.basename(path.resolve(projectRoot, folder)) : server.metadata.components.join(', ');
  const notes = [...new Set([...server.metadata.notes, ...client.metadata.notes])];
  return { status: 'completed', backend: label, ...result, notes, reports: writeReports(projectRoot, place, { json: { backend: label, ...result }, md: backendMarkdown(label, result), human: backendReport({ label, date: place.date, r: result, notes, technical: place.technical }) }, op) };
}

export async function graphqlCommand({ projectRoot, registry, op }) {
  const { config } = loadConfig(fsReader(projectRoot));
  const { readGraphql, checkOperations } = await import('./graphql.mjs');
  await op.step('Refresh project index', async () => syncProject({ projectRoot, registry, config, op }));
  const features = (loadFeatures(projectRoot) ?? []).flatMap((f) => f.paths.map((p) => ({ p, id: f.id }))).sort((a, b) => b.p.length - a.p.length);
  const found = await op.step('Read GraphQL', async (detail) => {
    const g = readGraphql(makeProjectContext(projectRoot), (f) => features.find((x) => f.startsWith(`${x.p}/`))?.id ?? null);
    detail(`${g.operations.length} operation(s), ${g.schema ? 'with a' : 'no'} schema`);
    return g;
  });
  if (!found.operations.length && !found.schema) return { status: 'skipped', message: ['No GraphQL operations or schema were found in this project.', ...found.notes].join(' ') };
  const index = { schema_version: 1, generated_at: nowIso(), operations: found.operations.map(({ selection, at, ...o }) => o), schema: found.schema ? { files: found.schema.files, types: Object.keys(found.schema.types).length } : null, problems: found.schema ? checkOperations(found) : [], notes: [...found.notes, ...(found.schema ? [] : ['No schema was found, so the fields could not be checked. Add schema.graphql to the project.'])] };
  return { status: 'completed', ...index, file: writeJson(projectRoot, `${KNOWLEDGE_DIR}/index/graphql.json`, index, op) };
}

export { loadIndexOrNull };
