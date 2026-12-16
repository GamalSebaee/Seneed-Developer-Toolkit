// Configuration and standards loading with deterministic precedence:
//
//   1. toolkit defaults            (this file)
//   2. engineering pack defaults   (<pack>/<technology>/defaults/standards.yaml)
//   3. team / organization         (config.organization.standards; may mark rules mandatory)
//   4. project standards           (.seneed/standards.yaml, only once approved)
//   5. approved exceptions         (standards.exceptions, path-scoped)
//
// Later layers override earlier ones, except that a rule marked mandatory by a
// rule definition or the organization layer cannot be disabled by the project,
// and exceptions to mandatory rules need an explicit `approved_by`.
import path from 'node:path';
import fs from 'node:fs';
import { parseYaml, readYamlIfExists } from '../utilities/fs.mjs';
import { validate } from '../validation/schemas.mjs';
import { KNOWLEDGE_DIR } from '../utilities/toolkit.mjs';
import { matchAny } from '../utilities/glob.mjs';

export const DEFAULT_CONFIG = {
  schema_version: 1,
  git: { base_branch: 'main', remote: 'origin' },
  review: {
    default_scope: 'local',
    minimum_severity: 'low',
    checks: {
      naming: true,
      formatting: true,
      structure: true,
      architecture: true,
      business: true,
      security: true,
      performance: true,
      api: true,
      tests: true,
      accessibility: true,
      localization: true,
      static_analysis: true,
    },
    ignore: [],
    max_files: 400,
    tools: { static_analysis: true, tests: false },
  },
  output: { docs: 'docs', api: 'docs/api', ui: 'docs/ui', plans: 'docs/plans', tests: 'docs/tests', release: 'docs/release' },
  documentation: { format: 'markdown' },
  api: { openapi_version: '3.0.3', default_environment: 'development', allow_production_testing: false },
  packs: { external: [] },
};

/** Where the output folders lived before the `output` section. Still read, and followed by `config set`. */
export const LEGACY_OUTPUT_KEYS = { 'documentation.output': 'output.docs', 'api.output': 'output.api' };

/** Merges a project's settings over the defaults. A folder in `output` wins over its old key. */
function effectiveConfig(raw) {
  const config = structuredClone(deepMerge(DEFAULT_CONFIG, raw));
  for (const [legacy, key] of Object.entries(LEGACY_OUTPUT_KEYS)) {
    const old = getPath(raw, legacy);
    if (getPath(raw, key) === undefined && typeof old === 'string') setPath(config, key, old);
    setPath(config, legacy, getPath(config, key));
  }
  return config;
}

export function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Deep merge: objects merge recursively, arrays and scalars replace. */
export function deepMerge(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) return override === undefined ? base : override;
  const out = { ...base };
  for (const [k, v] of Object.entries(override)) {
    out[k] = isPlainObject(v) && isPlainObject(base[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
}

export function getPath(obj, dotted) {
  return String(dotted)
    .split('.')
    .reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function setPath(obj, dotted, value) {
  const keys = String(dotted).split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) {
    if (!isPlainObject(o[k])) o[k] = {};
    o = o[k];
  }
  o[keys.at(-1)] = value;
  return obj;
}

/** A reader returns file text for a project-relative path, or null. Lets config load from a git revision. */
export function fsReader(root) {
  return (rel) => {
    try {
      return fs.readFileSync(path.join(root, rel), 'utf8');
    } catch {
      return null;
    }
  };
}

export const CONFIG_PATH = `${KNOWLEDGE_DIR}/config.yaml`;
export const STANDARDS_PATH = `${KNOWLEDGE_DIR}/standards.yaml`;

/**
 * Loads and validates .seneed/config.yaml. Returns
 * { found, config (effective, with defaults), raw, errors }.
 */
export function loadConfig(read) {
  const text = read(CONFIG_PATH);
  if (text == null) return { found: false, config: effectiveConfig({}), raw: null, errors: [] };
  let raw;
  try {
    raw = parseYaml(text, CONFIG_PATH) ?? {};
  } catch (e) {
    return { found: true, config: effectiveConfig({}), raw: null, errors: [e.message] };
  }
  const { valid, errors } = validate('config', raw);
  return { found: true, config: effectiveConfig(raw), raw, errors: valid ? [] : errors.map((e) => `${CONFIG_PATH}: ${e}`) };
}

export function loadStandardsDoc(read, rel) {
  const text = read(rel);
  if (text == null) return { found: false, doc: null, errors: [] };
  let doc;
  try {
    doc = parseYaml(text, rel) ?? {};
  } catch (e) {
    return { found: true, doc: null, errors: [e.message] };
  }
  const { valid, errors } = validate('standards', doc);
  return { found: true, doc: valid ? doc : null, errors: valid ? [] : errors.map((e) => `${rel}: ${e}`) };
}

/**
 * Builds the layered standards model for a project.
 * `registry` provides pack defaults; `read` reads project files (possibly from a trusted revision).
 */
export function loadStandards({ read, registry, technologies, config, root = null }) {
  const warnings = [];
  const errors = [];
  const layers = [];

  for (const t of technologies) {
    const tech = registry.technology(t);
    if (tech?.defaultStandardsPath) {
      const doc = readYamlIfExists(tech.defaultStandardsPath);
      const { valid, errors: ve } = validate('standards', doc);
      if (!valid) errors.push(`${tech.name} pack default standards are invalid: ${ve.join('; ')}`);
      else layers.push({ name: `pack:${t}`, technology: t, doc });
    }
  }

  const orgPath = config?.organization?.standards;
  if (orgPath) {
    let orgRead = read;
    let rel = orgPath;
    if (path.isAbsolute(orgPath)) {
      orgRead = (p) => {
        try {
          return fs.readFileSync(p, 'utf8');
        } catch {
          return null;
        }
      };
      rel = orgPath;
    }
    const org = loadStandardsDoc(orgRead, rel);
    if (!org.found) warnings.push(`Organization standards file not found: ${orgPath}`);
    errors.push(...org.errors);
    if (org.doc) layers.push({ name: 'organization', doc: org.doc });
  }

  const proj = loadStandardsDoc(read, STANDARDS_PATH);
  errors.push(...proj.errors);
  let projectStatus = proj.found ? proj.doc?.approval?.status ?? 'proposed' : 'missing';
  if (proj.doc && projectStatus === 'approved') layers.push({ name: 'project', doc: proj.doc });
  if (projectStatus === 'proposed') {
    warnings.push('Project standards in .seneed/standards.yaml are proposed but not approved; only toolkit and pack defaults were applied. Review them, then run /seneed:config approve.');
  }
  if (projectStatus === 'missing') {
    warnings.push('No .seneed/standards.yaml found; only toolkit and pack defaults were applied. Run /seneed:init.');
  }

  return new Standards(layers, { warnings, errors, projectStatus, projectDoc: proj.doc, root });
}

const SECTIONS = ['naming', 'structure', 'architecture'];

export class Standards {
  constructor(layers, meta) {
    this.layers = layers;
    this.warnings = meta.warnings;
    this.errors = meta.errors;
    this.projectStatus = meta.projectStatus;
    this.projectDoc = meta.projectDoc;
  }

  /** Effective standards sections for one technology (common sections + technology overrides, per layer). */
  forTechnology(tech) {
    let eff = {};
    for (const layer of this.layers) {
      if (layer.technology && layer.technology !== tech) continue;
      const d = layer.doc;
      for (const s of SECTIONS) if (d[s]) eff[s] = deepMerge(eff[s] ?? {}, d[s]);
      const t = d.technologies?.[tech];
      if (t) for (const s of SECTIONS) if (t[s]) eff[s] = deepMerge(eff[s] ?? {}, t[s]);
    }
    return eff;
  }

  /** Resolves a rule's effective state: { enabled, severity, options, mandatory, notes }. */
  resolveRule(rule) {
    let enabled = true;
    let severity = rule.severity;
    let options = { ...(rule.configuration ?? {}) };
    let mandatory = Boolean(rule.mandatory);
    const notes = [];
    for (const layer of this.layers) {
      if (layer.technology && rule.technology && layer.technology !== rule.technology) continue;
      const o = layer.doc.rules?.[rule.id];
      if (!o) continue;
      if (layer.name === 'organization' && o.mandatory) mandatory = true;
      if (o.enabled === false && mandatory && layer.name === 'project') {
        notes.push(`Project standards try to disable mandatory rule ${rule.id}; the rule stays enabled.`);
      } else if (o.enabled !== undefined) enabled = o.enabled;
      if (o.severity) severity = o.severity;
      if (o.options) options = deepMerge(options, o.options);
    }
    return { enabled, severity, options, mandatory, notes };
  }

  /** Returns the approved exception covering (rule, file), or null. */
  exceptionFor(rule, relPath, mandatory) {
    for (const layer of this.layers) {
      for (const ex of layer.doc.exceptions ?? []) {
        if (ex.rule !== rule.id) continue;
        if (!matchAny(ex.paths, relPath)) continue;
        if (mandatory && !ex.approved_by) continue;
        return { ...ex, layer: layer.name };
      }
    }
    return null;
  }
}
