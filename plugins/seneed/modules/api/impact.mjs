// API impact analysis: from changed endpoints/models to the source files and
// features that depend on them.
//
//   endpoint -> client call site (data source / API client)
//            -> request/response models (and nested models)
//            -> every file that imports those files, transitively
//               (repository -> use case -> bloc/viewmodel -> screen -> feature, tests)
//
// "confirmed" = reached through real import chains or a direct reference to the
// model class; "inferred" = same feature, no import path found.
import path from 'node:path';
import { readJson, exists } from '../../core/utilities/fs.mjs';
import { makeProjectContext, detectComponents } from '../../core/project/project.mjs';
import { KNOWLEDGE_DIR } from '../../core/utilities/toolkit.mjs';

const LAYER_ORDER = ['model', 'entity', 'datasource', 'api', 'service', 'repository', 'usecase', 'bloc', 'cubit', 'notifier', 'viewmodel', 'event', 'state', 'screen', 'widget', 'view', 'view_controller', 'activity', 'fragment', 'test', 'other'];

export async function buildGraph({ projectRoot, registry }) {
  const idxPath = path.join(projectRoot, KNOWLEDGE_DIR, 'index', 'project.json');
  const index = exists(idxPath) ? readJson(idxPath) : { files: {} };
  const ctx = makeProjectContext(projectRoot);
  const { components } = await detectComponents(registry, ctx);
  const reverse = new Map();
  for (const [p, e] of Object.entries(index.files)) {
    if (e.generated) continue;
    const tech = registry.technology(e.technology);
    const comp = components.find((c) => c.technology === e.technology && c.root === e.component);
    if (!tech?.adapter.extractImports || !comp) continue;
    const text = ctx.read(p);
    if (text == null) continue;
    for (const imp of tech.adapter.extractImports(text, p, { component: comp, projectRoot })) {
      if (imp.external || !index.files[imp.target]) continue;
      if (!reverse.has(imp.target)) reverse.set(imp.target, new Set());
      reverse.get(imp.target).add(p);
    }
  }
  return { index, reverse, ctx };
}

function kindOf(p, e) {
  if (/(^|\/)(test|integration_test|androidTest|Tests?)\//.test(p)) return 'test';
  return e?.role ?? 'other';
}

/**
 * changes: diff changes (with endpoint/models) or null for "all endpoints in the index".
 * client: the app's normalized source index.
 */
export function analyzeImpact({ graph, client, changes }) {
  const { index, reverse, ctx } = graph;
  const targets = new Map();
  const keyOf = (s) => s.replace(/\{[^}]+\}/g, '{}').toLowerCase();
  const byEndpoint = new Map((client?.endpoints ?? []).map((e) => [`${e.method} ${keyOf(e.path)}`, e]));
  for (const c of changes ?? []) {
    if (!c.endpoint || c.classification === 'non_breaking' || c.classification === 'informational') continue;
    const [m, p] = c.endpoint.split(' ');
    const ce = byEndpoint.get(`${m} ${keyOf(p)}`);
    if (!targets.has(c.endpoint)) targets.set(c.endpoint, { endpoint: c.endpoint, client: ce ?? null, changes: [] });
    targets.get(c.endpoint).changes.push(c.id);
  }
  if (!changes) for (const e of client?.endpoints ?? []) targets.set(`${e.method} ${e.path}`, { endpoint: `${e.method} ${e.path}`, client: e, changes: [] });

  const results = [];
  for (const t of targets.values()) {
    const seeds = new Map();
    const ce = t.client;
    if (!ce) {
      results.push({ endpoint: t.endpoint, changes: t.changes, client_usage: false, note: 'The client source does not call this endpoint: no source impact found.', confirmed: [], inferred: [], features: [] });
      continue;
    }
    if (ce.source?.file) seeds.set(ce.source.file, `calls ${t.endpoint} (line ${ce.source.line ?? '?'})`);
    const modelNames = new Set();
    const addModel = (n) => {
      const b = n?.replace(/^List<(.+)>$/, '$1');
      if (!b || modelNames.has(b) || !client.models?.[b]) return;
      modelNames.add(b);
      for (const f of client.models[b].fields) addModel(f.ref);
    };
    addModel(ce.request_model);
    addModel(ce.response_model);
    for (const mn of modelNames) {
      const src = client.models[mn].source?.file;
      if (src) seeds.set(src, seeds.get(src) ?? `defines model ${mn}`);
    }
    // Direct references to the model classes (catches files that use a model without importing its file directly).
    const reach = new Map([...seeds.entries()].map(([f, why]) => [f, { file: f, via: null, reason: why, depth: 0 }]));
    const queue = [...seeds.keys()];
    while (queue.length) {
      const cur = queue.shift();
      for (const dep of reverse.get(cur) ?? []) {
        if (reach.has(dep)) continue;
        reach.set(dep, { file: dep, via: cur, reason: `imports ${cur}`, depth: reach.get(cur).depth + 1 });
        queue.push(dep);
      }
    }
    for (const [p, e] of Object.entries(index.files)) {
      if (reach.has(p) || e.generated || !e.hash) continue;
      const text = ctx.read(p);
      const hit = text && [...modelNames].find((mn) => new RegExp(`\\b${mn}\\b`).test(text));
      if (hit) reach.set(p, { file: p, via: null, reason: `references ${hit}`, depth: 1 });
    }
    const confirmed = [...reach.values()]
      .map((r) => ({ ...r, kind: kindOf(r.file, index.files[r.file]), feature: index.files[r.file]?.feature ?? null }))
      .sort((a, b) => LAYER_ORDER.indexOf(a.kind) - LAYER_ORDER.indexOf(b.kind) || a.depth - b.depth);
    const features = [...new Set(confirmed.map((r) => r.feature).filter(Boolean))];
    const inferred = Object.entries(index.files)
      .filter(([p, e]) => features.includes(e.feature) && !reach.has(p) && !e.generated && ['screen', 'bloc', 'cubit', 'viewmodel', 'notifier'].includes(e.role))
      .map(([p, e]) => ({ file: p, kind: kindOf(p, e), feature: e.feature, reason: 'same feature, no import path found' }));
    results.push({ endpoint: t.endpoint, changes: t.changes, client_usage: true, models: [...modelNames], confirmed, inferred, features, tests: confirmed.filter((r) => r.kind === 'test').map((r) => r.file) });
  }
  return results;
}

export function impactChain(r) {
  const order = ['model', 'datasource', 'api', 'repository', 'usecase', 'bloc', 'cubit', 'notifier', 'viewmodel', 'screen'];
  const present = order.filter((k) => r.confirmed?.some((x) => x.kind === k));
  return ['endpoint', ...present, ...(r.features?.length ? ['feature'] : [])].join(' → ');
}
