// AndroidAdapter: native Android (Kotlin / Java) support.
// Gradle modules and version catalogs (gradle.mjs), Views and Compose, Kotlin Multiplatform modules,
// conventions, features, naming, layer rules and optional ktlint.
// Gradle-based tools (Android Lint, unit tests) execute project build scripts and are never run automatically.
import { stripCLike, lineAt, annotationsBefore, typeHeader } from '../../../../core/utilities/source.mjs';
import { runTool } from '../../../../core/execution/tools.mjs';
import { detectCase } from '../../../../core/utilities/naming.mjs';
import { matchAny } from '../../../../core/utilities/glob.mjs';
import { measureSuffixes, measurePlacement, measureLayerRules, inferFeatures } from '../../../../core/utilities/conventions.mjs';
import { readModules, includedBuilds, readPlatform, readLibraries, platformNotes, gradleSources, isBuildLogic, isTest } from './gradle.mjs';
import { extractKotlinApi, extractKotlinModels } from '../extractors/kotlin-api.mjs';
import { extractAndroidUi } from '../extractors/android-ui.mjs';

const VERSION = '0.2.0';
const GENERATED = ['**/build/**', '**/generated/**', '**/R.java', '**/BuildConfig.java', '**/*_Impl.kt', '**/*_Factory.java', '**/Hilt_*.java', '**/*.pb.kt', '**/*.g.kt', '**/GeneratedPluginRegistrant.*'];
const SRC_EXT = /\.(kt|kts|java)$/;

const join = (root, rel) => (root && root !== '.' ? `${root}/${rel}` : rel);
const under = (root, rel) => (!root || root === '.' ? true : rel === root || rel.startsWith(root + '/'));
const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.');

const DECL_RE = /(^|[\s;}])((?:(?:public|private|internal|protected|open|abstract|sealed|data|enum|annotation|inner|value|final|static|fun|expect|actual|non-sealed)\s+)*)(class|interface|object|@interface|record)\s+([A-Za-z_]\w*)/g;

/** What a type is, from its supertypes and annotations first and its name second. */
function roleOf({ name, kind, supertypes, annotations, header, body }) {
  const is = (re) => supertypes.some((s) => re.test(s)) || re.test(name);
  if (is(/Activity$/)) return 'activity';
  if (is(/Fragment$/)) return 'fragment';
  if (/@HiltViewModel\b/.test(annotations) || is(/ViewModel$/)) return 'viewmodel';
  if (/@Dao\b/.test(annotations) || /Dao$/.test(name)) return 'dao';
  if (/@Entity\b/.test(annotations)) return 'entity';
  if (/@Database\b/.test(annotations) || supertypes.includes('RoomDatabase')) return 'database';
  if (/@(?:Module|BindingContainer)\b/.test(annotations)) return 'di_module';
  if (supertypes.some((s) => /^(?:NavKey)$/.test(s))) return 'route';
  if (supertypes.some((s) => /^(?:Coroutine|Listenable)?Worker$/.test(s))) return 'worker';
  if (supertypes.includes('BroadcastReceiver') || supertypes.includes('GlanceAppWidgetReceiver')) return 'receiver';
  if (supertypes.includes('GlanceAppWidget')) return 'widget';
  if (supertypes.includes('Application') || /@HiltAndroidApp\b/.test(annotations)) return 'application';
  if (/Repository(Impl)?$/.test(name)) return 'repository';
  if (/Data[sS]ource(Impl)?$/.test(name)) return 'datasource';
  if (/(?:UseCase|Interactor)(Impl)?$/.test(name)) return 'usecase';
  if (/(?:Api|Service|Client)(Impl)?$/.test(name) && (/@(GET|POST|PUT|PATCH|DELETE|HTTP)\s*\(/.test(body) || /\b(?:HttpClient|OkHttpClient|ApolloClient)\b/.test(header + body))) return 'api';
  if (supertypes.some((s) => /Service$/.test(s)) || /Service$/.test(name)) return 'service';
  if (supertypes.some((s) => /Adapter$/.test(s)) || /Adapter$/.test(name)) return 'adapter';
  if (/(?:UiState|ScreenState|ViewState|State)$/.test(name) && kind !== 'object') return 'state';
  if (/(?:Dto|DTO|Response|Request|Payload|Json)$/.test(name)) return 'model';
  return null;
}

function classify(content, relPath) {
  const code = stripCLike(content);
  const raw = stripCLike(content, { keepStrings: true });
  const test = isTest(relPath);
  const declarations = [];
  DECL_RE.lastIndex = 0;
  let m;
  while ((m = DECL_RE.exec(code)) !== null) {
    const name = m[4];
    const at = m.index + m[1].length;
    const { header, supertypes } = typeHeader(code, m.index + m[0].length, { language: relPath.endsWith('.java') ? 'java' : 'kotlin' });
    const role = test ? null : roleOf({ name, kind: m[3], supertypes, annotations: annotationsBefore(code, at), header, body: raw.slice(at, at + 20000) });
    declarations.push({ name, kind: m[3], line: lineAt(code, at), role, extends: supertypes[0] ?? null, implements: supertypes });
  }
  // Composables: @Composable fun OrdersScreen(. Previews are not part of the app.
  for (const cm of code.matchAll(/@Composable\b((?:\s*@\w+(?:\((?:[^()]|\([^()]*\))*\))?)*)\s*((?:(?:private|internal|public|override|actual|expect|inline)\s+)*)fun\s+(?:<[^>]*>\s*)?(?:\w+\.)?([A-Z]\w*)\s*\(/g)) {
    if (/@\w*Preview\w*/.test(cm[1] + annotationsBefore(code, cm.index))) continue;
    const screen = /(Screen|Page)$/.test(cm[3]);
    if (!screen && /private/.test(cm[2])) continue;
    declarations.push({ name: cm[3], kind: 'function', line: lineAt(code, cm.index), role: test ? null : screen ? 'screen' : 'composable' });
  }
  const file = relPath.slice(relPath.lastIndexOf('/') + 1).replace(/\.(?:android|ios|jvm|desktop|common|native|js|wasmJs)(?=\.kt$)/, '').replace(SRC_EXT, '');
  const named = declarations.find((d) => d.name === file);
  // The file's own type decides. ShopDatabase.kt is not a DAO because a DAO is declared in it too.
  const primary = named ?? declarations.find((d) => d.role) ?? null;
  return { declarations, roles: [...new Set(declarations.map((d) => d.role).filter(Boolean))], primary_role: primary?.role ?? null, primary_declaration: primary?.name ?? declarations[0]?.name ?? null };
}

const SUFFIXES = { viewmodel: ['ViewModel'], repository: ['Repository', 'Repo'], datasource: ['DataSource', 'Datasource'], usecase: ['UseCase', 'Interactor'], activity: ['Activity'], fragment: ['Fragment'], screen: ['Screen', 'Page'], dao: ['Dao'], worker: ['Worker'] };
const PLACEMENT = {
  viewmodel: ['**/presentation/**', '**/ui/**', '**/viewmodel/**', '**/feature/**', '**/features/**'],
  screen: ['**/presentation/**', '**/ui/**', '**/feature/**', '**/features/**'],
  fragment: ['**/presentation/**', '**/ui/**', '**/feature/**', '**/features/**'],
  repository: ['**/data/repository/**', '**/data/**', '**/domain/repository/**', '**/repository/**'],
  datasource: ['**/data/**'],
  usecase: ['**/domain/usecase/**', '**/domain/**', '**/usecase/**'],
  dao: ['**/database/**', '**/data/**'],
};
const LAYERS = { presentation: ['presentation', 'ui', 'feature', 'features'], domain: ['domain'], data: ['data'], data_sources: ['datasource', 'datasources', 'remote', 'local', 'network', 'database'] };
const LAYER_RULES = [
  { from: 'domain', to: 'data', reason: 'The domain layer must not depend on data implementations.' },
  { from: 'domain', to: 'presentation', reason: 'The domain layer must not depend on the UI.' },
  { from: 'domain', to: 'android.', reason: 'Keep the domain layer free of Android framework classes, so it can be tested and shared.' },
  { from: 'data', to: 'presentation', reason: 'The data layer must not depend on the UI.' },
  { from: 'presentation', to: 'data_sources', reason: 'UI talks to repositories or use cases, not data sources.' },
];
const UI_ROLES = new Set(['activity', 'fragment', 'viewmodel', 'screen']);
const LAYER_MODULES = new Set(['api', 'impl', 'ui', 'data', 'domain', 'presentation', 'public', 'internal', 'navigation', 'testing', 'test', 'common', 'core', 'model', 'wiring', 'demo']);

/** Kotlin and Java files of the app itself: no generated code, no build logic. */
function sources(ctx, comp, { tests = false } = {}) {
  return ctx.files.filter((f) => under(comp.root, f) && /\.(kt|java)$/.test(f) && !matchAny(GENERATED, f) && !isBuildLogic(f) && (tests || !isTest(f)));
}

/** [{ path, role, imports }] for convention checks, read once per project context. */
const described = new WeakMap();
function describe(ctx, comp) {
  const cache = described.get(ctx) ?? new Map();
  described.set(ctx, cache);
  if (!cache.has(comp.root)) {
    cache.set(comp.root, sources(ctx, comp).map((p) => {
      const text = ctx.read(p) ?? '';
      return { path: p, role: classify(text, p).primary_role, imports: adapter.extractImports(text) };
    }));
  }
  return cache.get(comp.root);
}

const adapter = {
  id: 'android',
  version: VERSION,

  detectProject(ctx) {
    const settings = ctx.files.filter((f) => /(^|\/)settings\.gradle(\.kts)?$/.test(f) && f.split('/').length <= 6);
    const builds = new Set(settings.flatMap((s) => includedBuilds(ctx.read(s) ?? '').map((b) => join(dirOf(s), b))));
    const usesPlugin = (text) => /com\.android\.(application|library|dynamic-feature|test|kotlin\.multiplatform\.library)|(^|\s)android(?:Library)?\s*\{/.test(text);
    const gradleOf = (dir) => ['build.gradle.kts', 'build.gradle'].map((f) => ctx.read(join(dir, f)) ?? '').join('\n');
    const comps = [];
    for (const s of settings) {
      const root = dirOf(s);
      // Convention plugins have their own settings file, but they are not an app.
      if (builds.has(root) || isBuildLogic(s)) continue;
      const text = ctx.read(s) ?? '';
      const modules = readModules(text);
      const isAndroid =
        usesPlugin([root, join(root, 'app')].map(gradleOf).join('\n')) ||
        modules.some((mod) => usesPlugin(gradleOf(join(root, mod)))) ||
        ctx.files.some((f) => under(root, f) && f.endsWith('AndroidManifest.xml'));
      if (!isAndroid) continue;
      comps.push({
        technology: 'android',
        root,
        role: 'application',
        name: (text.match(/rootProject\.name\s*=\s*["']([^"']+)["']/) ?? [])[1] ?? (root === '.' ? null : root.split('/').pop()),
        confidence: 'high',
        evidence: [`${s} declares ${modules.length} module(s)`, 'Android Gradle plugin or AndroidManifest.xml found'],
        modules,
        claims: [],
      });
    }
    // A small project may have no settings file at all.
    if (!comps.length) {
      for (const f of ctx.files.filter((x) => /(^|\/)build\.gradle(\.kts)?$/.test(x) && x.split('/').length <= 4 && !isBuildLogic(x))) {
        const root = dirOf(f);
        if (settings.some((s) => under(dirOf(s), f)) || !/com\.android\.application/.test(ctx.read(f) ?? '')) continue;
        comps.push({ technology: 'android', root, role: 'application', name: root === '.' ? null : root.split('/').pop(), confidence: 'medium', evidence: [`${f} applies com.android.application`], modules: [], claims: [] });
      }
    }
    return comps;
  },

  ownsFile(rel, comp) {
    return under(comp.root, rel) && (SRC_EXT.test(rel) || /\/(?:res|composeResources)\//.test(rel) || rel.endsWith('AndroidManifest.xml') || /\.gradle(\.kts)?$/.test(rel));
  },

  platformVersions: (ctx, comp) => readPlatform(ctx, comp.root),

  isTestFile: isTest,

  codeViews: (text, relPath) => (/\.(kts?|java|gradle)$/.test(relPath) ? { code: stripCLike(text), strings: stripCLike(text, { keepStrings: true }) } : null),

  /** src/main/kotlin/com/a/B.kt -> src/test/kotlin/com/a/BTest.kt, or androidTest for screens. */
  testPathFor(rel, declaration) {
    const ui = ['screen', 'activity', 'fragment'].includes(declaration.role);
    const dir = rel.slice(0, rel.lastIndexOf('/')).replace(/\/src\/(\w*)Main\//, '/src/$1Test/').replace(/\/src\/main\//, ui ? '/src/androidTest/' : '/src/test/');
    return isTest(`${dir}/x`) ? `${dir}/${declaration.name}Test.${rel.endsWith('.java') ? 'java' : 'kt'}` : null;
  },

  /** Only package folders follow the directory convention: not modules (feature-orders) or source sets (commonMain). */
  namesDirectory(dir) {
    return /(^|\/)src\/\w+\/(?:java|kotlin)\//.test(dir);
  },

  generatedFiles() {
    return GENERATED;
  },

  scanStructure(ctx, comp) {
    const files = ctx.files.filter((f) => under(comp.root, f));
    const code = files.filter((f) => /\.(kt|java)$/.test(f) && !matchAny(GENERATED, f));
    const composables = sources(ctx, comp).filter((f) => f.endsWith('.kt') && /@Composable\b/.test(ctx.read(f) ?? '')).length;
    const layouts = files.filter((f) => /\/res\/layout[^/]*\//.test(f)).length;
    const sets = [...new Set(code.map((f) => f.match(/\/src\/(\w+)\//)?.[1]).filter(Boolean))].sort();
    return {
      modules: comp.modules ?? [],
      platform: readPlatform(ctx, comp.root),
      ui_toolkit: composables && layouts ? 'compose_and_views' : composables ? 'compose' : layouts ? 'views' : 'unknown',
      source_sets: sets,
      source_files: code.length,
      kotlin_files: code.filter((f) => f.endsWith('.kt')).length,
      java_files: code.filter((f) => f.endsWith('.java')).length,
      test_files: code.filter(isTest).length,
      resource_files: files.filter((f) => /\/(?:res|composeResources)\//.test(f)).length,
    };
  },

  detectArchitecture(ctx, comp) {
    const src = sources(ctx, comp);
    const has = (names) => src.filter((f) => f.split('/').slice(0, -1).some((s) => names.includes(s))).length;
    const features = adapter.identifyFeatures(ctx, comp);
    const organization = features.some((f) => f.detection === 'detected') ? 'feature_first' : has(['ui', 'presentation']) && has(['data']) ? 'layer_first' : 'unknown';
    const [ui, domain, data] = [has(LAYERS.presentation), has(LAYERS.domain), has(LAYERS.data)];
    const viewModels = describe(ctx, comp).filter((f) => f.role === 'viewmodel').length;
    if (ui && domain && data) return { pattern: 'clean_architecture', organization, confidence: 'medium', evidence: [`UI (${ui} files), domain (${domain}) and data (${data}) layers exist`, ...(viewModels ? [`${viewModels} ViewModel file(s)`] : [])] };
    if (ui && data && viewModels) return { pattern: 'mvvm', organization, confidence: 'medium', evidence: [`UI (${ui} files) and data (${data}) layers with ${viewModels} ViewModel file(s), no domain layer`] };
    if (viewModels) return { pattern: 'mvvm', organization, confidence: 'low', evidence: [`${viewModels} ViewModel file(s) found`] };
    return { pattern: 'unknown', organization, confidence: 'low', evidence: [] };
  },

  detectDependencies(ctx, comp) {
    return { ...readLibraries(ctx, comp.root), platform: readPlatform(ctx, comp.root) };
  },

  classifyFile(content, relPath) {
    return classify(content, relPath);
  },

  /** Kotlin/Java imports become package paths ("com/acme/orders/data/OrderApi") so layer rules can match segments. */
  extractImports(content, relPath) {
    const code = stripCLike(content);
    const out = [];
    for (const m of code.matchAll(/^[ \t]*import\s+(?:static\s+)?([\w.]+)(?:\.\*)?/gm)) {
      out.push({ line: lineAt(code, m.index), raw: m[1], target: m[1].replace(/\./g, '/'), external: /^(java|javax|kotlin|kotlinx|android|androidx|com\.google|org\.jetbrains)\./.test(m[1]), kind: 'import' });
    }
    return out;
  },

  identifyFeatures(ctx, comp) {
    const features = new Map();
    const add = (id, p) => features.set(id, (features.get(id) ?? new Set()).add(p));
    for (const mod of comp.modules ?? []) {
      // feature/orders/impl, features/orders, feature-orders, orders/feature: api and impl are one feature.
      const segs = mod.split('/');
      const at = segs.findIndex((s) => /^features?$/.test(s));
      const flat = segs.findIndex((s) => /^features?[-_]\w/.test(s));
      if (at >= 0 && segs[at + 1]) {
        const names = segs.slice(at + 1);
        const end = names.findIndex((s, i) => i > 0 && LAYER_MODULES.has(s));
        const own = end < 0 ? names : names.slice(0, end);
        add(own.join('-'), join(comp.root, [...segs.slice(0, at + 1), ...own].join('/')));
      } else if (flat >= 0) add(segs[flat].replace(/^features?[-_]/, '').replace(/[-_](?:api|impl|ui|data|domain)$/, ''), join(comp.root, segs.slice(0, flat + 1).join('/')));
    }
    const roots = [...features.values()].flatMap((s) => [...s]);
    for (const f of sources(ctx, comp, { tests: true })) {
      if (roots.some((p) => under(p, f))) continue;
      const m = f.match(/^(.*\/(?:feature|features)\/([\w]+))\//);
      if (m && f.includes('/src/') && m[1].includes('/src/')) add(m[2], m[1]);
    }
    if (features.size) return [...features].map(([id, paths]) => ({ id, name: id, technology: 'android', paths: [...paths].sort(), detection: 'detected' }));
    return inferFeatures(describe(ctx, comp), UI_ROLES).map((f) => ({ ...f, name: f.id, technology: 'android', detection: 'inferred' }));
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
    const base = (f) => f.slice(f.lastIndexOf('/') + 1).split('.')[0];
    const pascal = files.filter((f) => detectCase(base(f.path)) === 'PascalCase').length;
    const withExt = Object.fromEntries(Object.entries(SUFFIXES).map(([role, list]) => [role, list.map((s) => `${s}${files.some((f) => f.role === role && f.path.endsWith('.java')) && !files.some((f) => f.role === role && f.path.endsWith('.kt')) ? '.java' : '.kt'}`)]));
    const suffixes = measureSuffixes(files, withExt);
    const placement = measurePlacement(files, PLACEMENT);
    const naming = { files: 'PascalCase', classes: 'PascalCase', methods: 'camelCase', variables: 'camelCase', directories: 'lowercase', ...(Object.keys(suffixes.suffixes).length ? { suffixes: suffixes.suffixes } : {}) };
    const arch = adapter.detectArchitecture(ctx, comp);
    const architecture = { pattern: arch.pattern };
    const evidence = { 'naming.files': files.length ? `${pascal} of ${files.length} Kotlin/Java files use PascalCase` : 'Kotlin/Java default', ...suffixes.evidence, ...placement.evidence };
    if (['clean_architecture', 'mvvm'].includes(arch.pattern)) {
      const measured = measureLayerRules(files, LAYERS, LAYER_RULES);
      if (measured.rules.length) {
        architecture.layers = LAYERS;
        architecture.forbidden_dependencies = measured.rules;
      }
      if (measured.evidence.length) evidence['architecture.forbidden_dependencies'] = measured.evidence.join('; ');
    }
    return {
      naming,
      structure: { placement: placement.placement },
      architecture,
      provenance: { 'naming.files': files.length ? 'detected' : 'default', ...suffixes.provenance, ...placement.provenance, ...(architecture.forbidden_dependencies ? { 'architecture.forbidden_dependencies': 'inferred' } : {}) },
      evidence,
    };
  },

  /** Consumed APIs: Retrofit interfaces (Kotlin, Java), Ktor and OkHttp calls, and their DTOs. opts.featureOf(path) maps files to features. */
  extractApiEndpoints(ctx, comp, opts = {}) {
    const files = sources(ctx, comp)
      .map((p) => ({ path: p, text: ctx.read(p), feature: opts.featureOf?.(p) ?? null }))
      .filter((x) => x.text != null);
    const gradle = ctx.files.filter((f) => under(comp.root, f) && /build\.gradle(\.kts)?$/.test(f)).map((p) => ({ path: p, text: ctx.read(p) ?? '' }));
    return { technology: 'android', direction: 'consumed', ...extractKotlinApi(files, { gradle }) };
  },

  extractModels(ctx, comp) {
    const files = sources(ctx, comp).map((p) => ({ path: p, code: stripCLike(ctx.read(p) ?? '', { keepStrings: true }) }));
    return extractKotlinModels(files);
  },

  documentationFacts(ctx, comp) {
    const p = readPlatform(ctx, comp.root);
    const jdk = Number(String(p.android_gradle_plugin ?? '').split('.')[0]) >= 8 ? 'JDK 17 or later' : 'JDK 17 (or the version required by the Android Gradle plugin)';
    const wrapper = ctx.exists(comp.root === '.' ? 'gradlew' : `${comp.root}/gradlew`) ? './gradlew' : 'gradle';
    return {
      technology: 'android',
      name: comp.name,
      prerequisites: [jdk, `Android SDK${p.compile_sdk ? ` platform ${p.compile_sdk}` : ''} (Android Studio recommended)`, ...(p.min_sdk ? [`A device or emulator with API level ${p.min_sdk} or later`] : [])],
      commands: [
        { purpose: 'Build a debug APK', command: `${wrapper} assembleDebug` },
        { purpose: 'Unit tests', command: `${wrapper} test` },
        { purpose: 'Android Lint', command: `${wrapper} lint` },
        { purpose: 'Install on a device', command: `${wrapper} installDebug` },
      ],
      environment: [],
      debugging: ['Logcat in Android Studio, or `adb logcat`.', 'Layout Inspector and Profiler in Android Studio.'],
      test_dirs: [],
      sources: gradleSources(ctx, comp.root).filter((f) => !f.endsWith('.properties')),
    };
  },

  /** Facts for AI reviewers: SDK levels, tools and the platform changes that apply to them. */
  generatePlatformContext(ctx, comp) {
    const p = readPlatform(ctx, comp.root);
    const { categories } = readLibraries(ctx, comp.root);
    const facts = Object.entries(p).map(([k, v]) => `${k} = ${v === true ? 'yes' : v}`).join(', ');
    const libs = Object.entries(categories).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v.join(', ')}`).join('; ');
    return [`android at ${comp.root}${facts ? ` (${facts})` : ''}`, libs && `Libraries: ${libs}`, ...platformNotes(p, categories).map((n) => `- ${n}`)].filter(Boolean).join('\n');
  },

  /** Kotlin and Java files of one package use each other without imports: link files by type name. */
  linksByType: true,

  extractUi(ctx, comp) {
    const files = ctx.files.filter((f) => under(comp.root, f) && (/\.(kt|java)$/.test(f) || /\/(?:res|composeResources)\//.test(f) || f.endsWith('AndroidManifest.xml')) && !isTest(f) && !isBuildLogic(f) && !matchAny(GENERATED, f));
    return extractAndroidUi(ctx, files);
  },

  runStaticChecks(ctx, comp, files) {
    const checks = [
      { id: 'android.lint', name: 'Android Lint', status: 'skipped', reason: 'Android Lint runs through Gradle, which executes project build scripts. Run ./gradlew lint locally or in CI.' },
      { id: 'android.gradle-test', name: 'Gradle tests', status: 'skipped', reason: 'Tests execute project code and are never run automatically.' },
    ];
    const findings = [];
    const kt = files.filter((f) => f.endsWith('.kt') && under(comp.root, f));
    if (!kt.length) {
      checks.push({ id: 'android.ktlint', name: 'ktlint', status: 'skipped', reason: 'No Kotlin files in scope.' });
      return { checks, findings };
    }
    const r = runTool('ktlint', ['--reporter=json', ...kt], { cwd: ctx.projectRoot });
    if (r.status === 'missing') checks.push({ id: 'android.ktlint', name: 'ktlint', status: 'skipped', reason: 'ktlint is not installed or not on PATH.' });
    else if (r.status !== 'ok') checks.push({ id: 'android.ktlint', name: 'ktlint', status: 'error', reason: r.stderr.slice(0, 300) });
    else {
      let n = 0;
      try {
        for (const file of JSON.parse(r.stdout || '[]')) {
          for (const e of file.errors ?? []) {
            findings.push({ rule_id: null, category: 'formatting', severity: 'low', file: file.file.replace(/\\/g, '/'), line: e.line, title: `ktlint: ${e.rule}`, description: e.message, evidence: e.rule, expected: 'ktlint clean', actual: e.message, suggested_fix: 'Run ktlint --format on the file.', introduced_by_change: null, source: 'tool' });
            n++;
          }
        }
        checks.push({ id: 'android.ktlint', name: 'ktlint', status: n ? 'failed' : 'passed', findings: n, files: kt.length });
      } catch {
        checks.push({ id: 'android.ktlint', name: 'ktlint', status: 'error', reason: 'Could not parse ktlint JSON output.' });
      }
    }
    return { checks, findings };
  },
};

export default adapter;
