// What the project files say: where the apps are, build settings and libraries. Reads Xcode projects (.xcodeproj,
// the JSON .xcproj of Xcode 27.2, .xcworkspace), Swift packages, XcodeGen, Tuist, CocoaPods and Carthage files.
import { stripCLike } from '../../../../core/utilities/source.mjs';

const under = (root, rel) => root === '.' || rel === root || rel.startsWith(`${root}/`);
const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.');
const THIRD_PARTY = /(^|\/)(Pods|Carthage|\.build|DerivedData|SourcePackages|checkouts|node_modules)\//;
const SAMPLE = /(^|\/)(Examples?|Demos?|Samples?|Playground)(\/|$)/i;

export const isTest = (rel) => /(^|\/)(?:\w*Tests?|\w*Specs?|Testing|Mocks|\w*TestSupport)\//.test(rel);

/**
 * Finds project roots. A workspace, an app and its local packages are one component: their screens,
 * navigation and API calls belong together.
 */
export function findProjects(ctx) {
  const roots = new Map();
  const add = (root, kind, name, evidence) => {
    if (!roots.has(root)) roots.set(root, { kind, name, evidence: [] });
    const r = roots.get(root);
    if (kind === 'application' && r.kind !== 'application') Object.assign(r, { kind, name });
    if (!r.evidence.includes(evidence)) r.evidence.push(evidence);
  };
  for (const f of ctx.files) {
    if (f.split('/').length > 8 || THIRD_PARTY.test(f)) continue;
    let m = f.match(/^(?:(.*)\/)?([^/]+)\.xcodeproj\/project\.pbxproj$/);
    if (m) add(m[1] ?? '.', 'application', m[2], `${m[2]}.xcodeproj`);
    else if ((m = f.match(/^(?:(.*)\/)?([^/]+)\.xcproj(?:\/|$)/))) add(m[1] ?? '.', 'application', m[2], `${m[2]}.xcproj`);
    else if ((m = f.match(/^(?:(.*)\/)?([^/]+)\.xcworkspace\/contents\.xcworkspacedata$/)) && !/\.xcodeproj$/.test(m[1] ?? '')) add(m[1] ?? '.', 'workspace', m[2], `${m[2]}.xcworkspace`);
    else if (/(^|\/)project\.ya?ml$/.test(f) && /^targets:/m.test(ctx.read(f) ?? '') && /platform:|supportedDestinations:|type:\s*(?:application|framework)/.test(ctx.read(f) ?? '')) add(dirOf(f), 'application', ctx.read(f).match(/^name:\s*["']?([^"'\n]+)/m)?.[1].trim() ?? null, `${f.split('/').pop()} (XcodeGen)`);
    else if (/(^|\/)(Project|Workspace)\.swift$/.test(f) && /import\s+ProjectDescription/.test(ctx.read(f) ?? '')) add(dirOf(f), f.endsWith('Workspace.swift') ? 'workspace' : 'application', ctx.read(f).match(/\b(?:Project|Workspace)\s*\(\s*name:\s*"([^"]+)"/)?.[1] ?? null, `${f.split('/').pop()} (Tuist)`);
    else if (/\.podspec$/.test(f)) add(dirOf(f), 'package', f.split('/').pop().replace(/\.podspec$/, ''), `${f.split('/').pop()} (CocoaPods library)`);
    else if (/(^|\/)Package\.swift$/.test(f) && !/(^|\/)Tuist\//.test(f)) add(dirOf(f), 'package', ctx.read(f)?.match(/\bPackage\s*\(\s*name:\s*"([^"]+)"/)?.[1] ?? null, 'Package.swift (Swift Package Manager)');
  }
  // Nested roots belong to the outermost one.
  const all = [...roots.entries()].sort((a, b) => a[0].length - b[0].length);
  const out = [];
  for (const [root, info] of all) {
    const owner = out.find((o) => o.root !== root && under(o.root, root));
    if (!owner) {
      out.push({ root, ...info, parts: [] });
      continue;
    }
    owner.parts.push({ root, kind: info.kind, name: info.name });
    owner.evidence.push(...info.evidence.map((e) => `${root}: ${e}`));
    // A package with a demo project inside is still a package.
    if (info.kind === 'application' && owner.kind !== 'application' && !SAMPLE.test(`${root}/`) && !info.evidence.every((e) => SAMPLE.test(e))) Object.assign(owner, { kind: 'application', name: owner.kind === 'workspace' ? owner.name : info.name });
  }
  return out;
}

/** Local modules: { OrdersFeature: "Packages/OrdersFeature/Sources/OrdersFeature" } */
export function localModules(ctx, root) {
  const out = {};
  for (const f of ctx.files) {
    if (!under(root, f) || THIRD_PARTY.test(f)) continue;
    const m = f.match(/^((?:.*\/)?Sources\/([A-Za-z_]\w*))\/.+\.swift$/);
    if (m && !(m[2] in out)) out[m[2]] = m[1];
  }
  for (const f of ctx.files.filter((x) => under(root, x) && /(^|\/)Package\.swift$/.test(x) && !THIRD_PARTY.test(x))) {
    for (const m of (ctx.read(f) ?? '').matchAll(/\.target\s*\(\s*name:\s*"([^"]+)"[\s\S]*?path:\s*"([^"]+)"/g)) if (!/\.(?:test)?[tT]arget\s*\(/.test(m[0].slice(8))) out[m[1]] = [dirOf(f), m[2]].filter((x) => x !== '.').join('/');
  }
  return out;
}

const projectText = (ctx, root, re) => ctx.files.filter((f) => under(root, f) && re.test(f) && !THIRD_PARTY.test(f)).map((f) => ctx.read(f) ?? '');

/** Build settings that decide which APIs and which concurrency checks apply. */
export function readPlatform(ctx, root) {
  const projects = projectText(ctx, root, /(\.pbxproj|\.xcconfig|\.xcproj|\.xcproj\/[^/]+\.json|(^|\/)project\.ya?ml|(^|\/)Project\.swift)$/).join('\n');
  const packages = projectText(ctx, root, /(^|\/)Package\.swift$/).join('\n');
  const plists = projectText(ctx, root, /(Info\.plist|\.pbxproj|(^|\/)project\.ya?ml|(^|\/)Project\.swift)$/).join('\n');
  const values = (name) => [...projects.matchAll(new RegExp(`["']?\\b${name}(?:\\[[^\\]]*\\])?["']?\\s*[:=]\\s*["']?([\\w.-]+)`, 'g'))].map((m) => m[1]);
  const lowest = (list) => list.filter((v) => /^\d+(?:\.\d+)*$/.test(v)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))[0] ?? null;
  const highest = (list) => list.filter((v) => /^\d+(?:\.\d+)*$/.test(v)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0] ?? null;
  const podIos = projectText(ctx, root, /\.podspec$/).flatMap((t) => [...t.matchAll(/(?:\.platform\s*=\s*:ios\s*,\s*|ios\.deployment_target\s*=\s*)['"]([\d.]+)/g)].map((m) => m[1]));
  const packageIos = [...packages.matchAll(/\.iOS\(\s*(?:\.v(\d+)(?:_(\d+))?|"([\d.]+)")/g)].map((m) => m[3] ?? `${m[1]}.${m[2] ?? 0}`);
  const yamlTarget = [...projects.matchAll(/\bdeploymentTarget:\s*(?:\n\s+iOS:\s*)?["']?([\d.]+)/g), ...projects.matchAll(/\bdeploymentTargets?:\s*\.(?:iOS|multiplatform)\(\s*(?:iOS:\s*|targetVersion:\s*)?"([\d.]+)"/g)].map((m) => m[1]);
  const on = (name) => values(name).some((v) => /^(?:YES|true)$/i.test(v));
  // Xcode writes the version that last updated the project: LastUpgradeCheck = 2600 is Xcode 26.0. It names its
  // SDK since Xcode 26; before that, Xcode 16 had the iOS 18 SDK.
  const xcode = Math.floor(Number(highest(values('LastUpgradeCheck')) ?? 0) / 100);
  const out = {
    ios_sdk: xcode ? (xcode >= 26 ? String(xcode) : String(xcode + 2)) : null,
    deployment_target: lowest([...values('IPHONEOS_DEPLOYMENT_TARGET'), ...yamlTarget]) ?? lowest([...packageIos, ...podIos]),
    swift_version: highest(values('SWIFT_VERSION')),
    swift_tools_version: highest([...packages.matchAll(/swift-tools-version:\s*([\d.]+)/g)].map((m) => m[1])),
    strict_concurrency: values('SWIFT_STRICT_CONCURRENCY').at(0) ?? null,
    default_actor_isolation: values('SWIFT_DEFAULT_ACTOR_ISOLATION').at(0) ?? (/\.defaultIsolation\(\s*MainActor\.self/.test(packages) ? 'MainActor (some packages)' : null),
    approachable_concurrency: on('SWIFT_APPROACHABLE_CONCURRENCY') || null,
    scene_lifecycle: /UIApplicationSceneManifest/.test(plists) || projectText(ctx, root, /\.swift$/).some((t) => /@main[\s\S]{0,200}?:\s*(?:SwiftUI\.)?App\b/.test(t)) || null,
    project_format: [/\.xcodeproj\//, /\.xcproj(?:\/|$)/].map((re, i) => ctx.files.some((f) => under(root, f) && re.test(f)) && ['xcodeproj', 'xcproj'][i]).filter(Boolean).join(', ') || null,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== null));
}

// Third-party libraries by the names used in package, pod and Xcode project files.
const LIBRARIES = {
  state_management: { composable_architecture: /swift-composable-architecture/i, reswift: /\breswift\b/i },
  networking: { alamofire: /alamofire/i, moya: /\bmoya\b/i, apollo_graphql: /apollo-ios|pod\s+['"]Apollo/i, get: /kean\/Get\b/ },
  reactive: { rxswift: /rxswift/i },
  dependency_injection: { swinject: /swinject/i, factory: /hmlongco\/Factory/i, needle: /uber\/needle/i, swift_dependencies: /swift-dependencies/i },
  storage: { realm: /realm/i, grdb: /\bGRDB/i, sqlite_data: /sqlite-data/i },
  image_loading: { nuke: /kean\/Nuke|['"]Nuke['"]/i, kingfisher: /kingfisher/i, sdwebimage: /sdwebimage/i },
  linting: { swiftlint: /swiftlint/i, swiftformat: /swiftformat|swift-format/i },
  testing: { quick: /Quick\/(?:Quick|Nimble)/i, snapshot_testing: /swift-snapshot-testing/i },
};
// Apple frameworks and language features, by the code that uses them.
const FRAMEWORKS = {
  state_management: { observation: /@Observable\b/, observable_object: /\bObservableObject\b/ },
  networking: { urlsession: /\bURLSession\b/ },
  async: { swift_concurrency: /\basync\b|\bawait\b/, combine: /\bimport\s+Combine\b/ },
  storage: { swiftdata: /\bimport\s+SwiftData\b/, core_data: /\bimport\s+CoreData\b/ },
  testing: { swift_testing: /\bimport\s+Testing\b/, xctest: /\bimport\s+XCTest\b/ },
  platform: { widgetkit: /\bimport\s+WidgetKit\b/, app_intents: /\bimport\s+AppIntents\b/, activitykit: /\bimport\s+ActivityKit\b/, foundation_models: /\bimport\s+FoundationModels\b/, storekit: /\bimport\s+StoreKit\b/ },
};

export function readLibraries(ctx, root) {
  const manifests = projectText(ctx, root, /((^|\/)(Podfile|Cartfile|Package\.swift|Package\.resolved|Project\.swift|project\.ya?ml)|\.pbxproj|\.xcproj|\.xcproj\/[^/]+\.json)$/).join('\n');
  const code = projectText(ctx, root, /\.swift$/).map((t) => stripCLike(t, { charLiterals: false }));
  const categories = {};
  const add = (cat, name) => (categories[cat] ??= []).includes(name) || categories[cat].push(name);
  const ui = [['swiftui', /\bimport\s+SwiftUI\b/], ['uikit', /\bimport\s+UIKit\b/]].map(([name, re]) => [name, code.filter((t) => re.test(t)).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  ui.forEach(([name]) => add('ui', name));
  for (const [cat, libs] of Object.entries(LIBRARIES)) for (const [name, re] of Object.entries(libs)) if (re.test(manifests)) add(cat, name);
  for (const [cat, libs] of Object.entries(FRAMEWORKS)) for (const [name, re] of Object.entries(libs)) if (code.some((t) => re.test(t))) add(cat, name);
  return { categories, primary: Object.fromEntries(Object.entries(categories).map(([k, v]) => [k, v[0]])) };
}

const major = (v) => Number(String(v ?? '').split('.')[0]) || 0;

/** Version-specific review knowledge: only what applies to this project's settings and libraries. */
export function platformNotes(p, libraries) {
  const notes = [];
  const add = (when, text) => when && notes.push(text);
  const target = major(p.deployment_target);
  add(target, `Deployment target iOS ${p.deployment_target}: newer APIs need if #available or @available.`);
  add(target >= 17 && !libraries.state_management?.includes('observation'), 'iOS 17+ target: new observable models can use @Observable instead of ObservableObject.');
  add(libraries.state_management?.includes('observation'), '@Observable models: own them with @State (not @StateObject), pass them as plain properties or @Environment(Type.self), and use @Bindable for bindings.');
  add(major(p.swift_version) >= 6 || p.strict_concurrency === 'complete', 'Swift 6 / complete concurrency checking: values that cross actors must be Sendable; @unchecked Sendable, nonisolated(unsafe) and @preconcurrency each need a reason.');
  add(/MainActor/.test(p.default_actor_isolation ?? ''), 'Default isolation is MainActor: types are on the main actor unless marked nonisolated, so heavy work needs @concurrent or another actor.');
  add(p.approachable_concurrency, 'Approachable concurrency is on: nonisolated async functions run on the caller\'s actor, not in the background.');
  add(!p.scene_lifecycle && p.project_format, 'No scene manifest was found. Apple requires the UIScene life cycle when building with the SDK that follows iOS 26: without it the app does not launch (TN3187).');
  add(libraries.storage?.includes('swiftdata'), 'SwiftData: models and ModelContext must not cross actors; pass PersistentIdentifier or use @ModelActor. Changed models need a migration plan.');
  add(libraries.state_management?.includes('composable_architecture'), 'Composable Architecture: side effects belong in Effect, dependencies in @Dependency, and long-running effects need cancellation ids.');
  add(libraries.testing?.includes('swift_testing'), 'Swift Testing runs tests in parallel: shared mutable state needs @Suite(.serialized) or isolation.');
  return notes;
}
