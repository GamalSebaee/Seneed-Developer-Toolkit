// Facts for documentation: everything a document says deterministically comes
// from here (project index, configuration, approved standards and knowledge,
// adapter facts, import graph, API index), with the source files it relies on.
import fs from 'node:fs';
import path from 'node:path';
import { makeProjectContext, detectComponents, primaryComponents } from '../../core/project/project.mjs';
import { loadConfig, loadStandards, fsReader } from '../../core/configuration/config.mjs';
import { readJson, exists, sha256 } from '../../core/utilities/fs.mjs';
import { matchAny } from '../../core/utilities/glob.mjs';
import { stripCLike } from '../../core/utilities/source.mjs';
import { KNOWLEDGE_DIR } from '../../core/utilities/toolkit.mjs';

const ROLE_ORDER = ['screen', 'view_controller', 'view', 'composable', 'widget', 'bloc', 'cubit', 'notifier', 'viewmodel', 'reducer', 'event', 'state', 'usecase', 'repository', 'datasource', 'api', 'service', 'dao', 'model', 'entity', 'coordinator', 'fragment', 'activity', 'adapter'];
const FLOW_ROLES = new Set(['screen', 'view_controller', 'view', 'activity', 'fragment', 'bloc', 'cubit', 'notifier', 'viewmodel', 'usecase', 'repository', 'datasource', 'api', 'service', 'dao']);

export function roleRank(r) {
  const i = ROLE_ORDER.indexOf(r);
  return i < 0 ? 99 : i;
}

/** Parses an approved knowledge markdown file into status + H2 sections. */
export function parseKnowledge(text) {
  if (text == null) return { provided: false, sections: {} };
  const notProvided = /Status: \*\*(not provided|proposed)\*\*/i.test(text);
  const sections = {};
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(/^##\s+(.+)$/);
    if (h) {
      current = h[1].trim().toLowerCase();
      sections[current] = [];
    } else if (current) sections[current].push(line);
  }
  const clean = Object.fromEntries(
    Object.entries(sections)
      .map(([k, v]) => [k, v.join('\n').trim()])
      .filter(([, v]) => v && !/^_?not documented yet\.?_?/i.test(v)),
  );
  return { provided: !notProvided && Object.keys(clean).length > 0, sections: clean };
}

export async function gatherFacts({ projectRoot, registry }) {
  const read = fsReader(projectRoot);
  const { config } = loadConfig(read);
  const ctx = makeProjectContext(projectRoot);
  const { components } = await detectComponents(registry, ctx);
  const techs = [...new Set(components.map((c) => c.technology))];
  const standards = loadStandards({ read, registry, technologies: techs, config });
  const idxPath = path.join(projectRoot, KNOWLEDGE_DIR, 'index', 'project.json');
  const index = exists(idxPath) ? readJson(idxPath) : { files: {}, technologies: [] };
  const featuresPath = path.join(projectRoot, KNOWLEDGE_DIR, 'index', 'features.json');
  const features = exists(featuresPath) ? readJson(featuresPath).features : [];
  const depsPath = path.join(projectRoot, KNOWLEDGE_DIR, 'index', 'dependencies.json');
  const dependencies = exists(depsPath) ? readJson(depsPath).dependencies : [];
  const apiPath = path.join(projectRoot, KNOWLEDGE_DIR, 'index', 'api.json');
  const api = exists(apiPath) ? readJson(apiPath) : null;

  const primaries = primaryComponents(components);
  const main = primaries[0] ?? components[0] ?? null;
  const platform = {};
  for (const c of components) {
    const r = await registry.invoke(c.technology, 'documentationFacts', ctx, c);
    if (r.status === 'ok') platform[`${c.technology}@${c.root}`] = { component: c, ...r.result };
  }

  const business = parseKnowledge(read(`${KNOWLEDGE_DIR}/context/business.md`));
  const architectureDoc = read(`${KNOWLEDGE_DIR}/context/architecture.md`);
  const featureKnowledge = {};
  for (const f of features) {
    const t = read(`${KNOWLEDGE_DIR}/context/features/${f.id}.md`);
    if (t != null) featureKnowledge[f.id] = { text: t, ...parseKnowledge(t) };
  }

  const generated = [...(config.review?.ignore ?? []), ...techs.flatMap((t) => registry.technology(t)?.descriptor.generated_files ?? [])];
  const files = index.files ?? {};

  return {
    projectRoot,
    registry,
    ctx,
    config,
    standards,
    standardsStatus: standards.projectStatus,
    components,
    main,
    techs,
    index,
    files,
    features,
    dependencies,
    api,
    platform,
    business,
    architectureApproved: architectureDoc != null && !/Status: \*\*proposed\*\*/.test(architectureDoc),
    featureKnowledge,
    generated,
  };
}

/** Files (with role/declarations from the index) that belong to a feature. */
export function featureFiles(facts, featureId) {
  return Object.entries(facts.files)
    .filter(([p, e]) => e.feature === featureId && !e.generated && !matchAny(facts.generated, p))
    .map(([p, e]) => ({ path: p, ...e }))
    .sort((a, b) => roleRank(a.role) - roleRank(b.role) || a.path.localeCompare(b.path));
}

/** Import edges between project files (resolved by adapters), cached per facts object. */
export function importGraph(facts) {
  if (facts._graph) return facts._graph;
  const edges = [];
  for (const [p, e] of Object.entries(facts.files)) {
    if (e.generated || !e.hash) continue;
    const tech = facts.registry.technology(e.technology);
    const comp = facts.components.find((c) => c.technology === e.technology && c.root === e.component);
    if (!tech?.adapter.extractImports || !comp) continue;
    const text = facts.ctx.read(p);
    if (text == null) continue;
    for (const imp of tech.adapter.extractImports(text, p, { component: comp, projectRoot: facts.projectRoot })) {
      if (!imp.external && facts.files[imp.target]) edges.push({ from: p, to: imp.target });
    }
  }
  edges.push(...typeEdges(facts));
  facts._graph = edges;
  return edges;
}

/**
 * Edges for languages where files see each other without importing a file (Kotlin, Java, Swift): a file that
 * names a type declared in exactly one other file uses that file.
 */
function typeEdges(facts) {
  const files = Object.entries(facts.files).filter(([, e]) => !e.generated && e.hash && facts.registry.technology(e.technology)?.adapter.linksByType);
  const declaredIn = new Map();
  for (const [p, e] of files) for (const d of e.declarations ?? []) if (d.kind !== 'extension') declaredIn.set(d.name, declaredIn.has(d.name) && declaredIn.get(d.name).path !== p ? { path: null } : { path: p, technology: e.technology });
  const out = [];
  for (const [p, e] of files) {
    const text = facts.ctx.read(p);
    if (text == null) continue;
    const seen = new Set();
    for (const m of stripCLike(text, { charLiterals: e.technology !== 'ios' }).matchAll(/(?<![\w@])[A-Z]\w*/g)) {
      const target = declaredIn.get(m[0]);
      if (!target?.path || target.path === p || target.technology !== e.technology || seen.has(target.path)) continue;
      seen.add(target.path);
      out.push({ from: p, to: target.path });
    }
  }
  return out;
}

/** Implementation edges: class X implements Y (e.g. RepositoryImpl -> Repository). */
export function implementsEdges(facts, list) {
  const byName = new Map();
  for (const f of list) for (const d of f.declarations ?? []) byName.set(d.name, f.path);
  const out = [];
  for (const f of list) {
    const tech = facts.registry.technology(f.technology);
    const text = facts.ctx.read(f.path);
    if (!text || !tech?.adapter.classifyFile) continue;
    for (const d of tech.adapter.classifyFile(text, f.path).declarations ?? []) {
      for (const i of d.implements ?? []) {
        const target = byName.get(i.replace(/<.*$/, ''));
        if (target && target !== f.path) out.push({ from: f.path, to: target, kind: 'implements' });
      }
    }
  }
  return out;
}

export function flowRolesOnly(list) {
  return list.filter((f) => FLOW_ROLES.has(f.role));
}

/** Fingerprint of a set of source files (index hashes/mtimes) for staleness detection. */
export function fingerprint(facts, sources) {
  const parts = [...new Set(sources)].sort().map((p) => {
    const e = facts.files[p];
    if (e) return `${p}:${e.hash ?? e.mtime ?? ''}`;
    try {
      return `${p}:${sha256(fs.readFileSync(path.join(facts.projectRoot, p), 'utf8')).slice(0, 12)}`;
    } catch {
      return `${p}:missing`;
    }
  });
  return sha256(parts.join('\n')).slice(0, 16);
}
