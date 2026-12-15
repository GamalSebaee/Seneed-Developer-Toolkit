// AndroidAdapter: native Android (Kotlin / Java) support.
// V1 scope: project + module detection, conventions, features, naming,
// resource naming, package-layer rules, and optional ktlint/detekt.
// Gradle-based tools (Android Lint, unit tests) execute project build scripts and are never run automatically.
import { stripCLike, lineAt } from '../../../../core/utilities/source.mjs';
import { runTool } from '../../../../core/execution/tools.mjs';
import { detectCase } from '../../../../core/utilities/naming.mjs';
import { matchAny } from '../../../../core/utilities/glob.mjs';
import { extractKotlinApi, extractKotlinModels } from '../extractors/kotlin-api.mjs';
import { extractAndroidUi } from '../extractors/android-ui.mjs';

const VERSION = '0.1.0';
const GENERATED = ['**/build/**', '**/generated/**', '**/R.java', '**/BuildConfig.java', '**/*_Impl.kt', '**/*_Factory.java', '**/Hilt_*.java'];
const SRC_EXT = /\.(kt|kts|java)$/;

const join = (root, rel) => (root && root !== '.' ? `${root}/${rel}` : rel);
const under = (root, rel) => (!root || root === '.' ? true : rel === root || rel.startsWith(root + '/'));
const strip = (root, rel) => (!root || root === '.' ? rel : rel.slice(root.length + 1));
const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.');

const DECL_RE = /(^|[\s;}])((?:(?:public|private|internal|protected|open|abstract|sealed|data|enum|annotation|inner|value|final|static)\s+)*)(class|interface|object|@interface)\s+([A-Za-z_][\w]*)([^{\n]*)/g;

function roleOf(name, header, content) {
  const sup = (header.match(/:\s*([\w.]+)/)?.[1] ?? header.match(/extends\s+([\w.]+)/)?.[1] ?? '').split('.').pop();
  if (/Activity$/.test(sup) || /Activity$/.test(name)) return 'activity';
  if (/Fragment$/.test(sup) || /Fragment$/.test(name)) return 'fragment';
  if (/ViewModel$/.test(sup) || /ViewModel$/.test(name)) return 'viewmodel';
  if (/Repository(Impl)?$/.test(name)) return 'repository';
  if (/(DataSource|Datasource)(Impl)?$/.test(name)) return 'datasource';
  if (/UseCase$/.test(name)) return 'usecase';
  if (/(Dao)$/.test(name)) return 'dao';
  if (/(Api|Service)$/.test(name) && /@(GET|POST|PUT|PATCH|DELETE)\(/.test(content)) return 'api';
  if (/Service$/.test(sup) || /Service$/.test(name)) return 'service';
  if (/Adapter$/.test(name)) return 'adapter';
  return null;
}

function classify(content, relPath) {
  const code = stripCLike(content);
  const declarations = [];
  DECL_RE.lastIndex = 0;
  let m;
  while ((m = DECL_RE.exec(code)) !== null) {
    const name = m[4];
    const at = m.index + m[1].length;
    declarations.push({ name, kind: m[3], line: lineAt(code, at), role: roleOf(name, m[5], content) });
  }
  // Composable screens: @Composable fun OrdersScreen(
  for (const cm of code.matchAll(/@Composable[\s\S]{0,80}?fun\s+([A-Z]\w*(?:Screen|Page))\s*\(/g)) {
    declarations.push({ name: cm[1], kind: 'function', line: lineAt(code, cm.index), role: 'screen' });
  }
  const file = relPath.slice(relPath.lastIndexOf('/') + 1).replace(SRC_EXT, '');
  const named = declarations.find((d) => d.name === file);
  const primary = (named?.role ? named : null) ?? declarations.find((d) => d.role) ?? null;
  return { declarations, roles: [...new Set(declarations.map((d) => d.role).filter(Boolean))], primary_role: primary?.role ?? null, primary_declaration: primary?.name ?? declarations[0]?.name ?? null };
}

function gradleText(ctx, root) {
  return ['build.gradle.kts', 'build.gradle', 'app/build.gradle.kts', 'app/build.gradle'].map((f) => ctx.read(join(root, f)) ?? '').join('\n');
}

const adapter = {
  id: 'android',
  version: VERSION,

  detectProject(ctx) {
    const settings = ctx.files.filter((f) => /(^|\/)settings\.gradle(\.kts)?$/.test(f) && f.split('/').length <= 4);
    const comps = [];
    for (const s of settings) {
      const root = dirOf(s);
      const text = ctx.read(s) ?? '';
      const modules = [...text.matchAll(/["']:([\w:.-]+)["']/g)].map((x) => x[1].replace(/:/g, '/'));
      const isAndroid =
        /com\.android\.(application|library)|android\s*\{/.test(gradleText(ctx, root)) ||
        modules.some((mod) => /com\.android\.(application|library)|android\s*\{/.test((ctx.read(join(root, `${mod}/build.gradle.kts`)) ?? '') + (ctx.read(join(root, `${mod}/build.gradle`)) ?? ''))) ||
        ctx.files.some((f) => under(root, f) && f.endsWith('AndroidManifest.xml'));
      if (!isAndroid) continue;
      comps.push({
        technology: 'android',
        root,
        role: 'application',
        name: (text.match(/rootProject\.name\s*=\s*["']([^"']+)["']/) ?? [])[1] ?? root.split('/').pop(),
        confidence: 'high',
        evidence: [`${s} declares ${modules.length} module(s)`, 'Android Gradle plugin or AndroidManifest.xml found'],
        modules,
        claims: [],
      });
    }
    return comps;
  },

  ownsFile(rel, comp) {
    return under(comp.root, rel) && (SRC_EXT.test(rel) || /\/res\//.test(rel) || rel.endsWith('AndroidManifest.xml') || /\.gradle(\.kts)?$/.test(rel));
  },

  generatedFiles() {
    return GENERATED;
  },

  scanStructure(ctx, comp) {
    const files = ctx.files.filter((f) => under(comp.root, f));
    return {
      modules: comp.modules ?? [],
      source_files: files.filter((f) => SRC_EXT.test(f) && !/\.kts$/.test(f)).length,
      kotlin_files: files.filter((f) => f.endsWith('.kt')).length,
      java_files: files.filter((f) => f.endsWith('.java')).length,
      resource_files: files.filter((f) => /\/res\//.test(f)).length,
    };
  },

  detectArchitecture(ctx, comp) {
    const src = ctx.files.filter((f) => under(comp.root, f) && /\.(kt|java)$/.test(f));
    const seg = (s) => src.filter((f) => f.includes(`/${s}/`)).length;
    const [p, d, da] = [seg('presentation') + seg('ui'), seg('domain'), seg('data')];
    if (p && d && da) return { pattern: 'clean_architecture', organization: 'unknown', confidence: 'medium', evidence: ['presentation/ui, domain and data packages exist'] };
    if (src.some((f) => /ViewModel\.(kt|java)$/.test(f))) return { pattern: 'mvvm', organization: 'unknown', confidence: 'low', evidence: ['ViewModel classes found'] };
    return { pattern: 'unknown', organization: 'unknown', confidence: 'low', evidence: [] };
  },

  detectDependencies(ctx, comp) {
    const text = ctx.files
      .filter((f) => under(comp.root, f) && /(build\.gradle(\.kts)?|libs\.versions\.toml)$/.test(f))
      .map((f) => ctx.read(f) ?? '')
      .join('\n');
    const has = (re) => re.test(text);
    const categories = {};
    const add = (cat, v, re) => has(re) && (categories[cat] ??= []).push(v);
    add('ui', 'jetpack_compose', /compose/i);
    add('dependency_injection', 'hilt', /hilt/i);
    add('dependency_injection', 'koin', /koin/i);
    add('dependency_injection', 'dagger', /dagger/i);
    add('networking', 'retrofit', /retrofit/i);
    add('networking', 'okhttp', /okhttp/i);
    add('networking', 'ktor', /ktor/i);
    add('storage', 'room', /androidx\.room|room-runtime|\broom\b/i);
    add('storage', 'datastore', /datastore/i);
    add('async', 'coroutines', /kotlinx-coroutines|coroutines/i);
    add('testing', 'junit', /junit/i);
    add('testing', 'mockk', /mockk/i);
    add('linting', 'detekt', /detekt/i);
    add('linting', 'ktlint', /ktlint/i);
    return { categories, primary: Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, v[0]])) };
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
    for (const mod of comp.modules ?? []) {
      const m = mod.match(/^(?:feature|features)[/_-]([\w-]+)$/);
      if (m) features.set(m[1], [join(comp.root, mod)]);
    }
    if (!features.size) {
      for (const f of ctx.files.filter((x) => under(comp.root, x) && /\.(kt|java)$/.test(x))) {
        const m = f.match(/^(.*\/(?:feature|features)\/([\w]+))\//);
        if (m && !features.has(m[2])) features.set(m[2], [m[1]]);
      }
    }
    return [...features.entries()].map(([id, paths]) => ({ id, name: id, technology: 'android', paths, detection: 'detected' }));
  },

  identifyComponents(ctx, comp, files) {
    const list = files ?? ctx.files.filter((f) => under(comp.root, f) && /\.(kt|java)$/.test(f) && !matchAny(GENERATED, f));
    return list.flatMap((f) => {
      const c = ctx.read(f);
      return c == null ? [] : classify(c, f).declarations.map((d) => ({ file: f, ...d }));
    });
  },

  detectConventions(ctx, comp) {
    const src = ctx.files.filter((f) => under(comp.root, f) && /\.(kt|java)$/.test(f) && !matchAny(GENERATED, f));
    const pascal = src.filter((f) => detectCase(f.slice(f.lastIndexOf('/') + 1).replace(SRC_EXT, '')) === 'PascalCase').length;
    const naming = { files: 'PascalCase', classes: 'PascalCase', methods: 'camelCase', variables: 'camelCase', directories: 'lowercase' };
    const arch = adapter.detectArchitecture(ctx, comp);
    const architecture = { pattern: arch.pattern };
    if (arch.pattern === 'clean_architecture') {
      architecture.layers = { presentation: ['presentation', 'ui'], domain: ['domain'], data: ['data'], data_sources: ['datasource', 'datasources', 'remote', 'local'] };
      architecture.forbidden_dependencies = [
        { from: 'domain', to: 'data', reason: 'The domain layer must not depend on data implementations.' },
        { from: 'domain', to: 'presentation', reason: 'The domain layer must not depend on the UI.' },
        { from: 'presentation', to: 'data_sources', reason: 'UI talks to repositories or use cases, not data sources.' },
      ];
    }
    return {
      naming,
      structure: { placement: {} },
      architecture,
      provenance: { 'naming.files': src.length ? 'detected' : 'default', ...(architecture.forbidden_dependencies ? { 'architecture.forbidden_dependencies': 'inferred' } : {}) },
      evidence: { 'naming.files': src.length ? `${pascal} of ${src.length} Kotlin/Java files use PascalCase` : 'Kotlin/Java default' },
    };
  },

  /** Consumed APIs: Retrofit interfaces (Kotlin, Java) and their DTOs. opts.featureOf(path) maps files to features. */
  extractApiEndpoints(ctx, comp, opts = {}) {
    const files = ctx.files
      .filter((f) => under(comp.root, f) && /\.(kt|java)$/.test(f) && !matchAny(GENERATED, f))
      .map((p) => ({ path: p, text: ctx.read(p), feature: opts.featureOf?.(p) ?? null }))
      .filter((x) => x.text != null);
    const gradle = ctx.files.filter((f) => under(comp.root, f) && /build\.gradle(\.kts)?$/.test(f)).map((p) => ({ path: p, text: ctx.read(p) ?? '' }));
    return { technology: 'android', direction: 'consumed', ...extractKotlinApi(files, { gradle }) };
  },

  extractModels(ctx, comp) {
    const files = ctx.files.filter((f) => under(comp.root, f) && /\.(kt|java)$/.test(f) && !matchAny(GENERATED, f)).map((p) => ({ path: p, code: stripCLike(ctx.read(p) ?? '', { keepStrings: true }) }));
    return extractKotlinModels(files);
  },

  documentationFacts(ctx, comp) {
    const gradle = gradleText(ctx, comp.root);
    const sdk = gradle.match(/compileSdk(?:Version)?\s*=?\s*(\d+)/)?.[1];
    const wrapper = ctx.exists(comp.root === '.' ? 'gradlew' : `${comp.root}/gradlew`) ? './gradlew' : 'gradle';
    return {
      technology: 'android',
      name: comp.name,
      prerequisites: ['JDK 17 (or the version required by the Android Gradle plugin)', `Android SDK${sdk ? ` platform ${sdk}` : ''} (Android Studio recommended)`],
      commands: [
        { purpose: 'Build a debug APK', command: `${wrapper} assembleDebug` },
        { purpose: 'Unit tests', command: `${wrapper} test` },
        { purpose: 'Android Lint', command: `${wrapper} lint` },
        { purpose: 'Install on a device', command: `${wrapper} installDebug` },
      ],
      environment: [],
      debugging: ['Logcat in Android Studio, or `adb logcat`.', 'Layout Inspector and Profiler in Android Studio.'],
      test_dirs: [],
      sources: ctx.files.filter((f) => f.startsWith(comp.root === '.' ? '' : comp.root + '/') && /build\.gradle(\.kts)?$/.test(f)),
    };
  },

  extractUi(ctx, comp) {
    const files = ctx.files.filter((f) => under(comp.root, f) && (/\.(kt|java)$/.test(f) || /\/res\//.test(f) || f.endsWith('AndroidManifest.xml')) && !/\/src\/(test|androidTest)\//.test(f) && !matchAny(GENERATED, f));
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
