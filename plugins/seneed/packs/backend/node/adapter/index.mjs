// NodeAdapter: Node.js backends with NestJS, Express or Fastify, in TypeScript or JavaScript.
import path from 'node:path';
import { lineAt, annotationsBefore } from '../../../../core/utilities/source.mjs';
import { detectCase } from '../../../../core/utilities/naming.mjs';
import { matchAny } from '../../../../core/utilities/glob.mjs';
import { measureSuffixes, measureLayerRules } from '../../../../core/utilities/conventions.mjs';
import { scanJs } from './source.mjs';
import { extractNodeApi, extractNodeModels } from '../extractors/node-api.mjs';

const SRC = /\.(?:ts|js|mjs|cjs|mts|cts)$/;
const GENERATED = ['**/dist/**', '**/coverage/**', '**/*.d.ts', '**/generated/**', '**/node_modules/**'];
const SERVERS = { '@nestjs/core': 'nestjs', fastify: 'fastify', express: 'express' };
const LIBRARIES = {
  storage: { prisma: ['@prisma/client', 'prisma'], typeorm: ['typeorm'], mongoose: ['mongoose'], sequelize: ['sequelize'], drizzle: ['drizzle-orm'], knex: ['knex'] },
  serialization: { class_validator: ['class-validator'], zod: ['zod'], joi: ['joi'] },
  networking: { axios: ['axios'], graphql: ['graphql', '@nestjs/graphql'] },
  testing: { jest: ['jest'], vitest: ['vitest'], supertest: ['supertest'], mocha: ['mocha'] },
  linting: { eslint: ['eslint'], biome: ['@biomejs/biome'] },
};

const join = (root, rel) => (root && root !== '.' ? `${root}/${rel}` : rel);
const under = (root, rel) => !root || root === '.' || rel.startsWith(`${root}/`);
const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.');
const fileOf = (p) => p.slice(p.lastIndexOf('/') + 1);
const isTest = (rel) => /(^|\/)(?:test|tests|__tests__|e2e)\//.test(rel) || /[.-](?:spec|test|e2e-spec)\.\w+$/.test(rel);

function manifest(ctx, root) {
  try {
    return JSON.parse(ctx.read(join(root, 'package.json')) ?? '{}');
  } catch {
    return {};
  }
}
const packagesOf = (m) => ({ ...(m.dependencies ?? {}), ...(m.devDependencies ?? {}) });

function roleOf(name, annotations) {
  if (/@(?:Controller|Resolver)\b/.test(annotations) || /(?:Controller|Resolver)$/.test(name)) return 'controller';
  if (/@Module\b/.test(annotations)) return 'di_module';
  if (/@(?:Entity|Schema)\b/.test(annotations) || /Entity$/.test(name)) return 'entity';
  if (/Repository$/.test(name)) return 'repository';
  if (/UseCase$/.test(name)) return 'usecase';
  if (/Guard$/.test(name)) return 'guard';
  if (/Middleware$/.test(name)) return 'middleware';
  if (/(?:Dto|DTO|Request|Response)$/.test(name)) return 'model';
  if (/Service$/.test(name)) return 'service';
  return null;
}

function classify(content, rel) {
  const { code } = scanJs(content);
  const test = isTest(rel);
  const declarations = [];
  for (const m of code.matchAll(/(^|[\n;}])([ \t]*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?)(class|interface|enum)\s+([A-Za-z_]\w*)([^{]*)/g)) {
    const at = m.index + m[1].length;
    const supers = [...m[5].matchAll(/\b(?:extends|implements)\s+([\w.,\s]+)/g)].flatMap((x) => x[1].split(',')).map((s) => s.trim().split('.').pop()).filter(Boolean);
    declarations.push({ name: m[4], kind: m[3], line: lineAt(code, at + m[2].length), role: test ? null : roleOf(m[4], annotationsBefore(code, at)), extends: supers[0] ?? null, implements: supers });
  }
  const primary = declarations.find((d) => d.role) ?? null;
  // Express projects often have no classes: orders.controller.js and orderRoutes.js say what they are by name.
  const named = test ? null : fileOf(rel).match(/[.-]?(controller|service|repository|middleware|guard|routes?|router)s?\.\w+$/i)?.[1].toLowerCase() ?? null;
  const byFile = named && /^rout/.test(named) ? 'router' : named;
  return { declarations, roles: [...new Set([...declarations.map((d) => d.role), byFile].filter(Boolean))], primary_role: primary?.role ?? byFile, primary_declaration: primary?.name ?? declarations[0]?.name ?? null };
}

const sources = (ctx, comp, { tests = false } = {}) => ctx.files.filter((f) => under(comp.root, f) && SRC.test(f) && !matchAny(GENERATED, f) && !/\.config\.\w+$/.test(f) && (tests || !isTest(f)));
const SUFFIXES = Object.fromEntries(['controller', 'service', 'repository', 'guard', 'middleware', 'entity'].map((r) => [r, [`.${r}.ts`, `.${r}.js`]]));
const LAYERS = { presentation: ['controllers', 'routes', 'presentation', 'http'], domain: ['domain'], data: ['repositories', 'infrastructure', 'persistence', 'database'] };
const LAYER_RULES = [
  { from: 'domain', to: 'data', reason: 'The domain layer must not depend on the database.' },
  { from: 'domain', to: 'presentation', reason: 'The domain layer must not depend on HTTP.' },
  { from: 'data', to: 'presentation', reason: 'Data access must not depend on HTTP.' },
];
const NOT_FEATURES = new Set('common config core shared utils database prisma controllers services routes middleware middlewares models src lib app health'.split(' '));

const adapter = {
  id: 'node',
  version: '0.1.0',

  detectProject(ctx) {
    const out = [];
    for (const f of ctx.files.filter((x) => /(^|\/)package\.json$/.test(x) && x.split('/').length <= 5 && !/(^|\/)(?:node_modules|dist|ios|android)\//.test(x))) {
      const root = dirOf(f);
      const m = manifest(ctx, root);
      const framework = Object.keys(SERVERS).find((d) => m.dependencies?.[d]);
      if (!framework || m.dependencies?.['react-native'] || m.dependencies?.next) continue;
      out.push({ technology: 'node', root, role: 'application', name: m.name ?? (root === '.' ? null : root.split('/').pop()), framework: SERVERS[framework], confidence: 'high', evidence: [`${f} depends on ${framework}`], claims: [] });
    }
    return out;
  },

  ownsFile: (rel, comp) => under(comp.root, rel) && !/(^|\/)node_modules\//.test(rel) && (SRC.test(rel) || /(^|\/)(?:package\.json|schema\.prisma|nest-cli\.json)$/.test(rel)),
  generatedFiles: () => GENERATED,
  classifyFile: classify,
  isTestFile: isTest,
  codeViews: (text, rel) => (SRC.test(rel) ? scanJs(text) : null),

  scanStructure(ctx, comp) {
    const m = manifest(ctx, comp.root);
    return { framework: comp.framework, node: m.engines?.node ?? null, typescript: Boolean(packagesOf(m).typescript), source_files: sources(ctx, comp).length, test_files: sources(ctx, comp, { tests: true }).filter(isTest).length };
  },

  detectArchitecture(ctx, comp) {
    const files = sources(ctx, comp);
    const roles = files.map((f) => classify(ctx.read(f) ?? '', f).primary_role);
    const count = (...names) => roles.filter((x) => names.includes(x)).length;
    const has = (names) => files.some((f) => f.split('/').some((s) => names.includes(s)));
    const organization = adapter.identifyFeatures(ctx, comp).length ? 'feature_first' : has(['controllers', 'services', 'routes']) ? 'layer_first' : 'unknown';
    if (has(LAYERS.domain) && has(LAYERS.data)) return { pattern: 'clean_architecture', organization, confidence: 'medium', evidence: ['domain and infrastructure folders exist'] };
    if (count('controller', 'router') && count('service')) return { pattern: 'layered', organization, confidence: 'medium', evidence: [`${count('controller', 'router')} controller or route file(s) and ${count('service')} service file(s)`] };
    return { pattern: 'unknown', organization, confidence: 'low', evidence: [] };
  },

  detectDependencies(ctx, comp) {
    const all = packagesOf(manifest(ctx, comp.root));
    const categories = { framework: [comp.framework] };
    for (const [cat, libs] of Object.entries(LIBRARIES)) for (const [name, packages] of Object.entries(libs)) if (packages.some((p) => all[p])) (categories[cat] ??= []).push(name);
    return { categories, primary: Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, v[0]])) };
  },

  extractImports(content, rel) {
    const { code, strings } = scanJs(content);
    const out = [];
    for (const m of strings.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)['"]([^'"\n]+)['"]/g)) {
      if (!code.slice(m.index, m.index + 4).trim()) continue; // inside a text
      const local = m[1].startsWith('.');
      out.push({ line: lineAt(code, m.index), raw: m[1], target: local && rel ? path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])).replace(/\.js$/, '') : m[1], external: !local, kind: 'import' });
    }
    return out;
  },
  linksByType: true,

  identifyFeatures(ctx, comp) {
    const features = new Map();
    for (const f of sources(ctx, comp)) {
      const grouped = f.match(/^(.*\/(?:modules|features|domains)\/([\w-]+))\//);
      const own = !grouped && /\.(?:module|controller|routes?)\.\w+$/.test(f) ? f.match(/^((?:.*\/)?src\/([\w-]+))\//) : null;
      const m = grouped ?? own;
      if (m && !NOT_FEATURES.has(m[2])) features.set(m[2], m[1]);
    }
    return [...features].map(([id, p]) => ({ id, name: id, technology: 'node', paths: [p], detection: 'detected' }));
  },

  identifyComponents(ctx, comp, files) {
    return (files ?? sources(ctx, comp)).flatMap((f) => classify(ctx.read(f) ?? '', f).declarations.map((d) => ({ file: f, ...d })));
  },

  detectConventions(ctx, comp) {
    const files = sources(ctx, comp).map((p) => {
      const text = ctx.read(p) ?? '';
      return { path: p, role: classify(text, p).primary_role, imports: adapter.extractImports(text, p) };
    });
    const styles = {};
    for (const f of files) {
      const style = detectCase(fileOf(f.path).split('.')[0]);
      if (style !== 'lowercase' && style !== 'mixed') styles[style] = (styles[style] ?? 0) + 1;
    }
    const [style, n] = Object.entries(styles).sort((a, b) => b[1] - a[1])[0] ?? [];
    const total = Object.values(styles).reduce((a, b) => a + b, 0);
    const clear = style && n >= 2 && n / total >= 0.8;
    const suffixes = measureSuffixes(files, SUFFIXES);
    const architecture = { pattern: adapter.detectArchitecture(ctx, comp).pattern };
    const measured = measureLayerRules(files, LAYERS, LAYER_RULES);
    if (measured.rules.length) Object.assign(architecture, { layers: LAYERS, forbidden_dependencies: measured.rules });
    return {
      naming: { ...(clear ? { files: style } : {}), classes: 'PascalCase', methods: 'camelCase', variables: 'camelCase', ...(Object.keys(suffixes.suffixes).length ? { suffixes: suffixes.suffixes } : {}) },
      structure: { placement: {} },
      architecture,
      provenance: { ...(clear ? { 'naming.files': 'detected' } : {}), ...suffixes.provenance, ...(measured.rules.length ? { 'architecture.forbidden_dependencies': 'inferred' } : {}) },
      evidence: { ...(clear ? { 'naming.files': `${n} of ${total} file names with several words use ${style}` } : {}), ...suffixes.evidence, ...(measured.evidence.length ? { 'architecture.forbidden_dependencies': measured.evidence.join('; ') } : {}) },
    };
  },

  /** The API this service offers. */
  extractApiEndpoints(ctx, comp, opts = {}) {
    const files = sources(ctx, comp).map((p) => ({ path: p, text: ctx.read(p) ?? '', feature: opts.featureOf?.(p) ?? null }));
    return { technology: 'node', direction: 'exposed', ...extractNodeApi(files) };
  },

  extractModels(ctx, comp) {
    return extractNodeModels(sources(ctx, comp).map((p) => ({ path: p, ...scanJs(ctx.read(p) ?? '') })));
  },

  documentationFacts(ctx, comp) {
    const m = manifest(ctx, comp.root);
    const tool = ctx.exists(join(comp.root, 'pnpm-lock.yaml')) ? 'pnpm' : ctx.exists(join(comp.root, 'yarn.lock')) ? 'yarn' : 'npm';
    const script = (name, purpose) => (m.scripts?.[name] ? [{ purpose, command: `${tool} run ${name}` }] : []);
    return {
      technology: 'node',
      name: comp.name,
      prerequisites: [`Node.js${m.engines?.node ? ` ${m.engines.node}` : ''} and ${tool}`],
      commands: [{ purpose: 'Install dependencies', command: `${tool} install` }, ...script('start:dev', 'Run in development'), ...script('dev', 'Run in development'), ...script('start', 'Run'), ...script('test', 'Unit tests'), ...script('lint', 'Lint'), ...script('build', 'Build')],
      environment: [],
      debugging: [],
      test_dirs: [],
      sources: [join(comp.root, 'package.json')],
    };
  },

  /** Next to the source, with the ending the project already uses. */
  testPathFor(rel, declaration, { tests = [] } = {}) {
    const kind = tests.some((t) => /\.test\.\w+$/.test(t)) && !tests.some((t) => /\.spec\.\w+$/.test(t)) ? 'test' : 'spec';
    return rel.replace(/(\.\w+)$/, `.${kind}$1`);
  },

  generatePlatformContext(ctx, comp) {
    const { categories } = adapter.detectDependencies(ctx, comp);
    const node = manifest(ctx, comp.root).engines?.node;
    return `node at ${comp.root} (framework = ${comp.framework}${node ? `, node = ${node}` : ''})\nLibraries: ${Object.entries(categories).map(([k, v]) => `${k}: ${v.join(', ')}`).join('; ')}`;
  },
};

export default adapter;
