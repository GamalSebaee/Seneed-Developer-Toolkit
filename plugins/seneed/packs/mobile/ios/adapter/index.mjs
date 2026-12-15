// IOSAdapter: native iOS (Swift / Objective-C) support.
// V1 scope: Xcode project/workspace/SwiftPM detection, conventions, naming,
// classification, and optional SwiftLint / SwiftFormat (lint-only).
// Xcode builds and tests execute project code and are never run automatically.
import { stripCLike, lineAt } from '../../../../core/utilities/source.mjs';
import { runTool } from '../../../../core/execution/tools.mjs';
import { detectCase } from '../../../../core/utilities/naming.mjs';
import { matchAny } from '../../../../core/utilities/glob.mjs';
import { extractSwiftApi, extractSwiftModels } from '../extractors/swift-api.mjs';
import { extractSwiftUi } from '../extractors/swift-ui.mjs';

const VERSION = '0.1.0';
const GENERATED = ['**/Pods/**', '**/DerivedData/**', '**/*.generated.swift', '**/R.generated.swift', '**/Generated/**', '**/.build/**'];
const SRC = /\.(swift|m|mm|h)$/;

const under = (root, rel) => (!root || root === '.' ? true : rel === root || rel.startsWith(root + '/'));
const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.');

const DECL_RE = /(^|[\s;}])((?:(?:public|private|fileprivate|internal|open|final|indirect)\s+)*)(class|struct|enum|protocol|actor|extension)\s+([A-Za-z_][\w.]*)([^{\n]*)/g;

function roleOf(kind, name, header) {
  const sup = header.replace(/^\s*:/, '').split(',').map((s) => s.trim().split('<')[0]);
  if (kind === 'extension') return null;
  if (sup.some((s) => /ViewController$/.test(s)) || /ViewController$/.test(name)) return 'view_controller';
  if (kind === 'struct' && sup.includes('View')) return /(Screen|Page)$/.test(name) ? 'screen' : 'view';
  if (/ViewModel$/.test(name)) return 'viewmodel';
  if (/Coordinator$/.test(name)) return 'coordinator';
  if (/Repository$/.test(name)) return 'repository';
  if (/(Service|Client|API|Api)$/.test(name)) return 'service';
  if (/UseCase$/.test(name)) return 'usecase';
  return null;
}

function classify(content, relPath) {
  const code = stripCLike(content, { charLiterals: false });
  const declarations = [];
  DECL_RE.lastIndex = 0;
  let m;
  while ((m = DECL_RE.exec(code)) !== null) {
    declarations.push({ name: m[4], kind: m[3], line: lineAt(code, m.index + m[1].length), role: roleOf(m[3], m[4], m[5]) });
  }
  for (const om of code.matchAll(/@interface\s+([A-Za-z_]\w*)\s*(?::\s*(\w+))?/g)) {
    declarations.push({ name: om[1], kind: 'objc_interface', line: lineAt(code, om.index), role: /ViewController$/.test(om[2] ?? om[1]) ? 'view_controller' : null });
  }
  const file = relPath.slice(relPath.lastIndexOf('/') + 1).replace(SRC, '');
  const named = declarations.find((d) => d.name === file);
  const primary = (named?.role ? named : null) ?? declarations.find((d) => d.role) ?? null;
  return { declarations, roles: [...new Set(declarations.map((d) => d.role).filter(Boolean))], primary_role: primary?.role ?? null, primary_declaration: primary?.name ?? declarations[0]?.name ?? null };
}

const adapter = {
  id: 'ios',
  version: VERSION,

  detectProject(ctx) {
    const roots = new Map();
    for (const f of ctx.files) {
      if (f.split('/').length > 5) continue;
      let m = f.match(/^(.*?)([^/]+)\.xcodeproj\/project\.pbxproj$/);
      if (m) {
        const root = m[1] ? m[1].replace(/\/$/, '') : '.';
        if (!roots.has(root)) roots.set(root, { name: m[2], evidence: [] });
        roots.get(root).evidence.push(`${m[2]}.xcodeproj`);
        continue;
      }
      m = f.match(/^(.*?)Package\.swift$/);
      if (m) {
        const root = m[1] ? m[1].replace(/\/$/, '') : '.';
        if (!roots.has(root)) roots.set(root, { name: root.split('/').pop(), evidence: [] });
        roots.get(root).evidence.push('Package.swift (Swift Package Manager)');
      }
    }
    return [...roots.entries()].map(([root, v]) => ({
      technology: 'ios',
      root,
      role: v.evidence.some((e) => e.endsWith('.xcodeproj')) ? 'application' : 'package',
      name: v.name,
      confidence: 'high',
      evidence: v.evidence,
      claims: [],
      workspace: ctx.files.some((f) => under(root, f) && /\.xcworkspace\//.test(f)),
    }));
  },

  ownsFile(rel, comp) {
    return under(comp.root, rel) && (SRC.test(rel) || rel.endsWith('.plist') || rel.endsWith('.storyboard') || rel.endsWith('.xib'));
  },

  generatedFiles() {
    return GENERATED;
  },

  scanStructure(ctx, comp) {
    const files = ctx.files.filter((f) => under(comp.root, f));
    return {
      swift_files: files.filter((f) => f.endsWith('.swift')).length,
      objc_files: files.filter((f) => /\.(m|mm|h)$/.test(f)).length,
      storyboards: files.filter((f) => f.endsWith('.storyboard')).length,
      uses_cocoapods: files.some((f) => f.endsWith('Podfile')),
      uses_spm: files.some((f) => f.endsWith('Package.swift') || f.endsWith('Package.resolved')),
    };
  },

  detectArchitecture(ctx, comp) {
    const src = ctx.files.filter((f) => under(comp.root, f) && f.endsWith('.swift'));
    if (src.some((f) => /Coordinator\.swift$/.test(f)) && src.some((f) => /ViewModel\.swift$/.test(f))) return { pattern: 'mvvm_c', organization: 'unknown', confidence: 'low', evidence: ['Coordinators and ViewModels found'] };
    if (src.some((f) => /ViewModel\.swift$/.test(f))) return { pattern: 'mvvm', organization: 'unknown', confidence: 'low', evidence: ['ViewModel types found'] };
    return { pattern: 'unknown', organization: 'unknown', confidence: 'low', evidence: [] };
  },

  detectDependencies(ctx, comp) {
    const text = ctx.files.filter((f) => under(comp.root, f) && /(Podfile|Package\.swift|Package\.resolved|Cartfile)$/.test(f)).map((f) => ctx.read(f) ?? '').join('\n');
    const categories = {};
    const add = (cat, v, re) => re.test(text) && (categories[cat] ??= []).push(v);
    add('networking', 'alamofire', /alamofire/i);
    add('networking', 'moya', /moya/i);
    add('reactive', 'rxswift', /rxswift/i);
    add('dependency_injection', 'swinject', /swinject/i);
    add('storage', 'realm', /realm/i);
    add('linting', 'swiftlint', /swiftlint/i);
    return { categories, primary: Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, v[0]])) };
  },

  classifyFile(content, relPath) {
    return classify(content, relPath);
  },

  /** Swift imports are modules, not files: layer rules based on file paths do not apply. */
  extractImports(content) {
    const code = stripCLike(content, { charLiterals: false });
    return [...code.matchAll(/^[ \t]*(?:@testable\s+)?import\s+(?:(?:class|struct|enum|protocol|func|var|typealias)\s+)?([\w.]+)/gm)].map((m) => ({ line: lineAt(code, m.index), raw: m[1], target: m[1], external: true, kind: 'import' }));
  },

  identifyFeatures(ctx, comp) {
    const features = new Map();
    for (const f of ctx.files.filter((x) => under(comp.root, x) && x.endsWith('.swift'))) {
      const m = f.match(/^(.*\/(?:Features|Modules|Scenes)\/([\w]+))\//);
      if (m && !features.has(m[2])) features.set(m[2], [m[1]]);
    }
    return [...features.entries()].map(([id, paths]) => ({ id, name: id, technology: 'ios', paths, detection: 'detected' }));
  },

  identifyComponents(ctx, comp, files) {
    const list = files ?? ctx.files.filter((f) => under(comp.root, f) && f.endsWith('.swift'));
    return list.flatMap((f) => {
      const c = ctx.read(f);
      return c == null ? [] : classify(c, f).declarations.map((d) => ({ file: f, ...d }));
    });
  },

  detectConventions(ctx, comp) {
    const src = ctx.files.filter((f) => under(comp.root, f) && /\.swift$/.test(f));
    const pascal = src.filter((f) => detectCase(f.slice(f.lastIndexOf('/') + 1).replace(/\.swift$/, '').split('+')[0]) === 'PascalCase').length;
    return {
      naming: { files: 'PascalCase', classes: 'PascalCase', methods: 'camelCase', variables: 'camelCase' },
      structure: { placement: {} },
      architecture: { pattern: adapter.detectArchitecture(ctx, comp).pattern },
      provenance: { 'naming.files': src.length ? 'detected' : 'default' },
      evidence: { 'naming.files': src.length ? `${pascal} of ${src.length} Swift files use PascalCase` : 'Swift API Design Guidelines default' },
    };
  },

  /** Consumed APIs: URLSession, Alamofire and endpoint enums / Moya targets, with Codable models. */
  extractApiEndpoints(ctx, comp, opts = {}) {
    const files = ctx.files
      .filter((f) => under(comp.root, f) && f.endsWith('.swift') && !matchAny(GENERATED, f))
      .map((p) => ({ path: p, text: ctx.read(p), feature: opts.featureOf?.(p) ?? null }))
      .filter((x) => x.text != null);
    const res = extractSwiftApi(files);
    if (ctx.files.some((f) => under(comp.root, f) && /\.(m|mm)$/.test(f))) res.notes.push('Objective-C networking code is not extracted.');
    return { technology: 'ios', direction: 'consumed', ...res };
  },

  extractModels(ctx, comp) {
    const files = ctx.files.filter((f) => under(comp.root, f) && f.endsWith('.swift') && !matchAny(GENERATED, f)).map((p) => ({ path: p, code: stripCLike(ctx.read(p) ?? '', { charLiterals: false, keepStrings: true }) }));
    return extractSwiftModels(files);
  },

  documentationFacts(ctx, comp) {
    const pods = ctx.files.some((f) => under(comp.root, f) && f.endsWith('Podfile'));
    const ws = ctx.files.find((f) => under(comp.root, f) && /\.xcworkspace\//.test(f))?.match(/([^/]+\.xcworkspace)/)?.[1];
    const proj = ctx.files.find((f) => under(comp.root, f) && /\.xcodeproj\//.test(f))?.match(/([^/]+\.xcodeproj)/)?.[1];
    const commands = [];
    if (pods) commands.push({ purpose: 'Install CocoaPods dependencies', command: 'pod install' });
    commands.push({ purpose: 'Open in Xcode', command: `open ${ws ?? proj ?? 'Package.swift'}` });
    commands.push({ purpose: 'Run tests', command: `xcodebuild test ${ws ? `-workspace ${ws}` : proj ? `-project ${proj}` : ''} -scheme <Scheme> -destination 'platform=iOS Simulator,name=iPhone 15'`.replace(/\s+/g, ' ') });
    return {
      technology: 'ios',
      name: comp.name,
      prerequisites: [`Xcode (macOS)${pods ? ', CocoaPods' : ''}`],
      commands,
      environment: [],
      debugging: ['Xcode debugger and Instruments (Leaks, Time Profiler).', 'Console.app for device logs.'],
      test_dirs: [],
      sources: ctx.files.filter((f) => under(comp.root, f) && /(Podfile|Package\.swift)$/.test(f)),
    };
  },

  extractUi(ctx, comp) {
    const files = ctx.files.filter((f) => under(comp.root, f) && /\.(swift|storyboard|xib|plist|json|ttf|otf)$/.test(f) && !matchAny(GENERATED, f) && !/(^|\/)\w*Tests\//.test(f));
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
