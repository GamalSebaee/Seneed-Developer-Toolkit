// IOSAdapter: native iOS (Swift / Objective-C) support.
// Xcode, SwiftPM, XcodeGen and Tuist projects (xcode.mjs), SwiftUI and UIKit, local packages,
// conventions, features, naming, layer rules and optional SwiftLint.
// Xcode builds and tests execute project code and are never run automatically.
import { stripCLike, lineAt, annotationsBefore, typeHeader } from '../../../../core/utilities/source.mjs';
import { runTool } from '../../../../core/execution/tools.mjs';
import { detectCase } from '../../../../core/utilities/naming.mjs';
import { matchAny } from '../../../../core/utilities/glob.mjs';
import { measureSuffixes, measurePlacement, measureLayerRules, inferFeatures } from '../../../../core/utilities/conventions.mjs';
import { findProjects, localModules, readPlatform, readLibraries, platformNotes, isTest } from './xcode.mjs';
import { extractSwiftApi, extractSwiftModels } from '../extractors/swift-api.mjs';
import { extractSwiftUi } from '../extractors/swift-ui.mjs';

const VERSION = '0.2.0';
const GENERATED = ['**/Pods/**', '**/DerivedData/**', '**/*.generated.swift', '**/R.generated.swift', '**/Generated/**', '**/.build/**', '**/Carthage/**', '**/*.pb.swift', '**/*.g.swift'];
const SRC = /\.(swift|m|mm|h)$/;

const under = (root, rel) => (!root || root === '.' ? true : rel === root || rel.startsWith(root + '/'));

const DECL_RE = /(^|[\s;}])((?:(?:public|private|fileprivate|internal|package|open|final|indirect|nonisolated|distributed)\s+)*)(class|struct|enum|protocol|actor|extension)\s+(?!func\b|var\b|let\b|subscript\b)([A-Za-z_][\w.]*)/g;

/** What a type is, from its conformances and macros first and its name second. */
function roleOf({ kind, name, supertypes, annotations }) {
  const has = (...names) => supertypes.some((s) => names.includes(s));
  if (kind === 'extension') return null;
  if (supertypes.some((s) => /ViewController$/.test(s)) || /ViewController$/.test(name)) return 'view_controller';
  if (has('View')) return /(Screen|Page)$/.test(name) ? 'screen' : 'view';
  if (has('App')) return 'app';
  if (has('UIView', 'UITableViewCell', 'UICollectionViewCell', 'UIControl', 'UIViewRepresentable')) return 'view';
  if (/@Reducer\b/.test(annotations) || has('Reducer', 'ReducerProtocol')) return 'reducer';
  if (has('Widget', 'WidgetBundle')) return 'widget';
  if (has('AppIntent', 'WidgetConfigurationIntent')) return 'intent';
  if (/@Model\b/.test(annotations) || has('NSManagedObject')) return 'entity';
  if (/ViewModel$/.test(name)) return 'viewmodel';
  if (/(Coordinator|Router)$/.test(name)) return 'coordinator';
  if (/Repository(Impl)?$/.test(name)) return 'repository';
  if (/(?:UseCase|Interactor)(Impl)?$/.test(name)) return 'usecase';
  if (/Presenter$/.test(name)) return 'presenter';
  if (/(?:Data[sS]ource)(Impl)?$/.test(name)) return 'datasource';
  if (/(?:Service|Client|API|Api|Manager)(Impl)?$/.test(name)) return 'service';
  // @Observable final class OrderListModel is a view model by another name.
  if (kind === 'class' && (/@Observable\b/.test(annotations) || has('ObservableObject')) && /(?:Model|Store)$/.test(name)) return 'viewmodel';
  if (kind !== 'protocol' && /(?:DTO|Dto|Response|Request|Payload)$/.test(name)) return 'model';
  return null;
}

function classify(content, relPath) {
  const code = stripCLike(content, { charLiterals: false });
  const test = isTest(relPath);
  const declarations = [];
  DECL_RE.lastIndex = 0;
  let m;
  while ((m = DECL_RE.exec(code)) !== null) {
    const at = m.index + m[1].length;
    const { supertypes } = typeHeader(code, m.index + m[0].length, { language: 'swift' });
    const role = test ? null : roleOf({ kind: m[3], name: m[4], supertypes, annotations: annotationsBefore(code, at) });
    declarations.push({ name: m[4], kind: m[3], line: lineAt(code, at), role, extends: supertypes[0] ?? null, implements: supertypes });
  }
  for (const om of code.matchAll(/@interface\s+([A-Za-z_]\w*)\s*(?::\s*(\w+))?/g)) {
    declarations.push({ name: om[1], kind: 'objc_interface', line: lineAt(code, om.index), role: /ViewController$/.test(om[2] ?? om[1]) ? 'view_controller' : null });
  }
  const file = relPath.slice(relPath.lastIndexOf('/') + 1).replace(SRC, '');
  const named = declarations.find((d) => d.name === file && d.kind !== 'extension');
  // The file's own type decides: a small helper view next to a model does not make the file a view.
  const primary = named ?? declarations.find((d) => d.role) ?? null;
  return { declarations, roles: [...new Set(declarations.map((d) => d.role).filter(Boolean))], primary_role: primary?.role ?? null, primary_declaration: primary?.name ?? declarations[0]?.name ?? null };
}

const SUFFIXES = { viewmodel: ['ViewModel.swift', 'Model.swift', 'Store.swift'], view_controller: ['ViewController.swift', 'VC.swift'], screen: ['Screen.swift', 'Page.swift'], repository: ['Repository.swift'], usecase: ['UseCase.swift', 'Interactor.swift'], coordinator: ['Coordinator.swift', 'Router.swift'], reducer: ['Feature.swift', 'Reducer.swift'], datasource: ['DataSource.swift'] };
const any = (...names) => names.map((n) => `**/${n}/**`);
const PLACEMENT = {
  viewmodel: any('ViewModels', 'ViewModel', 'Presentation', 'Features'),
  view_controller: any('ViewControllers', 'Controllers', 'Presentation', 'Features', 'Scenes'),
  screen: any('Screens', 'Views', 'Presentation', 'Features'),
  view: any('Views', 'Presentation', 'Features'),
  repository: any('Repositories', 'Data', 'Domain'),
  usecase: any('UseCases', 'Domain'),
  coordinator: any('Coordinators', 'Navigation'),
  service: any('Services', 'Networking', 'Network', 'Data'),
};
const LAYERS = { presentation: ['Presentation', 'UI', 'Views', 'ViewModels', 'Screens', 'Features', 'Scenes'], domain: ['Domain'], data: ['Data'], data_sources: ['DataSources', 'Remote', 'Network', 'Networking'] };
const UI_FRAMEWORKS = ['SwiftUI', 'UIKit'];
const LAYER_RULES = [
  ...UI_FRAMEWORKS.map((f) => ({ from: 'domain', to: `module:${f}`, reason: 'Keep the domain layer free of UI frameworks.' })),
  ...UI_FRAMEWORKS.map((f) => ({ from: 'data', to: `module:${f}`, reason: 'The data layer must not depend on UI frameworks.' })),
  { from: 'domain', to: 'data', reason: 'The domain module must not depend on the data module.' },
  { from: 'domain', to: 'presentation', reason: 'The domain module must not depend on UI modules.' },
  { from: 'data', to: 'presentation', reason: 'The data module must not depend on UI modules.' },
];
const UI_ROLES = new Set(['view_controller', 'screen', 'view', 'viewmodel', 'reducer', 'presenter', 'coordinator']);

function sources(ctx, comp, { tests = false } = {}) {
  return ctx.files.filter((f) => under(comp.root, f) && f.endsWith('.swift') && !matchAny(GENERATED, f) && !/(^|\/)(Package|Project|Workspace|Tuist)\.swift$|(^|\/)Tuist\//.test(f) && (tests || !isTest(f)));
}

/** [{ path, role, imports }] for convention checks, read once per project context. */
const described = new WeakMap();
function describe(ctx, comp) {
  const cache = described.get(ctx) ?? new Map();
  described.set(ctx, cache);
  if (!cache.has(comp.root)) {
    cache.set(comp.root, sources(ctx, comp).map((p) => {
      const text = ctx.read(p) ?? '';
      return { path: p, role: classify(text, p).primary_role, imports: adapter.extractImports(text, p, { component: comp }) };
    }));
  }
  return cache.get(comp.root);
}

const adapter = {
  id: 'ios',
  version: VERSION,

  detectProject(ctx) {
    return findProjects(ctx).map((p) => ({
      technology: 'ios',
      root: p.root,
      role: p.kind === 'package' ? 'package' : 'application',
      name: p.name ?? (p.root === '.' ? null : p.root.split('/').pop()),
      confidence: 'high',
      evidence: p.evidence,
      claims: [],
      workspace: ctx.files.some((f) => under(p.root, f) && /\.xcworkspace\//.test(f) && !/\.xcodeproj\//.test(f)),
      packages: p.parts.filter((x) => x.kind === 'package').map((x) => x.root),
      modules: localModules(ctx, p.root),
    }));
  },

  ownsFile(rel, comp) {
    return under(comp.root, rel) && (SRC.test(rel) || rel.endsWith('.plist') || rel.endsWith('.storyboard') || rel.endsWith('.xib') || /\.(xcprivacy|entitlements|xcconfig|xcstrings|strings)$/.test(rel));
  },

  platformVersions: (ctx, comp) => readPlatform(ctx, comp.root),

  isTestFile: isTest,

  codeViews(text, relPath) {
    if (!SRC.test(relPath)) return null;
    const options = { charLiterals: false };
    return { code: stripCLike(text, options), strings: stripCLike(text, { ...options, keepStrings: true }) };
  },

  /** Packages/Orders/Sources/Orders/A.swift -> Packages/Orders/Tests/OrdersTests/ATests.swift, else the app's test folder. */
  testPathFor(rel, declaration, { tests = [], component } = {}) {
    const pkg = rel.match(/^((?:.*\/)?)Sources\/(\w+)\//);
    if (pkg) return `${pkg[1]}Tests/${pkg[2]}Tests/${declaration.name}Tests.swift`;
    const folder = tests.map((t) => t.match(/^((?:.*\/)?\w*Tests)\//)?.[1]).find((f) => f && !/UITests$/.test(f) && !/(^|\/)Tests$/.test(f) && !f.includes('/Tests/'));
    return `${folder ?? `${component?.root && component.root !== '.' ? `${component.root}/` : ''}${component?.name ?? 'App'}Tests`}/${declaration.name}Tests.swift`;
  },

  generatedFiles() {
    return GENERATED;
  },

  scanStructure(ctx, comp) {
    const files = ctx.files.filter((f) => under(comp.root, f));
    return {
      platform: readPlatform(ctx, comp.root),
      packages: comp.packages ?? [],
      local_modules: Object.keys(comp.modules ?? {}).sort(),
      test_files: files.filter((f) => f.endsWith('.swift') && isTest(f)).length,
      swift_files: files.filter((f) => f.endsWith('.swift')).length,
      objc_files: files.filter((f) => /\.(m|mm|h)$/.test(f)).length,
      storyboards: files.filter((f) => f.endsWith('.storyboard')).length,
      uses_cocoapods: files.some((f) => f.endsWith('Podfile')),
      uses_spm: files.some((f) => f.endsWith('Package.swift') || f.endsWith('Package.resolved')),
      uses_xcodegen: files.some((f) => /(^|\/)project\.ya?ml$/.test(f)) && (comp.evidence ?? []).some((e) => /XcodeGen/.test(e)),
      uses_tuist: (comp.evidence ?? []).some((e) => /Tuist/.test(e)),
    };
  },

  detectArchitecture(ctx, comp) {
    const files = describe(ctx, comp);
    const count = (role) => files.filter((f) => f.role === role).length;
    const has = (names) => files.filter((f) => f.path.split('/').slice(0, -1).some((s) => names.includes(s))).length;
    const features = adapter.identifyFeatures(ctx, comp);
    const organization = features.some((f) => f.detection === 'detected') ? 'feature_first' : has(['Views', 'ViewModels', 'Presentation', 'Screens']) ? 'layer_first' : 'unknown';
    const [viewModels, coordinators, reducers, presenters] = ['viewmodel', 'coordinator', 'reducer', 'presenter'].map(count);
    const [ui, domain, data] = [has(LAYERS.presentation), has(LAYERS.domain), has(LAYERS.data)];
    if (reducers > viewModels) return { pattern: 'composable_architecture', organization, confidence: 'medium', evidence: [`${reducers} reducer file(s)`] };
    if (ui && domain && data) return { pattern: 'clean_architecture', organization, confidence: 'medium', evidence: [`Presentation (${ui} files), Domain (${domain}) and Data (${data}) folders or modules exist`] };
    if (presenters && count('usecase')) return { pattern: 'viper', organization, confidence: 'low', evidence: [`${presenters} presenter and ${count('usecase')} interactor file(s)`] };
    if (viewModels && coordinators) return { pattern: 'mvvm_c', organization, confidence: 'low', evidence: [`${viewModels} view model and ${coordinators} coordinator or router file(s)`] };
    if (viewModels) return { pattern: 'mvvm', organization, confidence: 'low', evidence: [`${viewModels} view model file(s)`] };
    return { pattern: 'unknown', organization, confidence: 'low', evidence: [] };
  },

  detectDependencies(ctx, comp) {
    return { ...readLibraries(ctx, comp.root), platform: readPlatform(ctx, comp.root) };
  },

  classifyFile(content, relPath) {
    return classify(content, relPath);
  },

  /** Swift imports modules, not files. A local module resolves to its source folder, so layer rules can match it. */
  extractImports(content, relPath, { component } = {}) {
    const code = stripCLike(content, { charLiterals: false });
    return [...code.matchAll(/^[ \t]*(?:@\w+(?:\([^)]*\))?[ \t]+)*(?:(?:public|package|internal|private|fileprivate)[ \t]+)?import[ \t]+(?:(?:class|struct|enum|protocol|func|var|let|typealias)[ \t]+)?([\w.]+)/gm)].map((m) => {
      const local = component?.modules?.[m[1].split('.')[0]];
      return { line: lineAt(code, m.index), raw: m[1], target: local ?? m[1], external: !local, kind: 'import' };
    });
  },

  identifyFeatures(ctx, comp) {
    const features = new Map();
    const add = (id, p) => features.set(id, (features.get(id) ?? new Set()).add(p));
    const bare = (name) => name.replace(/(?:Features?|Module|UI|Kit)$/, '') || name;
    for (const f of sources(ctx, comp)) {
      const m = f.match(/^((?:.*\/)?(?:Features|Feature|Modules|Scenes|Flows)\/(?:Sources\/)?(\w+))\//);
      // Packages/OrdersFeature/Sources/OrdersFeature, or a module of a shared package named ...Feature
      const pkg = f.match(/^((?:.*\/)?(\w+Features?))\/Sources\//) ?? f.match(/^((?:.*\/)?Sources\/(\w+Features?))\//);
      if (m && m[2] !== 'Sources') add(bare(m[2]), m[1]);
      else if (pkg) add(bare(pkg[2]), pkg[1]);
    }
    if (features.size) return [...features].map(([id, paths]) => ({ id, name: id, technology: 'ios', paths: [...paths].sort(), detection: 'detected' }));
    return inferFeatures(describe(ctx, comp), UI_ROLES).map((f) => ({ ...f, name: f.id, technology: 'ios', detection: 'inferred' }));
  },

  identifyComponents(ctx, comp, files) {
    const list = files ?? sources(ctx, comp, { tests: true });
    return list.flatMap((f) => {
      const c = ctx.read(f);
      return c == null ? [] : classify(c, f).declarations.map((d) => ({ file: f, ...d }));
    });
  },

  detectConventions(ctx, comp) {
    const files = describe(ctx, comp);
    const pascal = files.filter((f) => detectCase(f.path.slice(f.path.lastIndexOf('/') + 1).replace(/\.swift$/, '').split('+')[0]) === 'PascalCase').length;
    const suffixes = measureSuffixes(files, SUFFIXES);
    const placement = measurePlacement(files, PLACEMENT);
    const architecture = { pattern: adapter.detectArchitecture(ctx, comp).pattern };
    const evidence = { 'naming.files': files.length ? `${pascal} of ${files.length} Swift files use PascalCase` : 'Swift API Design Guidelines default', ...suffixes.evidence, ...placement.evidence };
    const measured = measureLayerRules(files, LAYERS, LAYER_RULES);
    if (measured.rules.length) {
      architecture.layers = LAYERS;
      architecture.forbidden_dependencies = measured.rules;
    }
    if (measured.evidence.length) evidence['architecture.forbidden_dependencies'] = measured.evidence.join('; ');
    return {
      naming: { files: 'PascalCase', classes: 'PascalCase', methods: 'camelCase', variables: 'camelCase', ...(Object.keys(suffixes.suffixes).length ? { suffixes: suffixes.suffixes } : {}) },
      structure: { placement: placement.placement },
      architecture,
      provenance: { 'naming.files': files.length ? 'detected' : 'default', ...suffixes.provenance, ...placement.provenance, ...(measured.rules.length ? { 'architecture.forbidden_dependencies': 'inferred' } : {}) },
      evidence,
    };
  },

  /** Consumed APIs: URLSession, Alamofire and endpoint enums / Moya targets, with Codable models. */
  extractApiEndpoints(ctx, comp, opts = {}) {
    const files = sources(ctx, comp)
      .map((p) => ({ path: p, text: ctx.read(p), feature: opts.featureOf?.(p) ?? null }))
      .filter((x) => x.text != null);
    const res = extractSwiftApi(files);
    if (ctx.files.some((f) => under(comp.root, f) && /\.(m|mm)$/.test(f))) res.notes.push('Objective-C networking code is not extracted.');
    return { technology: 'ios', direction: 'consumed', ...res };
  },

  extractModels(ctx, comp) {
    const files = sources(ctx, comp).map((p) => ({ path: p, code: stripCLike(ctx.read(p) ?? '', { charLiterals: false, keepStrings: true }) }));
    return extractSwiftModels(files);
  },

  documentationFacts(ctx, comp) {
    const pods = ctx.files.some((f) => under(comp.root, f) && f.endsWith('Podfile'));
    const p = readPlatform(ctx, comp.root);
    const [gen, tuist] = [/XcodeGen/, /Tuist/].map((re) => (comp.evidence ?? []).some((e) => re.test(e)));
    const ws = ctx.files.find((f) => under(comp.root, f) && /\.xcworkspace\//.test(f) && !/\.xcodeproj\//.test(f))?.match(/([^/]+\.xcworkspace)/)?.[1];
    const proj = ctx.files.find((f) => under(comp.root, f) && /\.(?:xcodeproj\/|xcproj(?:\/|$))/.test(f))?.match(/([^/]+\.(?:xcodeproj|xcproj))/)?.[1] ?? (gen && comp.name ? `${comp.name}.xcodeproj` : undefined);
    const commands = [];
    if (pods) commands.push({ purpose: 'Install CocoaPods dependencies', command: 'pod install' });
    if (gen) commands.push({ purpose: 'Generate the Xcode project (XcodeGen)', command: 'xcodegen generate' });
    if (tuist) commands.push({ purpose: 'Generate the Xcode project (Tuist)', command: 'tuist install && tuist generate' });
    else commands.push({ purpose: 'Open in Xcode', command: `open ${ws ?? proj ?? 'Package.swift'}` });
    commands.push({ purpose: 'Run tests', command: `xcodebuild test ${ws ? `-workspace ${ws}` : proj ? `-project ${proj}` : ''} -scheme <Scheme> -destination 'platform=iOS Simulator,name=<Simulator>'`.replace(/\s+/g, ' ') });
    return {
      technology: 'ios',
      name: comp.name,
      prerequisites: [`Xcode (macOS)${p.swift_version || p.swift_tools_version ? ` with Swift ${p.swift_tools_version ?? p.swift_version} or later` : ''}${pods ? ', CocoaPods' : ''}${gen ? ', XcodeGen' : ''}${tuist ? ', Tuist' : ''}`, ...(p.deployment_target ? [`A simulator or device with iOS ${p.deployment_target} or later`] : [])],
      commands,
      environment: [],
      debugging: ['Xcode debugger and Instruments (Leaks, Time Profiler).', 'Console.app for device logs.'],
      test_dirs: [],
      sources: ctx.files.filter((f) => under(comp.root, f) && /(Podfile|Package\.swift|project\.ya?ml|Project\.swift)$/.test(f) && !matchAny(GENERATED, f)),
    };
  },

  /** Facts for AI reviewers: build settings, libraries and the platform changes that apply to them. */
  generatePlatformContext(ctx, comp) {
    const p = readPlatform(ctx, comp.root);
    const { categories } = readLibraries(ctx, comp.root);
    const facts = Object.entries(p).map(([k, v]) => `${k} = ${v === true ? 'yes' : v}`).join(', ');
    const libs = Object.entries(categories).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v.join(', ')}`).join('; ');
    return [`ios at ${comp.root}${facts ? ` (${facts})` : ''}`, libs && `Libraries: ${libs}`, ...platformNotes(p, categories).map((n) => `- ${n}`)].filter(Boolean).join('\n');
  },

  /** Swift files of one module use each other without imports: link files by type name. */
  linksByType: true,

  extractUi(ctx, comp) {
    const files = ctx.files.filter((f) => under(comp.root, f) && /\.(swift|storyboard|xib|plist|json|ttf|otf)$/.test(f) && !matchAny(GENERATED, f) && !isTest(f));
    return extractSwiftUi(ctx, files);
  },

  runStaticChecks(ctx, comp, files) {
    const checks = [{ id: 'ios.xcodebuild', name: 'Xcode build and tests', status: 'skipped', reason: 'xcodebuild executes project build phases and is never run automatically.' }];
    const findings = [];
    const swift = files.filter((f) => f.endsWith('.swift') && under(comp.root, f));
    if (!swift.length) {
      checks.push({ id: 'ios.swiftlint', name: 'SwiftLint', status: 'skipped', reason: 'No Swift files in scope.' });
      return { checks, findings };
    }
    const r = runTool('swiftlint', ['lint', '--quiet', '--reporter', 'json', ...swift], { cwd: ctx.projectRoot });
    if (r.status === 'missing') checks.push({ id: 'ios.swiftlint', name: 'SwiftLint', status: 'skipped', reason: 'swiftlint is not installed or not on PATH.' });
    else if (r.status !== 'ok') checks.push({ id: 'ios.swiftlint', name: 'SwiftLint', status: 'error', reason: r.stderr.slice(0, 300) });
    else {
      try {
        const items = JSON.parse(r.stdout || '[]');
        for (const e of items) {
          findings.push({ rule_id: null, category: 'static_analysis', severity: e.severity === 'Error' ? 'medium' : 'low', file: String(e.file).replace(ctx.projectRoot, '').replace(/\\/g, '/').replace(/^\//, ''), line: e.line ?? null, title: `SwiftLint: ${e.rule_id}`, description: e.reason, evidence: e.rule_id, expected: 'SwiftLint clean', actual: e.reason, suggested_fix: 'Fix the SwiftLint violation.', introduced_by_change: null, source: 'tool' });
        }
        checks.push({ id: 'ios.swiftlint', name: 'SwiftLint', status: items.length ? 'failed' : 'passed', findings: items.length, files: swift.length });
      } catch {
        checks.push({ id: 'ios.swiftlint', name: 'SwiftLint', status: 'error', reason: 'Could not parse SwiftLint JSON output.' });
      }
    }
    return { checks, findings };
  },
};

export default adapter;
