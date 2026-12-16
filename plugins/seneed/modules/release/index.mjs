// /seneed:release: what to fix or confirm before an app is published. Reads files only: it never builds, signs or uploads.
//
// Each check returns { id, platform, area, status, title, detail, places, fix, source? }
//   problem = the store or the users will notice, warning = probably wrong, manual = only a person can confirm, ok.
import { makeProjectContext, detectComponents } from '../../core/project/project.mjs';
import { loadConfig, fsReader } from '../../core/configuration/config.mjs';
import { resolveOutput } from '../../core/project/output.mjs';
import { chooseStem, dayOf } from '../../core/project/dated.mjs';
import { box, hashOf, readBoxes } from '../../core/project/ticks.mjs';
import { list, plural, renderPeopleReport, text as plain } from '../../core/project/people-report.mjs';
import { findSecrets, redact, SENSITIVE_FILE_GLOBS } from '../../core/utilities/redact.mjs';
import { matchAny } from '../../core/utilities/glob.mjs';
import { repoRoot, repoPrefix, lsTree, hasHead } from '../../core/git/git.mjs';
import { lineAt } from '../../core/utilities/source.mjs';
import fs from 'node:fs';
import { translationGroups, translationGaps } from '../../core/utilities/translations.mjs';

const SUFFIX = '-report.md';
const SKIP = ['**/build/**', '**/node_modules/**', '**/Pods/**', '**/DerivedData/**', '**/.dart_tool/**', '**/.build/**', '.seneed/**', 'docs/**', '**/*.g.dart', '**/*.freezed.dart'];
const PLAY = { target: 36, source: 'https://developer.android.com/google/play/requirements/target-sdk', since: '31 August 2026' };
const APPLE = { deployment: 13, source: 'https://developer.apple.com/news/upcoming-requirements/' };

const SENSITIVE_PERMISSIONS = {
  ACCESS_BACKGROUND_LOCATION: 'Background location needs approval in Play Console, with a video.',
  READ_SMS: 'SMS and call log permissions are only for approved uses.',
  RECEIVE_SMS: 'SMS and call log permissions are only for approved uses.',
  SEND_SMS: 'SMS and call log permissions are only for approved uses.',
  READ_CALL_LOG: 'SMS and call log permissions are only for approved uses.',
  MANAGE_EXTERNAL_STORAGE: 'All files access is only for approved uses.',
  QUERY_ALL_PACKAGES: 'Seeing every installed app is only for approved uses.',
  REQUEST_INSTALL_PACKAGES: 'Installing other apps is only for approved uses.',
  SYSTEM_ALERT_WINDOW: 'Drawing over other apps must be needed by the main feature.',
  BIND_ACCESSIBILITY_SERVICE: 'Accessibility services need a declaration in Play Console.',
  USE_EXACT_ALARM: 'Only for alarm, timer and calendar apps.',
  READ_MEDIA_IMAGES: 'Photo and video permissions are only for apps that need frequent access. Others use the photo picker.',
  READ_MEDIA_VIDEO: 'Photo and video permissions are only for apps that need frequent access. Others use the photo picker.',
};

// What iOS code uses -> the text that must explain it in Info.plist.
const USAGE_KEYS = [
  [/\bAVCaptureDevice\b|\bsourceType\s*=\s*\.camera\b|\bVNDocumentCameraViewController\b/, ['NSCameraUsageDescription']],
  [/\bAVAudioRecorder\b|\brequestRecordPermission\b/, ['NSMicrophoneUsageDescription']],
  [/\bPHPhotoLibrary\b/, ['NSPhotoLibraryUsageDescription', 'NSPhotoLibraryAddUsageDescription']],
  [/\brequestWhenInUseAuthorization\b|\brequestAlwaysAuthorization\b/, ['NSLocationWhenInUseUsageDescription']],
  [/\bCNContactStore\b/, ['NSContactsUsageDescription']],
  [/\bEKEventStore\b/, ['NSCalendarsFullAccessUsageDescription', 'NSCalendarsWriteOnlyAccessUsageDescription', 'NSCalendarsUsageDescription', 'NSRemindersFullAccessUsageDescription']],
  [/\bATTrackingManager\b/, ['NSUserTrackingUsageDescription']],
  [/\bdeviceOwnerAuthenticationWithBiometrics\b/, ['NSFaceIDUsageDescription']],
  [/\bCBCentralManager\b|\bCBPeripheralManager\b/, ['NSBluetoothAlwaysUsageDescription']],
  [/\bSFSpeechRecognizer\b/, ['NSSpeechRecognitionUsageDescription']],
  [/\bCMMotionActivityManager\b|\bCMPedometer\b/, ['NSMotionUsageDescription']],
  [/\bHKHealthStore\b/, ['NSHealthShareUsageDescription', 'NSHealthUpdateUsageDescription']],
];
// Flutter packages that need the same texts.
const PACKAGE_KEYS = { camera: ['NSCameraUsageDescription'], image_picker: ['NSPhotoLibraryUsageDescription'], geolocator: ['NSLocationWhenInUseUsageDescription'], location: ['NSLocationWhenInUseUsageDescription'], local_auth: ['NSFaceIDUsageDescription'], app_tracking_transparency: ['NSUserTrackingUsageDescription'], flutter_contacts: ['NSContactsUsageDescription'], mobile_scanner: ['NSCameraUsageDescription'], record: ['NSMicrophoneUsageDescription'], speech_to_text: ['NSSpeechRecognitionUsageDescription', 'NSMicrophoneUsageDescription'] };

// APIs that need a reason in the privacy manifest.
const REASON_APIS = [
  ['NSPrivacyAccessedAPICategoryUserDefaults', /\bUserDefaults\b|@AppStorage\b/],
  ['NSPrivacyAccessedAPICategoryFileTimestamp', /\b(?:creationDateKey|contentModificationDateKey|\.creationDate|\.modificationDate)\b/],
  ['NSPrivacyAccessedAPICategorySystemBootTime', /\bsystemUptime\b|\bmach_absolute_time\b/],
  ['NSPrivacyAccessedAPICategoryDiskSpace', /\bvolumeAvailableCapacity\w*|\bsystemFreeSize\b|\bsystemSize\b/],
  ['NSPrivacyAccessedAPICategoryActiveKeyboards', /\bactiveInputModes\b/],
];

class Checks {
  constructor() {
    this.list = [];
  }

  add(status, platform, area, id, title, { detail = null, places = [], fix = null, source = null } = {}) {
    this.list.push({ id, platform, area, status, title, detail, places: places.slice(0, 20), count: places.length, fix, source });
  }
}

/** Readers for one component: text without comments, and every place a pattern matches. */
function reader(ctx, registry, component) {
  const root = component.root;
  const adapter = registry.technology(component.technology).adapter;
  const files = ctx.files.filter((f) => (root === '.' || f.startsWith(`${root}/`)) && !matchAny(SKIP, f));
  const views = new Map();
  const view = (f) => {
    if (!views.has(f)) {
      const text = ctx.read(f) ?? '';
      const v = adapter.codeViews?.(text, f);
      const plain = /\.(xml|plist|entitlements|xcprivacy)$/.test(f) ? text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' ')) : text;
      views.set(f, v ?? { code: plain, strings: plain });
    }
    return views.get(f);
  };
  const isTest = (f) => adapter.isTestFile?.(f) ?? false;
  return {
    files,
    isTest,
    app: (re) => files.filter((f) => re.test(f) && !isTest(f)),
    text: (f) => view(f).strings,
    find(list, re, { strings = false } = {}) {
      const out = [];
      for (const f of list) {
        const code = strings ? view(f).strings : view(f).code;
        for (const m of code.matchAll(new RegExp(re.source, `${re.flags.replace('g', '')}g`))) out.push(`${f}:${lineAt(code, m.index)}`);
      }
      return [...new Set(out)];
    },
  };
}

// http://10.0.2.2, localhost and private addresses never work on a customer's phone.
const LOCAL_URL = /https?:\/\/(?:localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)\b/;
const TEST_URL = /https?:\/\/(?:[\w-]+\.)*(?:staging|stage|dev|test|qa|uat|sandbox)[\w-]*\.[\w.-]+/i;
const TEST_ADS = /ca-app-pub-3940256099942544/;

function shared(c, r, platform, sources, { debugOnly } = {}) {
  const list = sources.filter((f) => !debugOnly?.test(f));
  const local = r.find(list, LOCAL_URL, { strings: true });
  if (local.length) c.add('problem', platform, 'Leftovers', 'local-address', 'Addresses of a development computer', { places: local, detail: 'They do not work on a customer\'s phone.', fix: 'Read the address from the build configuration.' });
  const test = r.find(list, TEST_URL, { strings: true });
  if (test.length) c.add('warning', platform, 'Leftovers', 'test-server', 'Addresses of test servers', { places: test, detail: 'Make sure the release build does not use them.', fix: 'Choose the server by build type or flavor.' });
  const ads = r.find(r.files.filter((f) => /\.(dart|kt|java|swift|xml|plist|json)$/.test(f)), TEST_ADS, { strings: true });
  if (ads.length) c.add('problem', platform, 'Leftovers', 'test-ads', 'Test advertising ids', { places: ads, detail: 'Test ads earn nothing.', fix: 'Use your own ids in the release build.' });
  const todo = r.find(list, /\b(?:TODO|FIXME|HACK|XXX)\b.{0,40}\b(?:before|release|prod|ship|remove|temporary|temp)\b/i, { strings: true });
  if (todo.length) c.add('warning', platform, 'Leftovers', 'todo', 'Notes that say something must change before a release', { places: todo });
}

function androidChecks(c, r, platform) {
  const manifests = r.app(/\/src\/(?!debug\/|profile\/)\w+\/AndroidManifest\.xml$/);
  const gradle = r.app(/\.gradle(\.kts)?$/);
  const code = r.app(/\.(kt|java)$/);
  const target = platform.target_sdk;
  const A = (status, area, id, title, extra) => c.add(status, 'Android', area, id, title, extra);

  if (target == null) A('manual', 'Store requirements', 'target-sdk', 'Target SDK could not be read', { detail: `Google Play requires API ${PLAY.target} since ${PLAY.since}.`, source: PLAY.source });
  else if (target < PLAY.target) A('problem', 'Store requirements', 'target-sdk', `Target SDK is ${target}`, { detail: `Google Play accepts new apps and updates only with API ${PLAY.target} or later, since ${PLAY.since}.`, fix: '/seneed:upgrade plan target-sdk', source: PLAY.source });
  else A('ok', 'Store requirements', 'target-sdk', `Target SDK is ${target}`);

  const debuggable = [...r.find(manifests, /android:debuggable\s*=\s*"true"/), ...r.find(gradle, /\brelease\s*\{(?:[^{}]|\{[^{}]*\})*?\b(?:isDebuggable|debuggable)\s*=?\s*true/)];
  if (debuggable.length) A('problem', 'Build', 'debuggable', 'The release build can be debugged', { places: debuggable, detail: 'Google Play rejects it, and anybody can read the app\'s data.', fix: 'Remove the setting.' });
  const debugKey = r.find(gradle, /(?:\brelease\b|getByName\("release"\)|named\("release"\))\s*\{(?:[^{}]|\{[^{}]*\})*?signingConfig\s*=?\s*(?:signingConfigs\.debug|signingConfigs\.getByName\("debug"\))/, { strings: true });
  if (debugKey.length) A('problem', 'Signing', 'debug-key', 'The release build is signed with the debug key', { places: debugKey, detail: 'Google Play rejects it.', fix: 'Create an upload key and read its passwords from a file that is not in git, or from the CI.' });
  const passwords = r.find(gradle, /\b(?:storePassword|keyPassword)\s*(?:=\s*|\(\s*|\s+)["'][^"'$\n]+["']/, { strings: true });
  if (passwords.length) A('problem', 'Signing', 'key-password', 'A signing password is written in a Gradle file', { places: passwords, fix: 'Read it from a file that is not in git, or from the CI. Then change the password.' });
  if (gradle.some((f) => /com\.android\.application|android[.\w]*application/i.test(r.text(f))) && !gradle.some((f) => /(?:isMinifyEnabled|minifyEnabled)\s*=?\s*true/.test(r.text(f)))) A('warning', 'Build', 'minify', 'Code shrinking is off', { detail: 'The app is larger and easier to read for others.', fix: 'Set isMinifyEnabled = true for release, and test that build well.' });

  const clear = r.find([...manifests, ...r.app(/\/src\/(?!debug\/)\w+\/res\/xml\/.*\.xml$/)], /(?:usesCleartextTraffic|cleartextTrafficPermitted)\s*=\s*"true"/);
  if (clear.length) A('warning', 'Security', 'cleartext', 'Unencrypted traffic is allowed', { places: clear, fix: 'Use HTTPS, and allow HTTP only for development in a debug network security config.' });
  const backup = manifests.filter((f) => /<application\b/.test(r.text(f)) && !/android:(?:allowBackup\s*=\s*"false"|dataExtractionRules)/.test(r.text(f)));
  if (backup.length) A('manual', 'Security', 'backup', 'The app\'s data is copied to backups', { places: backup, fix: 'Leave tokens and private files out with android:dataExtractionRules, or set allowBackup to false.' });

  for (const [name, why] of Object.entries(SENSITIVE_PERMISSIONS)) {
    const at = r.find(manifests, new RegExp(`"(?:android\\.permission\\.)?${name}"`));
    if (at.length) A('manual', 'Permissions', `permission-${name.toLowerCase()}`, `${name} needs a reason that Google accepts`, { places: at, detail: why, fix: 'Remove it, or fill in the declaration in Play Console.' });
  }
  const services = r.find(manifests, /foregroundServiceType\s*=/);
  if (services.length) A('manual', 'Permissions', 'foreground-service', 'Foreground services must be declared', { places: services, fix: 'Describe each type in Play Console, with a video.' });
  const logs = r.find(code, /(?<![\w.])Log\.[dv]\s*\(|(?<![\w.])println\s*\(|\bprintStackTrace\s*\(/);
  if (logs.length) A('warning', 'Leftovers', 'logs', 'Debug messages are written to the log', { places: logs, detail: 'Check that they hold no personal data.', fix: 'Use a logger that is off in release builds.' });
  shared(c, r, 'Android', code, { debugOnly: /\/src\/debug\// });
  A('manual', 'Store page', 'data-safety', 'Data safety form', { detail: 'It must match what the app and its libraries collect.' });
  A('manual', 'Store page', 'version-code', 'The version code is higher than the published one', { places: r.find(gradle, /\bversionCode\b/) });
}

function iosChecks(c, r, platform, { flutterPackages = [] } = {}) {
  const I = (status, area, id, title, extra) => c.add(status, 'iOS', area, id, title, extra);
  const swift = r.app(/\.(swift|m|mm)$/).filter((f) => !/(^|\/)Package\.swift$/.test(f));
  const plists = r.app(/(^|\/)[\w-]*Info\.plist$/);
  const projects = r.app(/\.pbxproj$|\.xcconfig$|(^|\/)project\.ya?ml$|(^|\/)Project\.swift$/);
  const info = [...plists, ...projects].map((f) => r.text(f)).join('\n');
  const all = swift.map((f) => r.text(f)).join('\n');
  const isApp = plists.length > 0 || projects.length > 0;
  if (!isApp) return;

  const deployment = Number(String(platform.deployment_target ?? '').split('.')[0]);
  if (deployment && deployment < APPLE.deployment) I('problem', 'Store requirements', 'deployment-target', `Deployment target is iOS ${platform.deployment_target}`, { detail: `The App Store accepts only iOS ${APPLE.deployment} or later, since 9 September 2026.`, source: APPLE.source });
  else if (deployment) I('ok', 'Store requirements', 'deployment-target', `Deployment target is iOS ${platform.deployment_target}`);
  I('manual', 'Store requirements', 'xcode', 'Built with Xcode 26 or later', { detail: 'Required since 28 April 2026.', source: APPLE.source });

  const needed = new Map();
  for (const [re, keys] of USAGE_KEYS) if (re.test(all)) needed.set(keys.join(' or '), { keys, places: r.find(swift, re) });
  for (const p of flutterPackages) if (PACKAGE_KEYS[p]) for (const k of PACKAGE_KEYS[p]) if (!needed.has(k)) needed.set(k, { keys: [k], places: [], by: p });
  for (const [label, n] of needed) if (!n.keys.some((k) => info.includes(k))) I('problem', 'Permissions', `usage-${n.keys[0]}`, `${label} is missing`, { places: n.places, detail: `${n.by ? `The package ${n.by}` : 'This code'} asks for access. Without the text the app stops when it asks, and the review fails.`, fix: 'Add the key to Info.plist with a sentence that says why the app needs it.' });
  const empty = r.find(plists, /<key>NS\w+UsageDescription<\/key>\s*<string>\s*(?:|TODO[^<]*|test|text|description)\s*<\/string>/i);
  if (empty.length) I('problem', 'Permissions', 'usage-empty', 'A permission text says nothing', { places: empty, fix: 'Explain in one sentence why the app needs the access.' });

  const manifest = r.files.filter((f) => f.endsWith('.xcprivacy'));
  const reasons = REASON_APIS.filter(([, re]) => re.test(all));
  const declared = manifest.map((f) => r.text(f)).join('\n');
  const undeclared = reasons.filter(([k]) => !declared.includes(k));
  if (undeclared.length) I('problem', 'Privacy', 'privacy-manifest', manifest.length ? 'The privacy manifest is not complete' : 'The privacy manifest is missing', { places: r.find(swift, undeclared[0][1]), detail: `The app uses ${undeclared.map(([k]) => k.replace('NSPrivacyAccessedAPICategory', '')).join(', ')}. App Store Connect does not accept an upload without a reason for them.`, fix: 'Add PrivacyInfo.xcprivacy with NSPrivacyAccessedAPITypes and the approved reasons.', source: 'https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api' });
  else if (manifest.length) I('ok', 'Privacy', 'privacy-manifest', 'The privacy manifest covers the APIs in this code');
  I('manual', 'Privacy', 'sdk-manifests', 'Third-party SDKs bring their own privacy manifest');

  const ats = r.find(plists, /<key>NSAllowsArbitraryLoads<\/key>\s*<true\s*\/>/);
  if (ats.length) I('warning', 'Security', 'ats', 'App Transport Security is switched off', { places: ats, detail: 'The review may ask why.', fix: 'Use HTTPS, or add an exception for one domain.' });
  if (!/ITSAppUsesNonExemptEncryption/.test(info)) I('warning', 'Store requirements', 'encryption', 'The encryption question is not answered in Info.plist', { detail: 'App Store Connect asks it for every upload.', fix: 'Add ITSAppUsesNonExemptEncryption. It is false for an app that only uses HTTPS.' });
  const push = r.find(r.files.filter((f) => f.endsWith('.entitlements')), /<key>aps-environment<\/key>\s*<string>development<\/string>/);
  if (push.length) I('manual', 'Signing', 'push', 'Push notifications use the development environment', { places: push, detail: 'Xcode changes it when it signs for the App Store. Other tools may not.' });
  const logs = r.find(swift, /(?<![\w.])(?:print|debugPrint|NSLog)\s*\(/);
  if (logs.length) I('warning', 'Leftovers', 'logs', 'Debug messages are written to the log', { places: logs, detail: 'Check that they hold no personal data.', fix: 'Use Logger and mark values as private.' });
  shared(c, r, 'iOS', swift);
  I('manual', 'Store page', 'privacy-labels', 'App privacy answers', { detail: 'They must match what the app and its SDKs collect.' });
  I('manual', 'Store page', 'account-deletion', 'People can delete their account in the app, if they can create one');
}

function flutterChecks(c, r, pubspec) {
  const F = (status, area, id, title, extra) => c.add(status, 'Flutter', area, id, title, extra);
  const dart = r.app(/(^|\/)lib\/.+\.dart$/);
  const version = pubspec?.match(/^version:\s*(\S+)/m)?.[1];
  F('manual', 'Store page', 'version', `Version ${version ?? 'not set'}`, { detail: 'The number after + must be higher than the published one.' });
  if (/^publish_to:/m.test(pubspec ?? '') === false) F('warning', 'Build', 'publish-to', 'The app could be published to pub.dev by mistake', { fix: "Add publish_to: 'none' to pubspec.yaml." });
  const logs = r.find(dart, /(?<![\w.$])print\s*\(/);
  if (logs.length) F('warning', 'Leftovers', 'logs', 'Debug messages are written to the log', { places: logs, detail: 'print also writes in release builds.', fix: 'Use debugPrint inside kDebugMode, or a logger.' });
  const certificates = r.find(dart, /\bbadCertificateCallback\b/);
  if (certificates.length) F('problem', 'Security', 'certificates', 'Server certificates may not be checked', { places: certificates, fix: 'Make sure this code never runs in a release build.' });
  shared(c, r, 'Flutter', dart, { debugOnly: /main_(?:dev|development|staging|test)\.dart$/ });
}

async function runChecks({ projectRoot, registry }) {
  const ctx = makeProjectContext(projectRoot);
  const { components } = await detectComponents(registry, ctx);
  const apps = components.filter((x) => ['flutter', 'android', 'ios'].includes(x.technology) && x.role !== 'package');
  if (!apps.length) return null;
  const c = new Checks();
  const pubspecs = new Map(apps.filter((x) => x.technology === 'flutter').map((x) => [x.root, ctx.read(x.root === '.' ? 'pubspec.yaml' : `${x.root}/pubspec.yaml`) ?? '']));
  for (const x of apps) {
    const r = reader(ctx, registry, x);
    const platform = registry.technology(x.technology).adapter.platformVersions?.(ctx, x) ?? {};
    if (x.technology === 'flutter') flutterChecks(c, r, pubspecs.get(x.root));
    if (x.technology === 'android') androidChecks(c, r, platform);
    if (x.technology === 'ios') {
      const host = x.host_of?.startsWith('flutter:') ? pubspecs.get(x.host_of.slice(8)) ?? '' : '';
      const section = host.match(/^dependencies:\s*\n((?:[ \t#].*\n|\s*\n)*)/m)?.[1] ?? '';
      iosChecks(c, r, platform, { flutterPackages: [...section.matchAll(/^ {2}([a-z_0-9]+):/gm)].map((m) => m[1]) });
    }
  }

  // Secrets and key files, only those that git would publish.
  const g = repoRoot(projectRoot);
  const prefix = g ? repoPrefix(projectRoot) : '';
  const tracked = g && hasHead(g) ? new Set(lsTree(g, 'HEAD').map((f) => (prefix ? (f.startsWith(`${prefix}/`) ? f.slice(prefix.length + 1) : null) : f))) : null;
  const visible = ctx.files.filter((f) => !matchAny(SKIP, f) && (!tracked || tracked.has(f)));
  const keys = visible.filter((f) => matchAny(SENSITIVE_FILE_GLOBS, f) && !/\.(example|sample|template)$/.test(f));
  if (keys.length) c.add('problem', 'Project', 'Security', 'key-files', 'Keys or environment files are in git', { places: keys, fix: 'Remove them, add them to .gitignore, and replace every key they held.' });
  const secrets = [];
  for (const f of visible.filter((x) => /\.(dart|kts?|java|swift|m|gradle|xml|plist|json|ya?ml|properties|xcconfig|js|ts)$/.test(x) && !/(^|\/)(?:package-lock|Package\.resolved|test|tests|androidTest)\b/.test(x))) for (const s of findSecrets(ctx.read(f) ?? '')) secrets.push(`${f}:${s.line}`);
  if (secrets.length) c.add('problem', 'Project', 'Security', 'secrets', 'Possible secrets in the code', { places: secrets, detail: 'Anybody can read them in the published app.', fix: 'Move them to the server, and replace the keys.' });

  const gaps = translationGroups(ctx.files.filter((f) => !matchAny(SKIP, f))).flatMap((x) => translationGaps(x, (p) => ctx.read(p)));
  for (const x of gaps) c.add('warning', 'Project', 'Languages', `translations-${x.language}`, `${x.keys.length} text(s) are not translated to ${x.language}`, { places: [x.file], detail: x.keys.slice(0, 8).join(', ') });
  return { apps, checks: c.list };
}

const RANK = { problem: 0, warning: 1, manual: 2, ok: 3 };

/** The version of each app, without its build number: 1.4.0 */
async function appVersions({ projectRoot, registry }) {
  const ctx = makeProjectContext(projectRoot);
  const { components } = await detectComponents(registry, ctx);
  const out = [];
  for (const c of components.filter((x) => ['flutter', 'android', 'ios'].includes(x.technology) && x.role !== 'package')) {
    const files = ctx.files.filter((f) => (c.root === '.' || f.startsWith(`${c.root}/`)) && !matchAny(SKIP, f));
    const first = (names, re) => files.filter((f) => names.test(f)).map((f) => (ctx.read(f) ?? '').match(re)?.[1]).find(Boolean) ?? null;
    const version =
      c.technology === 'flutter' ? first(/(^|\/)pubspec\.yaml$/, /^version:\s*["']?([\w.-]+)/m)
      : c.technology === 'android' ? first(/\.gradle(\.kts)?$/, /\bversionName\s*(?:=\s*|\s+)["']([\w.-]+)["']/)
      : first(/\.pbxproj$|\.xcconfig$|(^|\/)project\.ya?ml$/, /\bMARKETING_VERSION["']?\s*[:=]\s*["']?(\d[\w.-]*)/) ?? first(/Info\.plist$/, /<key>CFBundleShortVersionString<\/key>\s*<string>(\d[\w.-]*)<\/string>/);
    if (version) out.push({ platform: { flutter: 'Flutter', android: 'Android', ios: 'iOS' }[c.technology], version, host: c.role === 'embedded_host' });
  }
  return out.sort((a, b) => Number(a.host) - Number(b.host));
}

const keyOf = (c) => `${c.platform}:${c.id}`;
/** Changes when the point itself changes, so an old tick is not kept for something new. Line numbers do not count. */
const hash = (c) => hashOf(c.title, c.detail, c.count, [...new Set(c.places.map((p) => p.replace(/:\d+$/, '')))].sort());

/** Ticks of the report before this one. A problem that is found again was not fixed, whatever its box says. */
function applyTicks(checks, boxes) {
  const since = { fixed: [], added: [], found_again: [], changed: [], kept: 0 };
  for (const c of checks) {
    const old = boxes.get(keyOf(c));
    c.confirmed = false;
    if (c.status === 'ok') continue;
    if (!old) since.added.push(`${c.platform}: ${c.title}`);
    if (!old?.checked) continue;
    if (c.status === 'problem') since.found_again.push(`${c.platform}: ${c.title}`);
    else if (old.hash === hash(c)) {
      c.confirmed = true;
      since.kept++;
    } else since.changed.push(`${c.platform}: ${c.title}`);
  }
  const open = readBoxes(checks.filter((c) => c.status !== 'ok').map((c) => box({ key: keyOf(c), text: '' })).join('\n'));
  for (const [key, b] of boxes.entries()) if (!open.has(key) && b.kind !== 'manual') since.fixed.push(b.text.replace(/^(?:Fixed|Looked at): /, ''));
  return since;
}

export async function releaseCommand({ projectRoot, registry, op, operation, flags }) {
  const { config } = loadConfig(fsReader(projectRoot));
  const versions = await appVersions({ projectRoot, registry });
  const version = versions[0]?.version ?? null;
  // Confirmed for 1.4.0 does not mean confirmed for 1.5.0: each version has its own folder and its own ticks.
  const folder = version?.replace(/^\.+/, '') || 'no-version';
  const out = operation === 'report' ? resolveOutput({ projectRoot, config, kind: 'release', flags }) : null;
  const name = out && chooseStem({ dir: out.abs(folder), rel: out.rel(folder), prefix: 'REL', suffix: SUFFIX, what: version ? `version ${version}` : 'this app', flags });
  const found = await op.step('Check the project before a release', async (detail) => {
    const r = await runChecks({ projectRoot, registry });
    if (r) detail(`${r.checks.length} check(s)`);
    return r;
  });
  if (!found) return { status: 'skipped', message: 'No Flutter, Android or iOS app was found in this project.' };
  const checks = found.checks.sort((a, b) => RANK[a.status] - RANK[b.status]).map((x) => ({ ...x, detail: x.detail && redact(x.detail) }));
  const count = (s) => checks.filter((x) => x.status === s).length;
  const res = {
    status: 'completed',
    version,
    versions: versions.map(({ host, ...v }) => v),
    ready: count('problem') === 0,
    summary: { problems: count('problem'), warnings: count('warning'), to_confirm: count('manual'), ok: count('ok') },
    checks,
    notes: ['Seneed read the source only. It did not build, sign or upload the app, and it cannot see your store pages.', 'Store rules change: follow the linked pages for the current ones.'],
  };
  if (out) {
    const boxes = readBoxes(name.previous ? fs.readFileSync(out.abs(`${folder}/${name.previous}${SUFFIX}`), 'utf8') : '');
    const since = applyTicks(checks, boxes);
    res.since = boxes.size ? { date: dayOf(name.previous), ...since } : null;
    res.summary.confirmed = checks.filter((c) => c.confirmed).length;
    res.file = out.write(`${folder}/${name.stem}${SUFFIX}`, releaseMarkdown(res, dayOf(name.stem)), op);
  }
  return res;
}

function releaseMarkdown(r, date) {
  const of = (s) => r.checks.filter((c) => c.status === s);
  const [problems, warnings, manual, ok] = [of('problem'), of('warning'), of('manual'), of('ok')];
  const look = warnings.filter((c) => !c.confirmed);
  const confirm = manual.filter((c) => !c.confirmed);
  const s = r.since;
  const decision = problems.length
    ? `⛔ Not ready: fix ${plural(problems.length, 'problem')} first`
    : look.length || confirm.length
      ? `⚠️ Almost ready: ${[look.length ? `look at ${plural(look.length, 'point')}` : null, confirm.length ? `confirm ${plural(confirm.length, 'point')}` : null].filter(Boolean).join(' and ')}`
      : '✅ Nothing is left to do in this check';
  const line = (names, label) => (names.length ? [`- ${label}: ${list(names.map(plain))}`] : []);
  const since = !s ? [] : [
    `**Since the last check (${s.date}):** ${s.fixed.length} solved, ${s.added.length} new, ${s.kept} of your ticks kept.`,
    '',
    ...line(s.fixed, '✅ Solved'),
    ...line(s.added, '🆕 New'),
    ...line(s.found_again, '⚠️ Ticked before, but still there, so the box is empty again'),
    ...line(s.changed, '🔁 Changed since you ticked it, so please look again'),
  ];
  const title = (c) => plain(`${c.platform}: ${c.title}`);
  const issues = [...problems, ...warnings].map((c) => ({
    priority: c.status === 'problem' ? 'must' : 'should',
    title: `${c.platform}: ${c.title}`,
    where: c.places.length ? `\`${c.places[0].split('/').pop()}\`${c.count > 1 ? ` and ${c.count - 1} more` : ''}` : c.area,
    why: c.detail,
    solution: c.fix,
    extra: c.source ? [`- **Source:** ${c.source}`] : [],
    places: c.places,
    tick: { key: keyOf(c), hash: hash(c), kind: c.status, checked: c.confirmed, label: `${c.status === 'problem' ? 'Fixed' : 'Looked at'}: ${title(c)}` },
  }));
  const steps = [];
  if (problems.length) steps.push(`**Fix** the ${plural(problems.length, 'problem')} marked 🔴.`);
  if (look.length) steps.push(`**Look at** the ${plural(look.length, 'point')} marked 🟡, and tick what is fine as it is.`);
  if (confirm.length) steps.push(`**Confirm** ${plural(confirm.length, 'point')} with the person who manages the store account, and tick them.`);
  steps.push(steps.length ? '**Run the check again.** Your ticks stay.' : 'Test the release build on a real phone, then publish.');
  return renderPeopleReport({
    title: `Release check${r.version ? `: version ${r.version}` : ''}`,
    command: '/seneed:release report',
    date,
    decision,
    decisionNote: 'This is about the code only. The stores and your team make the final decision.',
    summary: r.versions.length > 1 ? [`Versions in this project: ${r.versions.map((v) => `${v.platform} ${v.version}`).join(', ')}.`] : r.version ? [] : ['The version of the app could not be read from the project.'],
    counts: [['🔴 Must fix', problems.length], ['🟡 Look at', look.length], ['👤 Only you can confirm', confirm.length], ['✅ Done', ok.length + r.checks.filter((c) => c.confirmed).length]],
    since,
    issues,
    sections: [
      { title: '👤 Confirm yourself', lines: manual.flatMap((c) => [box({ key: keyOf(c), hash: hash(c), kind: 'manual', checked: c.confirmed, text: `**${title(c)}.**${c.detail ? ` ${plain(c.detail)}` : ''}${c.fix ? ` _What to do:_ ${plain(c.fix)}` : ''}${c.source ? ` ([source](${c.source}))` : ''}` }), ...c.places.slice(0, 5).map((p) => `  - \`${p}\``)]) },
      { title: 'Checked and fine', lines: ok.map((c) => `- ${title(c)}`) },
    ],
    steps,
    notes: r.notes,
  });
}

export function releaseText(res) {
  if (res.status === 'skipped') return `release: ${res.message}`;
  const s = res.summary;
  const L = [`${res.ready ? 'No blocking problem found' : `${s.problems} problem(s) to fix before the release`}; ${s.warnings} warning(s), ${s.to_confirm} to confirm, ${s.ok} fine`];
  for (const c of res.checks.filter((x) => x.status !== 'ok')) L.push(`  ${{ problem: 'FIX', warning: 'LOOK', manual: 'CONFIRM' }[c.status].padEnd(8)} ${c.platform}: ${c.title}${c.places.length ? `  ${c.places[0]}${c.count > 1 ? ` and ${c.count - 1} more` : ''}` : ''}`);
  if (res.since) L.push(`since ${res.since.date}: ${res.since.fixed.length} solved, ${res.since.added.length} new, ${res.since.found_again.length} ticked but still there`);
  if (res.file) L.push(`Report: ${res.file}`);
  for (const n of res.notes) L.push(`note: ${n}`);
  return L.join('\n');
}
