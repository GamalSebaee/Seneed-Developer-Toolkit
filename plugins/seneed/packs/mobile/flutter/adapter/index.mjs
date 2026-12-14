// FlutterAdapter: Flutter / Dart support for Seneed DevKit.
// Implements the capability-based adapter interface (core/registry/adapter-interface.mjs).
import path from 'node:path';
import { YAML } from '../../../../scripts/vendor/deps.mjs';
import { scanDart, parseDirectives, classifyDart } from './dart-source.mjs';
import { runTool } from '../../../../core/execution/tools.mjs';
import { detectCase } from '../../../../core/utilities/naming.mjs';
import { matchAny } from '../../../../core/utilities/glob.mjs';

const VERSION = '0.1.0';
const HOST_DIRS = ['android', 'ios', 'web', 'macos', 'linux', 'windows'];
const GENERATED = ['**/*.g.dart', '**/*.freezed.dart', '**/*.gr.dart', '**/*.config.dart', '**/*.mocks.dart', '**/generated_plugin_registrant.dart', '**/l10n/generated/**', '**/*.pb.dart', '**/*.pbenum.dart', '**/*.pbjson.dart'];

const DEP_CATEGORIES = {
  state_management: { flutter_bloc: 'bloc', bloc: 'bloc', provider: 'provider', flutter_riverpod: 'riverpod', hooks_riverpod: 'riverpod', riverpod: 'riverpod', get: 'getx', mobx: 'mobx', flutter_mobx: 'mobx' },
  dependency_injection: { get_it: 'get_it', injectable: 'injectable', flutter_riverpod: 'riverpod', provider: 'provider', kiwi: 'kiwi' },
  networking: { dio: 'dio', http: 'http', retrofit: 'retrofit', chopper: 'chopper', graphql_flutter: 'graphql' },
  navigation: { go_router: 'go_router', auto_route: 'auto_route', beamer: 'beamer', get: 'getx' },
  storage: { shared_preferences: 'shared_preferences', hive: 'hive', hive_flutter: 'hive', sqflite: 'sqflite', drift: 'drift', isar: 'isar', flutter_secure_storage: 'flutter_secure_storage', objectbox: 'objectbox' },
  localization: { flutter_localizations: 'flutter_localizations', intl: 'intl', easy_localization: 'easy_localization', slang: 'slang' },
  serialization: { json_serializable: 'json_serializable', json_annotation: 'json_serializable', freezed: 'freezed', freezed_annotation: 'freezed', built_value: 'built_value' },
  testing: { flutter_test: 'flutter_test', mockito: 'mockito', mocktail: 'mocktail', bloc_test: 'bloc_test', integration_test: 'integration_test', golden_toolkit: 'golden_toolkit' },
  linting: { flutter_lints: 'flutter_lints', lints: 'lints', very_good_analysis: 'very_good_analysis' },
};

// Known alternative suffixes per role. The dominant one in the codebase is proposed;
// the others are proposed as forbidden (pending developer approval).
const ROLE_SUFFIXES = {
  screen: ['_page.dart', '_screen.dart', '_view.dart'],
  bloc: ['_bloc.dart'],
  cubit: ['_cubit.dart'],
  event: ['_event.dart', '_events.dart'],
  state: ['_state.dart', '_states.dart'],
  repository: ['_repository.dart', '_repo.dart'],
  datasource: ['_data_source.dart', '_datasource.dart'],
  usecase: ['_usecase.dart', '_use_case.dart'],
  model: ['_model.dart'],
  entity: ['_entity.dart'],
  service: ['_service.dart'],
  notifier: ['_notifier.dart'],
};

const PLACEMENT_CANDIDATES = {
  bloc: ['**/presentation/bloc/**', '**/presentation/**', '**/bloc/**', '**/blocs/**'],
  cubit: ['**/presentation/cubit/**', '**/presentation/**', '**/cubit/**'],
  screen: ['**/presentation/pages/**', '**/presentation/screens/**', '**/presentation/**', '**/pages/**', '**/screens/**', '**/ui/**'],
  repository: ['**/data/repositories/**', '**/domain/repositories/**', '**/repositories/**', '**/data/**'],
  datasource: ['**/data/datasources/**', '**/data/data_sources/**', '**/data/**'],
  usecase: ['**/domain/usecases/**', '**/domain/use_cases/**', '**/domain/**'],
  model: ['**/data/models/**', '**/models/**', '**/data/**'],
  entity: ['**/domain/entities/**', '**/domain/**', '**/entities/**'],
};

const NON_FEATURE_DIRS = new Set(['core', 'common', 'shared', 'utils', 'util', 'config', 'di', 'injection', 'l10n', 'generated', 'gen', 'theme', 'constants', 'routes', 'router', 'widgets', 'app', 'src', 'helpers', 'extensions', 'services', 'network', 'resources']);

function parsePubspec(text) {
  try {
    return YAML.parse(text) ?? {};
  } catch {
    return null;
  }
}

const join = (root, rel) => (root && root !== '.' ? `${root}/${rel}` : rel);
const under = (root, rel) => (!root || root === '.' ? true : rel === root || rel.startsWith(root + '/'));
const strip = (root, rel) => (!root || root === '.' ? rel : rel.slice(root.length + 1));

function dartFiles(ctx, comp, { includeTests = false, includeGenerated = false } = {}) {
  return ctx.files.filter((f) => {
    if (!f.endsWith('.dart') || !under(comp.root, f)) return false;
    const r = strip(comp.root, f);
    if (HOST_DIRS.some((h) => r.startsWith(h + '/'))) return false;
    if (r.startsWith('build/')) return false;
    if (!includeGenerated && matchAny(GENERATED, r)) return false;
    return r.startsWith('lib/') || (includeTests && (r.startsWith('test/') || r.startsWith('integration_test/')));
  });
}

function dominant(counts) {
  const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, n]) => s + n, 0);
  if (!total) return { value: null, share: 0, total };
  return { value: entries[0][0], share: entries[0][1] / total, total, count: entries[0][1] };
}

const adapter = {
  id: 'flutter',
  version: VERSION,

  /** Finds Flutter apps/packages. Native host folders (android/, ios/...) are claimed, not separate apps. */
  detectProject(ctx) {
    const pubspecs = ctx.files.filter((f) => /(^|\/)pubspec\.yaml$/.test(f) && f.split('/').length <= 5 && !/(^|\/)(build|\.dart_tool|ios\/Pods)\//.test(f));
    const comps = [];
    for (const p of pubspecs) {
      const doc = parsePubspec(ctx.read(p) ?? '');
      if (!doc) continue;
      const root = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.';
      const deps = { ...(doc.dependencies ?? {}) };
      const isFlutter = deps.flutter && typeof deps.flutter === 'object' && deps.flutter.sdk === 'flutter';
      const evidence = [`${p}: name "${doc.name}"`];
      if (isFlutter) evidence.push(`${p}: depends on the Flutter SDK`);
      const hasMain = ctx.exists(join(root, 'lib/main.dart'));
      if (hasMain) evidence.push(`${join(root, 'lib/main.dart')} exists`);
      if (!isFlutter && !doc.workspace) {
        comps.push({ technology: 'flutter', root, role: 'package', name: doc.name, confidence: 'low', evidence: [...evidence, 'pure Dart package'], claims: [], pure_dart: true });
        continue;
      }
      const claims = HOST_DIRS.map((h) => join(root, h)).filter((d) => ctx.files.some((f) => f.startsWith(d + '/')));
      comps.push({
        technology: 'flutter',
        root,
        role: doc.workspace ? 'package' : hasMain ? 'application' : 'package',
        name: doc.name,
        confidence: isFlutter ? 'high' : 'medium',
        evidence,
        claims,
        workspace: Boolean(doc.workspace) || ctx.exists(join(root, 'melos.yaml')),
      });
    }
    // Pure Dart packages only count when they live next to a Flutter component (monorepo).
    const hasFlutter = comps.some((c) => !c.pure_dart);
    return comps.filter((c) => !c.pure_dart || hasFlutter).map(({ pure_dart, ...c }) => c);
  },

  ownsFile(rel, comp) {
    if (!under(comp.root, rel)) return false;
    const r = strip(comp.root, rel);
    if (HOST_DIRS.some((h) => r.startsWith(h + '/'))) return false;
    return r.endsWith('.dart') || r === 'pubspec.yaml' || r === 'analysis_options.yaml' || r.startsWith('lib/') || r.startsWith('test/') || r.startsWith('assets/');
  },

  generatedFiles() {
    return GENERATED;
  },

  scanStructure(ctx, comp) {
    const all = ctx.files.filter((f) => under(comp.root, f));
    const lib = all.filter((f) => strip(comp.root, f).startsWith('lib/'));
    const topLib = [...new Set(lib.map((f) => strip(comp.root, f).split('/')[1]).filter((x) => x && !x.endsWith('.dart')))].sort();
    return {
      source_roots: ['lib', 'test', 'integration_test'].filter((d) => all.some((f) => strip(comp.root, f).startsWith(d + '/'))).map((d) => join(comp.root, d)),
      lib_top_level: topLib,
      dart_files: dartFiles(ctx, comp, { includeTests: true, includeGenerated: true }).length,
      generated_files: dartFiles(ctx, comp, { includeTests: true, includeGenerated: true }).filter((f) => matchAny(GENERATED, strip(comp.root, f))).length,
      native_hosts: comp.claims ?? [],
      has_analysis_options: ctx.exists(join(comp.root, 'analysis_options.yaml')),
      l10n: ctx.exists(join(comp.root, 'l10n.yaml')),
    };
  },

  detectArchitecture(ctx, comp) {
    const files = dartFiles(ctx, comp).map((f) => strip(comp.root, f));
    const featureDirs = new Map();
    for (const f of files) {
      const m = f.match(/^lib\/(?:src\/)?(?:features|modules)\/([^/]+)\/([^/]+)\//);
      if (m) {
        if (!featureDirs.has(m[1])) featureDirs.set(m[1], new Set());
        featureDirs.get(m[1]).add(m[2]);
      }
    }
    const layered = [...featureDirs.values()].filter((s) => s.has('presentation') || s.has('domain') || s.has('data'));
    const evidence = [];
    if (featureDirs.size) {
      evidence.push(`${featureDirs.size} feature folder(s) under lib/features`);
      if (layered.length) evidence.push(`${layered.length} feature(s) use data/domain/presentation layers`);
      const full = layered.filter((s) => s.has('presentation') && s.has('domain') && s.has('data')).length;
      if (full / featureDirs.size >= 0.5) return { pattern: 'clean_architecture', organization: 'feature_first', confidence: full / featureDirs.size >= 0.8 ? 'high' : 'medium', evidence };
      return { pattern: layered.length ? 'layered' : 'unknown', organization: 'feature_first', confidence: 'low', evidence };
    }
    const top = new Set(files.map((f) => f.split('/')[1]));
    if (top.has('presentation') && top.has('domain') && top.has('data')) {
      return { pattern: 'clean_architecture', organization: 'layer_first', confidence: 'medium', evidence: ['lib/presentation, lib/domain and lib/data exist'] };
    }
    if (top.has('viewmodels') || top.has('view_models')) return { pattern: 'mvvm', organization: 'layer_first', confidence: 'low', evidence: ['lib/viewmodels exists'] };
    return { pattern: 'unknown', organization: 'unknown', confidence: 'low', evidence: ['No recognised architecture layout'] };
  },

  detectDependencies(ctx, comp) {
    const doc = parsePubspec(ctx.read(join(comp.root, 'pubspec.yaml')) ?? '') ?? {};
    const declared = Object.keys(doc.dependencies ?? {});
    const dev = Object.keys(doc.dev_dependencies ?? {});
    const all = new Set([...declared, ...dev]);
    const categories = {};
    const primary = {};
    for (const [cat, map] of Object.entries(DEP_CATEGORIES)) {
      const found = [...new Set(Object.entries(map).filter(([pkg]) => all.has(pkg)).map(([, v]) => v))];
      if (found.length) {
        categories[cat] = found;
        primary[cat] = found[0];
      }
    }
    return {
      name: doc.name ?? null,
      description: doc.description ?? null,
      sdk: doc.environment?.sdk ?? null,
      flutter_constraint: doc.environment?.flutter ?? null,
      dependencies: declared,
      dev_dependencies: dev,
      categories,
      primary,
    };
  },

  classifyFile(content, relPath) {
    return classifyDart(content, relPath);
  },

  /** Resolves import/export directives. Project files resolve to project-relative paths. */
  extractImports(content, relPath, ctx) {
    const comp = ctx.component;
    const { noComments } = scanDart(content);
    const out = [];
    for (const d of parseDirectives(noComments)) {
      if (d.kind !== 'import' && d.kind !== 'export') continue;
      let target = d.uri;
      let external = true;
      if (d.uri.startsWith(`package:${comp.name}/`)) {
        target = join(comp.root, 'lib/' + d.uri.slice(`package:${comp.name}/`.length));
        external = false;
      } else if (!/^[a-z]+:/.test(d.uri)) {
        target = path.posix.normalize(path.posix.join(path.posix.dirname(relPath), d.uri));
        external = false;
      }
      out.push({ line: d.line, raw: d.uri, target, external, kind: d.kind });
    }
    return out;
  },

  identifyFeatures(ctx, comp) {
    const files = dartFiles(ctx, comp, { includeTests: true }).map((f) => strip(comp.root, f));
    const features = new Map();
    const add = (id, p) => {
      if (!features.has(id)) features.set(id, new Set());
      features.get(id).add(join(comp.root, p));
    };
    let base = null;
    for (const f of files) {
      const m = f.match(/^lib\/((?:src\/)?(?:features|modules))\/([^/]+)\//);
      if (m) {
        base = m[1];
        add(m[2], `lib/${m[1]}/${m[2]}`);
      }
    }
    if (base) {
      for (const f of files) {
        const m = f.match(/^(test|integration_test)\/(?:src\/)?(?:features|modules)\/([^/]+)\//);
        if (m && features.has(m[2])) add(m[2], f.slice(0, f.indexOf(m[2]) + m[2].length));
      }
    } else {
      // Layer-first or flat projects: use lib/<dir> folders that are not infrastructure.
      for (const f of files) {
        const m = f.match(/^lib\/(?:(?:presentation|ui|screens|pages)\/)?([^/]+)\//);
        if (m && !NON_FEATURE_DIRS.has(m[1]) && !['presentation', 'domain', 'data', 'ui', 'screens', 'pages'].includes(m[1])) add(m[1], f.slice(0, f.indexOf(m[1] + '/') + m[1].length));
      }
    }
    return [...features.entries()].map(([id, paths]) => ({ id, name: id.replace(/_/g, ' '), technology: 'flutter', paths: [...paths].sort(), detection: base ? 'detected' : 'inferred' }));
  },

  identifyComponents(ctx, comp, files) {
    const list = files ?? dartFiles(ctx, comp);
    const out = [];
    for (const f of list) {
      const content = ctx.read(f);
      if (content == null) continue;
      const c = classifyDart(content, f);
      for (const d of c.declarations.filter((x) => !x.name.startsWith('_'))) {
        out.push({ file: f, name: d.name, kind: d.kind, role: d.role, line: d.line, extends: d.extends });
      }
    }
    return out;
  },

  /**
   * Proposes standards from the code that exists today. Each value carries
   * provenance: detected (measured in the codebase) or inferred (pattern default).
   */
  detectConventions(ctx, comp) {
    const files = dartFiles(ctx, comp);
    const fileCase = {};
    const dirCase = {};
    const roleSuffix = {};
    const roleFiles = {};
    for (const f of files) {
      const r = strip(comp.root, f);
      const base = r.slice(r.lastIndexOf('/') + 1).replace(/\.dart$/, '');
      const fc = detectCase(base);
      fileCase[fc === 'lowercase' ? 'snake_case' : fc] = (fileCase[fc === 'lowercase' ? 'snake_case' : fc] ?? 0) + 1;
      for (const seg of r.split('/').slice(1, -1)) {
        const dc = detectCase(seg);
        dirCase[dc === 'lowercase' ? 'snake_case' : dc] = (dirCase[dc === 'lowercase' ? 'snake_case' : dc] ?? 0) + 1;
      }
      const content = ctx.read(f);
      if (content == null) continue;
      const { primary_role: role } = classifyDart(content, f);
      if (!role) continue;
      (roleFiles[role] ??= []).push(r);
      const known = ROLE_SUFFIXES[role] ?? [];
      // "order_repository_impl.dart" counts as "_repository.dart" (implementation of the same role).
      const normalized = r.replace(/_impl\.dart$/, '.dart');
      const suffix = [...known].sort((a, b) => b.length - a.length).find((s) => normalized.endsWith(s)) ?? '(other)';
      roleSuffix[role] ??= {};
      roleSuffix[role][suffix] = (roleSuffix[role][suffix] ?? 0) + 1;
    }

    const provenance = {};
    const evidence = {};
    const naming = { classes: 'PascalCase', variables: 'camelCase', methods: 'camelCase' };
    provenance['naming.classes'] = 'default';
    provenance['naming.variables'] = 'default';
    const fcd = dominant(fileCase);
    naming.files = fcd.value === 'snake_case' || !fcd.value ? 'snake_case' : fcd.value;
    provenance['naming.files'] = fcd.total ? 'detected' : 'default';
    evidence['naming.files'] = fcd.total ? `${Math.round(fcd.share * 100)}% of ${fcd.total} Dart files use ${fcd.value}` : 'Effective Dart default';
    const dcd = dominant(dirCase);
    naming.directories = dcd.value === 'snake_case' || !dcd.value ? 'snake_case' : dcd.value;
    provenance['naming.directories'] = dcd.total ? 'detected' : 'default';

    naming.suffixes = {};
    naming.forbidden_suffixes = [];
    for (const [role, counts] of Object.entries(roleSuffix)) {
      const { '(other)': other = 0, ...knownCounts } = counts;
      const d = dominant(knownCounts);
      if (!d.value) continue;
      const share = d.count / (d.total + other);
      if (d.count >= 2 && share >= 0.6) {
        naming.suffixes[role] = d.value;
        provenance[`naming.suffixes.${role}`] = 'detected';
        evidence[`naming.suffixes.${role}`] = `${d.count} of ${d.total + other} ${role} files end with ${d.value}`;
        for (const alt of ROLE_SUFFIXES[role] ?? []) {
          if (alt !== d.value && !d.value.endsWith(alt) && !alt.endsWith(d.value) && !naming.forbidden_suffixes.includes(alt)) {
            naming.forbidden_suffixes.push(alt);
            provenance[`naming.forbidden_suffixes:${alt}`] = 'inferred';
          }
        }
      }
    }

    const placement = {};
    for (const [role, list] of Object.entries(roleFiles)) {
      if (list.length < 2) continue;
      for (const glob of PLACEMENT_CANDIDATES[role] ?? []) {
        const share = list.filter((f) => matchAny([glob], f)).length / list.length;
        if (share >= 0.8) {
          placement[role] = [glob];
          provenance[`structure.placement.${role}`] = 'detected';
          evidence[`structure.placement.${role}`] = `${Math.round(share * 100)}% of ${list.length} ${role} files match ${glob}`;
          break;
        }
      }
    }

    const arch = adapter.detectArchitecture(ctx, comp);
    const architecture = { pattern: arch.pattern };
    if (arch.pattern === 'clean_architecture') {
      architecture.layers = {
        presentation: ['presentation'],
        domain: ['domain'],
        data: ['data'],
        data_sources: ['datasources', 'data_sources', 'datasource'],
      };
      architecture.forbidden_dependencies = [
        { from: 'presentation', to: 'data_sources', reason: 'Presentation talks to repositories or use cases, never to data sources.' },
        { from: 'domain', to: 'data', reason: 'The domain layer must not depend on data implementations.' },
        { from: 'domain', to: 'presentation', reason: 'The domain layer must not depend on the UI.' },
        { from: 'domain', to: 'package:flutter/', reason: 'Keep the domain layer free of Flutter framework imports.' },
      ];
      provenance['architecture.forbidden_dependencies'] = 'inferred';
    }
    provenance['architecture.pattern'] = arch.pattern === 'unknown' ? 'default' : 'detected';

    return { naming, structure: { placement }, architecture, provenance, evidence, role_counts: Object.fromEntries(Object.entries(roleFiles).map(([k, v]) => [k, v.length])) };
  },

  /**
   * Read-only static tools. dart format runs in check mode only; dart analyze
   * reads the project. Only offered for working-tree scopes; the engine decides.
   */
  runStaticChecks(ctx, comp, files, { categories = ['formatting', 'static_analysis'] } = {}) {
    const checks = [];
    const findings = [];
    const rel = files.filter((f) => f.endsWith('.dart') && under(comp.root, f) && !matchAny(GENERATED, strip(comp.root, f)));
    const cwd = path.join(ctx.projectRoot, comp.root === '.' ? '' : comp.root);
    if (!rel.length) {
      checks.push({ id: 'flutter.dart-format', name: 'dart format (check only)', status: 'skipped', reason: 'No Dart files in scope.' });
      checks.push({ id: 'flutter.dart-analyze', name: 'dart analyze', status: 'skipped', reason: 'No Dart files in scope.' });
      return { checks, findings };
    }
    const args = rel.map((f) => strip(comp.root, f));

    if (categories.includes('formatting')) {
      const r = runTool('dart', ['format', '--output=none', '--set-exit-if-changed', ...args], { cwd });
      if (r.status === 'missing') checks.push({ id: 'flutter.dart-format', name: 'dart format (check only)', status: 'skipped', reason: 'dart is not installed or not on PATH.' });
      else if (r.status !== 'ok') checks.push({ id: 'flutter.dart-format', name: 'dart format (check only)', status: 'error', reason: r.stderr.slice(0, 300) });
      else {
        const changed = [...r.stdout.matchAll(/^Changed (.+)$/gm)].map((m) => m[1].trim().replace(/\\/g, '/'));
        for (const c of changed) {
          findings.push({
            rule_id: 'FLUTTER-FORMAT-001',
            category: 'formatting',
            file: join(comp.root, c),
            line: null,
            title: 'File is not formatted with dart format',
            description: 'dart format would change this file.',
            expected: 'Output of `dart format`',
            actual: 'Unformatted source',
            suggested_fix: `Run: dart format ${c}`,
            evidence: 'dart format --set-exit-if-changed reported a change',
            introduced_by_change: null,
            source: 'tool',
          });
        }
        checks.push({ id: 'flutter.dart-format', name: 'dart format (check only)', status: changed.length ? 'failed' : 'passed', reason: null, findings: changed.length, files: args.length });
      }
    }

    if (categories.includes('static_analysis')) {
      if (!ctx.exists(join(comp.root, '.dart_tool/package_config.json'))) {
        checks.push({ id: 'flutter.dart-analyze', name: 'dart analyze', status: 'skipped', reason: 'Dependencies are not resolved (.dart_tool/package_config.json missing). Run `flutter pub get` first.' });
      } else {
        const r = runTool('dart', ['analyze', '--format=machine', ...args], { cwd, timeoutMs: 180000 });
        if (r.status === 'missing') checks.push({ id: 'flutter.dart-analyze', name: 'dart analyze', status: 'skipped', reason: 'dart is not installed or not on PATH.' });
        else if (r.status !== 'ok') checks.push({ id: 'flutter.dart-analyze', name: 'dart analyze', status: 'error', reason: r.stderr.slice(0, 300) });
        else {
          let n = 0;
          for (const line of (r.stderr + '\n' + r.stdout).split(/\r?\n/)) {
            const p = line.split('|');
            if (p.length < 8) continue;
            const [sev, , code, file, ln] = p;
            const relFile = path.relative(ctx.projectRoot, file).replace(/\\/g, '/');
            const severity = sev === 'ERROR' ? 'high' : sev === 'WARNING' ? 'medium' : 'low';
            findings.push({
              rule_id: 'FLUTTER-ANALYZE-001',
              category: 'static_analysis',
              severity,
              file: relFile,
              line: parseInt(ln, 10) || null,
              title: `dart analyze: ${code.toLowerCase()}`,
              description: p.slice(7).join('|'),
              expected: 'No analyzer diagnostics',
              actual: `${sev} ${code}`,
              suggested_fix: 'Fix the analyzer diagnostic.',
              evidence: `${sev}|${code}`,
              introduced_by_change: null,
              source: 'tool',
            });
            n++;
          }
          checks.push({ id: 'flutter.dart-analyze', name: 'dart analyze', status: n ? 'failed' : 'passed', reason: null, findings: n, files: args.length });
        }
      }
    }
    return { checks, findings };
  },

  generatePlatformContext(ctx, comp) {
    const deps = adapter.detectDependencies(ctx, comp);
    const arch = adapter.detectArchitecture(ctx, comp);
    return [
      `Technology: Flutter (Dart). Package: ${deps.name ?? comp.name}. Root: ${comp.root}.`,
      `Architecture: ${arch.pattern} (${arch.organization}, confidence ${arch.confidence}).`,
      ...Object.entries(deps.primary).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`),
      `Generated files (never review): ${GENERATED.join(', ')}`,
    ].join('\n');
  },
};

export default adapter;
