// Capability registry: discovers engineering packs, validates their manifests,
// loads technology adapters and rules, and resolves capabilities through the
// adapter interface. The core never imports a technology adapter directly.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PLUGIN_ROOT, toolkitVersion } from '../utilities/toolkit.mjs';
import { readYaml, exists, isDir, listDirs } from '../utilities/fs.mjs';
import { validate } from '../validation/schemas.mjs';
import { ADAPTER_METHODS, CAPABILITY_METHODS } from './adapter-interface.mjs';

export const BUILTIN_PACKS_DIR = path.join(PLUGIN_ROOT, 'packs');

function compareVersions(a, b) {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  }
  return 0;
}

function loadRuleFiles(dir, origin) {
  const rules = [];
  const errors = [];
  if (!dir || !isDir(dir)) return { rules, errors };
  for (const f of fs.readdirSync(dir).filter((x) => /\.ya?ml$/.test(x)).sort()) {
    const file = path.join(dir, f);
    let doc;
    try {
      doc = readYaml(file);
    } catch (e) {
      errors.push(`${origin}: ${e.message}`);
      continue;
    }
    const list = Array.isArray(doc?.rules) ? doc.rules : [doc];
    for (const rule of list) {
      const { valid, errors: ve } = validate('rule', rule);
      if (!valid) {
        errors.push(`${origin}/${f}: rule ${rule?.id ?? '(no id)'} is invalid: ${ve.join('; ')}`);
        continue;
      }
      rules.push({ ...rule, mandatory: rule.mandatory ?? false, origin: `${origin}/${f}` });
    }
  }
  return { rules, errors };
}

export class Registry {
  constructor() {
    this.packs = [];
    this.technologies = new Map();
    this.rules = new Map();
    this.checkers = new Map();
    this.errors = [];
    this.warnings = [];
  }

  /** Registers a deterministic checker implementation (core built-ins or pack-provided). */
  registerChecker(type, checker, origin) {
    if (this.checkers.has(type)) {
      this.errors.push(`Checker "${type}" from ${origin} conflicts with an existing checker; ignored.`);
      return;
    }
    if (typeof checker?.run !== 'function') {
      this.errors.push(`Checker "${type}" from ${origin} has no run() function; ignored.`);
      return;
    }
    this.checkers.set(type, { ...checker, type, origin });
  }

  addRules(rules) {
    for (const r of rules) {
      if (this.rules.has(r.id)) {
        this.errors.push(`Duplicate rule id ${r.id} in ${r.origin} (already defined in ${this.rules.get(r.id).origin}); ignored.`);
        continue;
      }
      this.rules.set(r.id, r);
    }
  }

  /** Loads one pack directory. Invalid packs are reported in `errors` and skipped. */
  async loadPack(packDir, { external = false } = {}) {
    const manifestPath = path.join(packDir, 'pack.yaml');
    const label = external ? packDir : path.relative(PLUGIN_ROOT, packDir).replace(/\\/g, '/');
    if (!exists(manifestPath)) {
      this.errors.push(`${label}: missing pack.yaml`);
      return null;
    }
    let manifest;
    try {
      manifest = readYaml(manifestPath);
    } catch (e) {
      this.errors.push(`${label}: ${e.message}`);
      return null;
    }
    const { valid, errors } = validate('pack', manifest);
    if (!valid) {
      this.errors.push(`${label}/pack.yaml is invalid: ${errors.join('; ')}`);
      return null;
    }
    if (this.packs.some((p) => p.id === manifest.id)) {
      this.errors.push(`${label}: pack id "${manifest.id}" is already registered; ignored.`);
      return null;
    }
    if (manifest.requires_toolkit && compareVersions(toolkitVersion(), manifest.requires_toolkit) < 0) {
      this.errors.push(`${label}: requires toolkit ${manifest.requires_toolkit}, current is ${toolkitVersion()}; ignored.`);
      return null;
    }
    const pack = {
      id: manifest.id,
      name: manifest.name,
      version: manifest.version,
      domain: manifest.domain ?? manifest.id,
      description: manifest.description,
      capabilities: manifest.capabilities,
      dir: packDir,
      external,
      technologies: [],
    };

    if (manifest.shared_rules) {
      const { rules, errors: re } = loadRuleFiles(path.join(packDir, manifest.shared_rules), `${label}/${manifest.shared_rules}`);
      this.errors.push(...re);
      this.addRules(rules.map((r) => ({ ...r, pack: pack.id, domain: pack.domain })));
    }

    for (const techId of manifest.technologies) {
      const tech = await this.#loadTechnology(pack, techId, label);
      if (tech) pack.technologies.push(tech.id);
    }
    this.packs.push(pack);
    return pack;
  }

  async #loadTechnology(pack, techId, label) {
    const techDir = path.join(pack.dir, techId);
    const descPath = path.join(techDir, 'technology.yaml');
    if (!exists(descPath)) {
      this.errors.push(`${label}/${techId}: missing technology.yaml`);
      return null;
    }
    let desc;
    try {
      desc = readYaml(descPath);
    } catch (e) {
      this.errors.push(`${label}/${techId}: ${e.message}`);
      return null;
    }
    const { valid, errors } = validate('technology', desc);
    if (!valid) {
      this.errors.push(`${label}/${techId}/technology.yaml is invalid: ${errors.join('; ')}`);
      return null;
    }
    if (desc.id !== techId) {
      this.errors.push(`${label}/${techId}: technology id "${desc.id}" does not match its directory.`);
      return null;
    }
    if (this.technologies.has(techId)) {
      this.errors.push(`${label}/${techId}: technology "${techId}" is already registered by pack ${this.technologies.get(techId).pack}; ignored.`);
      return null;
    }
    for (const s of desc.review_specialists ?? []) {
      const shared = s.agent.match(/^seneed:([\w-]+)$/)?.[1];
      let problem = shared
        ? fs.existsSync(path.join(PLUGIN_ROOT, 'agents', `${shared}.md`)) ? null : `${s.agent} does not exist`
        : (desc.agents ?? []).indexOf(s.agent) > 0 ? null : `${s.agent} must be in agents, after the first one`;
      try {
        s.changed_code.forEach((x) => new RegExp(x));
      } catch (e) {
        problem = e.message;
      }
      if (problem) {
        this.errors.push(`${label}/${techId}: review_specialists "${s.id}": ${problem}`);
        return null;
      }
    }
    let adapter;
    try {
      const mod = await import(pathToFileURL(path.join(techDir, desc.adapter)).href);
      adapter = mod.default ?? mod.adapter;
    } catch (e) {
      this.errors.push(`${label}/${techId}: failed to load adapter ${desc.adapter}: ${e.message}`);
      return null;
    }
    const problems = checkAdapter(adapter, desc);
    if (problems.length) {
      this.errors.push(`${label}/${techId}: adapter does not satisfy the interface: ${problems.join('; ')}`);
      return null;
    }
    const tech = {
      id: techId,
      name: desc.name,
      pack: pack.id,
      domain: pack.domain,
      dir: techDir,
      descriptor: desc,
      adapter,
      version: adapter.version,
      agents: (desc.agents ?? []).map((a) => path.join(techDir, a)),
      workflows: (desc.workflows ?? []).map((w) => path.join(techDir, w)),
      defaultStandardsPath: desc.defaults ? path.join(techDir, desc.defaults) : null,
    };
    if (desc.rules) {
      const { rules, errors: re } = loadRuleFiles(path.join(techDir, desc.rules), `${label}/${techId}/${desc.rules}`);
      this.errors.push(...re);
      this.addRules(rules.map((r) => ({ ...r, pack: pack.id, domain: pack.domain, technology: techId })));
    }
    for (const [type, checker] of Object.entries(adapter.checkers ?? {})) {
      this.registerChecker(type, checker, `${label}/${techId}`);
    }
    this.technologies.set(techId, tech);
    return tech;
  }

  technology(id) {
    return this.technologies.get(id) ?? null;
  }

  pack(id) {
    return this.packs.find((p) => p.id === id) ?? null;
  }

  /** Capability status for a technology: supported | partial | planned | unsupported. */
  capabilityStatus(techId, capability) {
    const tech = this.technology(techId);
    if (!tech) return 'unsupported';
    return tech.descriptor.capabilities[capability] ?? 'unsupported';
  }

  /**
   * Invokes an adapter method through the registry. Returns
   * { status: 'ok', result } or { status: 'unsupported' | 'error', reason }.
   */
  async invoke(techId, method, ...args) {
    const tech = this.technology(techId);
    if (!tech) return { status: 'unsupported', reason: `No registered adapter for technology "${techId}".` };
    const capability = CAPABILITY_METHODS[method];
    if (capability) {
      const st = this.capabilityStatus(techId, capability);
      if (st !== 'supported' && st !== 'partial') {
        return { status: 'unsupported', reason: `${tech.name} adapter: capability "${capability}" is ${st}.` };
      }
    }
    if (typeof tech.adapter[method] !== 'function') {
      return { status: 'unsupported', reason: `${tech.name} adapter does not implement ${method}.` };
    }
    try {
      return { status: 'ok', result: await tech.adapter[method](...args) };
    } catch (e) {
      return { status: 'error', reason: `${tech.name} adapter ${method} failed: ${e.message}` };
    }
  }

  /** Rules applicable to a set of technologies (common + pack-shared + technology rules). */
  rulesFor(techIds) {
    const domains = new Set(techIds.map((t) => this.technology(t)?.domain).filter(Boolean));
    return [...this.rules.values()].filter((r) => {
      if (r.technology) return techIds.includes(r.technology);
      const at = r.applies_to ?? {};
      if (at.technologies?.length && !at.technologies.some((t) => techIds.includes(t))) return false;
      if (r.pack === 'common') return true;
      if (at.domains?.length) return at.domains.some((d) => domains.has(d));
      return domains.has(r.domain);
    });
  }

  /** Snapshot used by /seneed:help and `config show`. */
  describe() {
    return {
      toolkit_version: toolkitVersion(),
      packs: this.packs.map((p) => ({
        id: p.id,
        name: p.name,
        version: p.version,
        domain: p.domain,
        external: p.external,
        technologies: p.technologies.map((t) => {
          const tech = this.technology(t);
          return { id: t, name: tech.name, adapter_version: tech.version, capabilities: tech.descriptor.capabilities };
        }),
      })),
      rules: this.rules.size,
      checkers: [...this.checkers.keys()].sort(),
      errors: this.errors,
    };
  }
}

function checkAdapter(adapter, desc) {
  const problems = [];
  if (!adapter || typeof adapter !== 'object') return ['adapter module has no default export object'];
  if (adapter.id !== desc.id) problems.push(`adapter.id "${adapter.id}" must equal "${desc.id}"`);
  if (typeof adapter.version !== 'string') problems.push('adapter.version must be a string');
  if (typeof adapter.detectProject !== 'function') problems.push('detectProject() is required');
  for (const [cap, status] of Object.entries(desc.capabilities)) {
    if (status !== 'supported' && status !== 'partial') continue;
    const needed = Object.entries(CAPABILITY_METHODS)
      .filter(([, c]) => c === cap)
      .map(([m]) => m)
      .filter((m) => ADAPTER_METHODS[m]?.requiredFor === cap);
    for (const m of needed) {
      if (typeof adapter[m] !== 'function') problems.push(`capability "${cap}" is declared ${status} but ${m}() is missing`);
    }
  }
  return problems;
}

/**
 * Discovers built-in packs plus any external packs (trusted, explicitly configured).
 * Built-in core checkers are registered first so packs cannot shadow them.
 */
export async function loadRegistry({ externalPacks = [], builtinCheckers = null } = {}) {
  const reg = new Registry();
  const checkers = builtinCheckers ?? (await import('../../modules/review/checkers/index.mjs')).BUILTIN_CHECKERS;
  for (const [type, c] of Object.entries(checkers)) reg.registerChecker(type, c, 'core');
  // `common` first so shared rules are registered before technology packs.
  const builtin = listDirs(BUILTIN_PACKS_DIR).sort((a, b) => (a === 'common' ? -1 : b === 'common' ? 1 : a.localeCompare(b)));
  for (const d of builtin) await reg.loadPack(path.join(BUILTIN_PACKS_DIR, d));
  for (const d of externalPacks) {
    if (!isDir(d)) {
      reg.errors.push(`External pack not found: ${d}`);
      continue;
    }
    await reg.loadPack(d, { external: true });
  }
  return reg;
}
