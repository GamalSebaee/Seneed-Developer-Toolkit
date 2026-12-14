// /seneed:scan and /seneed:sync: generated project indexes in .seneed/index.
// Indexes are generated data (never approved knowledge) and carry the metadata
// needed to detect staleness: source commit, working-tree fingerprint,
// configuration fingerprint, toolkit and adapter versions.
import fs from 'node:fs';
import path from 'node:path';
import { makeProjectContext, detectComponents, componentFor, gitFacts } from '../../core/project/project.mjs';
import { sha256, writeInside, readJson, exists } from '../../core/utilities/fs.mjs';
import { toolkitVersion, nowIso, KNOWLEDGE_DIR, CONFIG_SCHEMA_VERSION } from '../../core/utilities/toolkit.mjs';
import { runGit, repoRoot } from '../../core/git/git.mjs';
import { matchAny } from '../../core/utilities/glob.mjs';
import { validate } from '../../core/validation/schemas.mjs';

const INDEX = `${KNOWLEDGE_DIR}/index`;
const INCREMENTAL_LIMIT = 0.3;

function configFingerprint(root) {
  const p = path.join(root, KNOWLEDGE_DIR, 'config.yaml');
  const s = path.join(root, KNOWLEDGE_DIR, 'standards.yaml');
  const parts = [exists(p) ? fs.readFileSync(p, 'utf8') : '', exists(s) ? fs.readFileSync(s, 'utf8') : ''];
  return sha256(parts.join('\n--\n')).slice(0, 16);
}

function workingTreeFingerprint(root) {
  const g = repoRoot(root);
  if (!g) return null;
  const out = runGit(g, ['status', '--porcelain', '--untracked-files=all'], { allowFail: true });
  return out == null ? null : sha256(out).slice(0, 16);
}

function adapterVersions(registry) {
  return Object.fromEntries([...registry.technologies.values()].map((t) => [t.id, t.version]));
}

function generatedGlobs(registry, config) {
  const g = [...(config.review?.ignore ?? [])];
  for (const t of registry.technologies.values()) g.push(...(t.descriptor.generated_files ?? []));
  return g;
}

function fileEntry(ctx, registry, comps, rel, ignore) {
  const comp = componentFor(registry, comps, rel);
  if (!comp) return null;
  let st;
  try {
    st = fs.statSync(path.join(ctx.projectRoot, rel));
  } catch {
    return null;
  }
  const entry = { technology: comp.technology, component: comp.root, size: st.size, mtime: Math.floor(st.mtimeMs), generated: matchAny(ignore, rel) };
  const tech = registry.technology(comp.technology);
  if (!entry.generated && typeof tech.adapter.classifyFile === 'function' && (tech.descriptor.source_extensions ?? []).some((e) => rel.endsWith(e))) {
    const text = ctx.read(rel);
    if (text != null) {
      entry.hash = sha256(text).slice(0, 16);
      const c = tech.adapter.classifyFile(text, rel);
      entry.role = c.primary_role;
      entry.declarations = c.declarations.filter((d) => !d.name.startsWith('_')).map((d) => ({ name: d.name, kind: d.kind, role: d.role, line: d.line }));
    }
  }
  return entry;
}

function assignFeatures(files, features) {
  const sorted = features.flatMap((f) => f.paths.map((p) => ({ p, id: f.id }))).sort((a, b) => b.p.length - a.p.length);
  for (const [rel, e] of Object.entries(files)) {
    const hit = sorted.find((x) => rel === x.p || rel.startsWith(x.p + '/'));
    e.feature = hit?.id ?? null;
  }
}

async function analyzeComponents(registry, ctx, components) {
  const technologies = [];
  const features = [];
  const dependencies = [];
  const warnings = [];
  for (const comp of components) {
    const entry = { technology: comp.technology, root: comp.root, role: comp.role, name: comp.name ?? null, host_of: comp.host_of ?? null, evidence: comp.evidence ?? [] };
    for (const [key, method] of [
      ['structure', 'scanStructure'],
      ['architecture', 'detectArchitecture'],
    ]) {
      const r = await registry.invoke(comp.technology, method, ctx, comp);
      entry[key] = r.status === 'ok' ? r.result : { status: r.status, reason: r.reason };
    }
    technologies.push(entry);
    const d = await registry.invoke(comp.technology, 'detectDependencies', ctx, comp);
    dependencies.push({ technology: comp.technology, root: comp.root, ...(d.status === 'ok' ? d.result : { status: d.status, reason: d.reason }) });
    if (comp.role !== 'embedded_host') {
      const f = await registry.invoke(comp.technology, 'identifyFeatures', ctx, comp);
      if (f.status === 'ok') features.push(...f.result);
      else warnings.push(f.reason);
    }
  }
  return { technologies, features, dependencies, warnings };
}

function summarizeFeatures(features, files) {
  return features.map((f) => {
    const own = Object.entries(files).filter(([, e]) => e.feature === f.id);
    const roles = {};
    for (const [, e] of own) if (e.role) roles[e.role] = (roles[e.role] ?? 0) + 1;
    return { ...f, files: own.length, roles };
  });
}

function writeIndexes(root, data) {
  const out = [];
  const w = (name, obj) => {
    const rel = `${INDEX}/${name}`;
    writeInside(root, rel, JSON.stringify(obj, null, 2) + '\n');
    out.push(rel);
  };
  w('project.json', data.project);
  w('features.json', { schema_version: 1, metadata: data.project.metadata, features: data.features });
  w('components.json', { schema_version: 1, metadata: data.project.metadata, components: data.components });
  w('dependencies.json', { schema_version: 1, metadata: data.project.metadata, dependencies: data.dependencies });
  return out;
}

function componentsList(files) {
  const out = [];
  for (const [rel, e] of Object.entries(files)) {
    for (const d of e.declarations ?? []) out.push({ file: rel, technology: e.technology, feature: e.feature, ...d });
  }
  return out;
}

/** Full scan. Returns { outputs, summary, warnings }. */
export async function scanProject({ projectRoot, registry, config, op, mode = 'full', reason = null }) {
  const ctx = makeProjectContext(projectRoot);
  if (ctx.truncated) op?.warn('The project has more files than the scan limit; the index is partial.');
  const { components, warnings } = await detectComponents(registry, ctx);
  warnings.forEach((w) => op?.warn(w));
  if (!components.length) return { status: 'skipped', reason: 'No supported technology was detected in this project.', outputs: [] };

  const ignore = generatedGlobs(registry, config);
  const analysis = await analyzeComponents(registry, ctx, components);
  analysis.warnings.forEach((w) => op?.warn(w));
  const files = {};
  for (const rel of ctx.files) {
    const e = fileEntry(ctx, registry, components, rel, ignore);
    if (e) files[rel] = e;
  }
  assignFeatures(files, analysis.features);
  const git = gitFacts(projectRoot);
  const project = {
    schema_version: 1,
    metadata: {
      generated_at: nowIso(),
      toolkit_version: toolkitVersion(),
      config_schema_version: CONFIG_SCHEMA_VERSION,
      config_fingerprint: configFingerprint(projectRoot),
      adapter_versions: adapterVersions(registry),
      source_commit: git.head ?? null,
      working_tree_fingerprint: workingTreeFingerprint(projectRoot),
      mode,
      ...(reason ? { mode_reason: reason } : {}),
    },
    project: { name: config.project?.name ?? path.basename(path.resolve(projectRoot)), domain: config.project?.domain ?? null, git: { default_branch: git.default_branch ?? null, current_branch: git.current_branch ?? null } },
    technologies: analysis.technologies,
    files,
  };
  const { valid, errors } = validate('projectIndex', project);
  if (!valid) throw new Error(`Generated project index is invalid: ${errors.join('; ')}`);
  const features = summarizeFeatures(analysis.features, files);
  const outputs = writeIndexes(projectRoot, { project, features, components: componentsList(files), dependencies: analysis.dependencies });
  outputs.forEach((o) => op?.output(o));
  return {
    status: 'completed',
    outputs,
    summary: {
      mode,
      technologies: analysis.technologies.map((t) => `${t.technology}${t.role === 'embedded_host' ? ' (embedded host)' : ''} @ ${t.root}`),
      features: features.map((f) => `${f.id} (${f.files} files)`),
      indexed_files: Object.keys(files).length,
      source_commit: project.metadata.source_commit,
    },
    limitations: ['navigation.json and api.json are not generated yet (navigation mapping and API extraction are later roadmap phases).'],
  };
}

/** Checks whether the existing index is stale. */
export function indexStatus({ projectRoot, registry }) {
  const p = path.join(projectRoot, INDEX, 'project.json');
  if (!exists(p)) return { state: 'missing', reasons: ['No index yet. Run /seneed:scan.'] };
  let idx;
  try {
    idx = readJson(p);
  } catch {
    return { state: 'invalid', reasons: ['project.json cannot be parsed.'] };
  }
  const m = idx.metadata ?? {};
  const reasons = [];
  if (m.toolkit_version !== toolkitVersion()) reasons.push(`toolkit version changed (${m.toolkit_version} -> ${toolkitVersion()})`);
  const av = adapterVersions(registry);
  for (const [k, v] of Object.entries(av)) if (m.adapter_versions?.[k] && m.adapter_versions[k] !== v) reasons.push(`${k} adapter version changed`);
  if (m.config_fingerprint !== configFingerprint(projectRoot)) reasons.push('configuration or standards changed');
  const fullRequired = reasons.length > 0;
  const git = gitFacts(projectRoot);
  const wt = workingTreeFingerprint(projectRoot);
  const sourceChanged = (git.head && git.head !== m.source_commit) || (wt && wt !== m.working_tree_fingerprint);
  if (sourceChanged) reasons.push('source changed since the last analysis');
  return { state: reasons.length ? 'stale' : 'fresh', full_required: fullRequired, reasons, index: idx };
}

/**
 * Incremental sync: re-analyzes only files whose size/mtime/hash changed.
 * Falls back to a full scan when versions/config changed or too much changed.
 */
export async function syncProject({ projectRoot, registry, config, op }) {
  const status = indexStatus({ projectRoot, registry });
  if (status.state === 'missing' || status.state === 'invalid' || status.full_required) {
    const reason = status.state === 'missing' || status.state === 'invalid' ? status.reasons[0] : `full scan required: ${status.reasons.join('; ')}`;
    op?.warn(reason);
    return scanProject({ projectRoot, registry, config, op, mode: 'full', reason });
  }
  if (status.state === 'fresh') return { status: 'completed', outputs: [], summary: { mode: 'none', message: 'Index is already up to date.' } };

  const prev = status.index;
  const ctx = makeProjectContext(projectRoot);
  const { components } = await detectComponents(registry, ctx);
  const prevRoots = prev.technologies.map((t) => `${t.technology}@${t.root}`).sort().join(',');
  const nowRoots = components.map((c) => `${c.technology}@${c.root}`).sort().join(',');
  if (prevRoots !== nowRoots) return scanProject({ projectRoot, registry, config, op, mode: 'full', reason: 'project components changed' });

  const ignore = generatedGlobs(registry, config);
  const files = {};
  const changed = [];
  const current = new Set(ctx.files);
  for (const rel of ctx.files) {
    const old = prev.files?.[rel];
    let st;
    try {
      st = fs.statSync(path.join(projectRoot, rel));
    } catch {
      continue;
    }
    if (old && old.size === st.size && old.mtime === Math.floor(st.mtimeMs)) {
      files[rel] = old;
      continue;
    }
    const e = fileEntry(ctx, registry, components, rel, ignore);
    if (!e) continue;
    if (!(old && old.hash && e.hash === old.hash)) changed.push(rel);
    files[rel] = e;
  }
  const removed = Object.keys(prev.files ?? {}).filter((f) => !current.has(f));
  const total = Object.keys(files).length || 1;
  if ((changed.length + removed.length) / total > INCREMENTAL_LIMIT) {
    return scanProject({ projectRoot, registry, config, op, mode: 'full', reason: `${changed.length + removed.length} of ${total} files changed (incremental limit ${INCREMENTAL_LIMIT * 100}%)` });
  }
  const analysis = await analyzeComponents(registry, ctx, components);
  assignFeatures(files, analysis.features);
  const git = gitFacts(projectRoot);
  const project = {
    ...prev,
    metadata: { ...prev.metadata, generated_at: nowIso(), source_commit: git.head ?? null, working_tree_fingerprint: workingTreeFingerprint(projectRoot), mode: 'incremental' },
    technologies: analysis.technologies,
    files,
  };
  const features = summarizeFeatures(analysis.features, files);
  const outputs = writeIndexes(projectRoot, { project, features, components: componentsList(files), dependencies: analysis.dependencies });
  outputs.forEach((o) => op?.output(o));
  const affected = [...new Set([...changed, ...removed].map((f) => files[f]?.feature ?? prev.files?.[f]?.feature).filter(Boolean))];
  return { status: 'completed', outputs, summary: { mode: 'incremental', changed_files: changed, removed_files: removed, affected_features: affected, source_commit: project.metadata.source_commit } };
}

export function loadFeatures(projectRoot) {
  const p = path.join(projectRoot, INDEX, 'features.json');
  if (!exists(p)) return null;
  try {
    return readJson(p).features ?? [];
  } catch {
    return null;
  }
}
