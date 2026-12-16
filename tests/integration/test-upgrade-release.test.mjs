// /seneed:test, /seneed:upgrade and /seneed:release on small projects with known gaps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { FIXTURES, FLUTTER_EXAMPLE, tempProject, cleanup, cli, write, read, commitAll, git } from '../helpers.mjs';
import { compareVersions } from '../../plugins/seneed/modules/upgrade/index.mjs';

const project = (name) => tempProject(name === 'flutter' ? FLUTTER_EXAMPLE : path.join(FIXTURES, name));
const changed = (dir) => git(dir, 'status', '--porcelain').split('\n').map((l) => l.slice(3)).filter((f) => f && !f.startsWith('.seneed'));

test('test: classes, functions and business rules that no test names', () => {
  const dir = project('flutter');
  try {
    write(dir, '.seneed/context/business.md', '# Business knowledge\n\n## Business rules\n\n- **ORD-001**: Cancel only while pending.\n- **ORD-002**: A reason is optional.\n');
    write(dir, 'lib/features/orders/domain/usecases/cancel_order_usecase.dart', `class CancelOrderUseCase {
  CancelOrderUseCase(this.repository);
  final Object repository;
  Future<void> call(String id) async {}
  bool canCancel(String status) => status == 'pending';
  String describe(String id) { return id; }
  void _hidden() {}
}
`);
    write(dir, 'test/features/orders/cancel_test.dart', `// CustomerBloc is only named in this comment
void main() {
  test('ORD-001 cancels while pending', () { expect(CancelOrderUseCase(null).canCancel('pending'), true); });
}
`);
    const r = cli(dir, ['test']);
    assert.equal(r.code, 0, r.stdout);
    assert.deepEqual(r.json.rules_without_tests.map((x) => x.id), ['ORD-002']);
    const names = r.json.without_tests.map((c) => c.name);
    assert.ok(names.includes('CustomerBloc'), 'a comment is not a test');
    assert.ok(!names.includes('CancelOrderUseCase') && !names.includes('OrderRepository'), 'tested classes and interfaces are left out');
    assert.equal(r.json.without_tests.find((c) => c.name === 'OrderListPage').suggested_file, 'test/features/orders/presentation/pages/order_list_page_test.dart');
    assert.deepEqual(r.json.partly_tested.find((c) => c.name === 'CancelOrderUseCase').not_mentioned, ['describe']);
    assert.ok(cli(dir, ['test', 'feature', 'orders']).json.without_tests.every((c) => c.feature === 'orders'));
    assert.equal(cli(dir, ['test', 'feature', 'order']).json.suggestion, 'orders');
    const report = cli(dir, ['test', 'report', '--output', 'quality']);
    assert.match(report.json.file, /^quality\/whole-project\/TEST-\d{8}-report\.md$/);
    assert.match(read(dir, report.json.file), /- \[ \] Test written: ORD-002 <!-- seneed:rule:ORD-002/);
  } finally {
    cleanup(dir);
  }
});

test('test: native projects put tests where their build finds them', () => {
  const android = project('android_modern');
  const ios = project('ios_modern');
  try {
    const a = Object.fromEntries(cli(android, ['test']).json.without_tests.map((c) => [c.name, c.suggested_file]));
    assert.equal(a.CartViewModel, 'feature/cart/src/test/kotlin/com/acme/feature/cart/CartViewModelTest.kt');
    assert.equal(a.CartScreen, 'feature/cart/src/androidTest/kotlin/com/acme/feature/cart/CartScreenTest.kt');
    const i = Object.fromEntries(cli(ios, ['test']).json.without_tests.map((c) => [c.name, c.suggested_file]));
    assert.equal(i.OrdersClient, 'Packages/Networking/Tests/NetworkingTests/OrdersClientTests.swift');
    assert.equal(i.OrderListView, 'Packages/OrdersFeature/Tests/OrdersFeatureTests/OrderListViewTests.swift', 'a view that is a screen');
    assert.ok(!('OrderRow' in i), 'a small view is not a screen');
  } finally {
    cleanup(android);
    cleanup(ios);
  }
});

test('upgrade: writes a plan with the places to change, in order, and changes nothing', () => {
  const dir = project('android_modern');
  try {
    write(dir, 'gradle/libs.versions.toml', read(dir, 'gradle/libs.versions.toml').replace('targetSdk = "37"', 'targetSdk = "34"').replace('9.2.0', '8.5.0'));
    write(dir, 'app/src/main/kotlin/com/acme/shop/Old.kt', `package com.acme.shop
class Old : ComponentActivity() {
    // override fun onBackPressed() in a comment
    override fun onBackPressed() { super.onBackPressed() }
    fun bar() { window.statusBarColor = 0 }
}
`);
    write(dir, 'core/data/build.gradle', "plugins { id 'org.jetbrains.kotlin.android' }\nandroid { kotlinOptions { jvmTarget = '17' } }\n");
    commitAll(dir);
    const check = cli(dir, ['upgrade']);
    assert.deepEqual(check.json.targets.map((t) => [t.target, t.current, t.can_upgrade]), [['target-sdk', '34', true], ['agp', '8.5.0', true], ['kotlin', '2.3.0', false]]);
    const r = cli(dir, ['upgrade', 'plan', 'target-sdk', '36']);
    assert.equal(r.code, 0, r.stdout);
    assert.deepEqual(r.json.tasks.map((t) => t.id), ['prepare', 'edge-to-edge', 'back', 'raise-version', 'verify']);
    assert.ok(r.json.not_affected.some((x) => /Do Not Disturb/.test(x.title)));
    assert.ok(!JSON.stringify(r.json).includes('Certificate transparency'), 'API 37 is not part of this plan');
    const plan = read(dir, r.json.file);
    assert.match(plan, /Old\.kt:4`: `override fun onBackPressed/);
    assert.doesNotMatch(plan, /Old\.kt:3`/);
    assert.match(plan, /developer\.android\.com\/about\/versions\/16/);
    assert.match(plan, /libs\.versions\.toml:\d+`: `targetSdk = "34"/);
    assert.deepEqual(changed(dir), ['docs/'], 'only the plan was written');
    assert.deepEqual(cli(dir, ['upgrade', 'plan', 'agp', '9.0']).json.tasks.map((t) => t.id), ['prepare', 'built-in-kotlin', 'raise-version', 'check-changed-defaults', 'verify']);
    assert.equal(cli(dir, ['upgrade', 'plan', 'kotlin']).json.status, 'up_to_date');
    assert.equal(cli(dir, ['upgrade', 'plan', 'targt-sdk']).json.suggestion, 'target-sdk');
    assert.equal(cli(dir, ['upgrade', 'plan', 'agp', 'newest']).code, 1);
  } finally {
    cleanup(dir);
  }
});

test('upgrade: accepts researched tasks only with a source and real files, and says where its notes end', () => {
  const dir = project('android_modern');
  try {
    const task = (extra) => ({ tasks: [{ id: 'hilt', title: 'Update Hilt', description: 'Source: https://dagger.dev', files: [{ path: 'gradle/libs.versions.toml', action: 'modify' }], done_when: ['It builds'], ...extra }], risks: ['A library may lag behind'] });
    const run = (data) => {
      write(dir, '.seneed/cache/t.json', JSON.stringify(data));
      return cli(dir, ['upgrade', 'plan', 'target-sdk', '38', '--input', '.seneed/cache/t.json']).json;
    };
    const ok = run(task({}));
    assert.equal(ok.needs_research, true);
    assert.deepEqual(ok.tasks.map((t) => t.id), ['prepare', 'raise-version', 'hilt', 'verify']);
    assert.ok(ok.notes.some((n) => /notes up to 37/.test(n)) && ok.notes.includes('A library may lag behind'));
    assert.match(run(task({ description: 'From memory' })).message, /official page/);
    assert.match(run(task({ files: [{ path: 'no/such.kt', action: 'modify' }] })).message, /does not exist/);
    assert.match(run(task({ depends_on: ['nothing'] })).message, /depends on nothing/);
    assert.match(run(task({ id: 'verify' })).message, /already used/);
  } finally {
    cleanup(dir);
  }
  assert.ok(compareVersions('3.9', '3.10') < 0 && compareVersions('9.0', '9') === 0 && compareVersions('>=3.22.0', '3.19') > 0);
});

test('upgrade: Flutter, Swift and the iOS SDK', () => {
  const flutter = project('flutter');
  const ios = project('ios_modern');
  try {
    write(flutter, '.fvmrc', '{"flutter": "3.24.1"}');
    write(flutter, 'lib/old.dart', "final a = Colors.red.withOpacity(0.5); // .withOpacity(\nfinal b = describeEnum(x);\nfinal c = 'describeEnum(x)';\n");
    const r = cli(flutter, ['upgrade', 'plan', 'flutter', '3.47']);
    assert.equal(r.json.from, '3.24.1');
    const order = r.json.tasks.map((t) => t.id);
    assert.ok(order.indexOf('describe-enum') < order.indexOf('raise-version') && order.indexOf('with-opacity') > order.indexOf('raise-version'), 'a new API is used only after the upgrade');
    assert.doesNotMatch(read(flutter, r.json.file), /old\.dart:3/);

    write(ios, 'project.yml', read(ios, 'project.yml').replace('SWIFT_VERSION: "6.0"', 'SWIFT_VERSION: "5.0"'));
    write(ios, 'Store/Shared.swift', 'final class Shared {\n    static var count = 0\n    @MainActor\n    static var safe = 0\n    static var computed: Int { 1 }\n    static let shared = Shared()\n}\n');
    const s = cli(ios, ['upgrade', 'plan', 'swift']);
    const plan = read(ios, s.json.file);
    assert.match(plan, /Shared\.swift:2`/);
    assert.doesNotMatch(plan, /Shared\.swift:[45]`/);
    assert.deepEqual(s.json.tasks.map((t) => t.id), ['prepare', 'shared-variables', 'raise-version', 'check-shared-objects', 'verify']);
    const sdk = cli(ios, ['upgrade', 'plan', 'xcode', '27']).json;
    assert.ok(sdk.not_affected.some((x) => /scene life cycle/.test(x.title)), 'a SwiftUI app already has scenes');
  } finally {
    cleanup(flutter);
    cleanup(ios);
  }
});

test('release: problems, warnings and points to confirm, for every platform', () => {
  const android = project('android_modern');
  const ios = project('ios_modern');
  const flutter = project('flutter');
  const byId = (dir) => Object.fromEntries(cli(dir, ['release']).json.checks.map((c) => [`${c.platform}:${c.id}`, c]));
  try {
    const clean = byId(android);
    assert.equal(clean['Android:target-sdk'].status, 'ok');
    assert.ok(!Object.values(clean).some((c) => c.status === 'problem'), JSON.stringify(Object.values(clean).filter((c) => c.status === 'problem')));
    write(android, 'app/build.gradle.kts', 'plugins { id("com.android.application") }\nandroid { defaultConfig { targetSdk = 35 }\n signingConfigs { create("up") { storePassword = "hunter22" } }\n buildTypes { release { isDebuggable = true; signingConfig = signingConfigs.getByName("debug") } } }\n');
    write(android, 'app/src/main/kotlin/com/acme/shop/Left.kt', 'package com.acme.shop\nval a = "http://10.0.2.2:8080"\nval b = "https://api.staging.acme.com/v1"\n// val c = "http://localhost"\nfun f() { Log.d("t", "x") }\n');
    write(android, 'app/src/main/AndroidManifest.xml', read(android, 'app/src/main/AndroidManifest.xml').replace('<application', '<uses-permission android:name="android.permission.READ_SMS" />\n  <application'));
    write(android, 'app/upload.jks', 'key');
    commitAll(android);
    const a = byId(android);
    for (const id of ['target-sdk', 'debuggable', 'debug-key', 'key-password', 'local-address']) assert.equal(a[`Android:${id}`]?.status, 'problem', id);
    assert.deepEqual(a['Android:local-address'].places, ['app/src/main/kotlin/com/acme/shop/Left.kt:2'], 'comments do not count');
    assert.equal(a['Android:test-server'].status, 'warning');
    assert.equal(a['Android:permission-read_sms'].status, 'manual');
    assert.deepEqual(a['Project:key-files'].places, ['app/upload.jks']);
    const out = cli(android, ['release', 'report']);
    assert.equal(out.json.ready, false);
    assert.doesNotMatch(out.stdout + read(android, out.json.file), /hunter22/, 'a password is never shown');

    write(ios, 'Store/Info.plist', '<plist><dict><key>NSCameraUsageDescription</key><string></string></dict></plist>');
    write(ios, 'Store/Use.swift', 'import AVFoundation\nlet d = AVCaptureDevice.default(for: .video)\nlet c = CNContactStore()\nlet u = UserDefaults.standard\n');
    const i = byId(ios);
    assert.equal(i['iOS:usage-NSContactsUsageDescription'].status, 'problem');
    assert.ok(!i['iOS:usage-NSCameraUsageDescription']);
    assert.equal(i['iOS:usage-empty'].status, 'problem');
    assert.match(i['iOS:privacy-manifest'].detail, /UserDefaults/);
    write(ios, 'Store/PrivacyInfo.xcprivacy', '<plist><dict><key>x</key><string>NSPrivacyAccessedAPICategoryUserDefaults</string></dict></plist>');
    assert.equal(byId(ios)['iOS:privacy-manifest'].status, 'ok');

    write(flutter, 'pubspec.yaml', read(flutter, 'pubspec.yaml').replace(/^dependencies:\s*$/m, 'dependencies:\n  camera: ^0.11.0'));
    write(flutter, 'lib/log.dart', "void f() { print('x'); }\n// print('y')\n");
    const f = byId(flutter);
    assert.deepEqual(f['Flutter:logs'].places, ['lib/log.dart:1']);
    assert.match(f['iOS:usage-NSCameraUsageDescription'].detail, /package camera/);
  } finally {
    cleanup(android);
    cleanup(ios);
    cleanup(flutter);
  }
});
