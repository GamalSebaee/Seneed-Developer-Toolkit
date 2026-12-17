// Modern native projects: Gradle modules with a version catalog, Compose, Navigation 3 and Ktor; an XcodeGen app
// with local Swift packages, Observation, value-based navigation and its own API client.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FIXTURES, tempProject, cleanup, cli, write, read, git, commitAll, latestReview } from '../helpers.mjs';

const json = (dir, f) => JSON.parse(read(dir, `.seneed/index/${f}.json`));
const endpoints = (dir) => json(dir, 'api').endpoints;
const ids = (dir) => endpoints(dir).map((e) => e.id).sort();
const screens = (dir) => Object.fromEntries(json(dir, 'ui').apps.flatMap((a) => a.screens).map((s) => [s.name, s]));
const opens = (s) => s.opens.map((o) => o.screen).sort();
const review = (dir) => {
  const r = cli(dir, ['review', '--deterministic-only']);
  return { ...r, findings: latestReview(dir).findings };
};
const rules = (findings, file) => findings.filter((f) => f.file.endsWith(file)).map((f) => f.rule_id).sort();

test('android: modules, SDK levels, libraries, features and measured standards', () => {
  const dir = tempProject(path.join(FIXTURES, 'android_modern'));
  try {
    const r = cli(dir, ['init']);
    assert.deepEqual(r.json.project.components.map((c) => [c.technology, c.root]), [['android', '.']], 'build-logic is not an app');
    const s = r.json.facts.detected['android.structure'];
    assert.deepEqual([s.platform.compile_sdk, s.platform.target_sdk, s.platform.min_sdk], [37, 37, 26], 'read from the version catalog');
    assert.equal(s.platform.android_gradle_plugin, '9.2.0');
    assert.equal(s.platform.kotlin, '2.3.0');
    assert.equal(s.ui_toolkit, 'compose');
    const libs = r.json.facts.detected['android.libraries'];
    assert.deepEqual([libs.networking, libs.navigation, libs.dependency_injection], ['ktor', 'navigation3', 'hilt']);
    assert.deepEqual(r.json.facts.detected['android.features'].sort(), ['cart', 'orders'], 'api and impl modules are one feature');
    assert.equal(r.json.proposed_standards.naming.suffixes.viewmodel, 'ViewModel.kt');
    assert.equal(r.json.proposed_standards.architecture.pattern, 'clean_architecture');
    cli(dir, ['scan']);
    const role = Object.fromEntries(json(dir, 'components').components.map((c) => [c.name, c.role]));
    assert.deepEqual([role.OrdersViewModel, role.OrderDao, role.ShopDatabase, role.OrdersClient, role.OrdersKey, role.ShopApplication], ['viewmodel', 'dao', 'database', 'api', 'route', 'application']);
    assert.ok(!('OrdersScreenPreview' in role), 'previews are not components');
  } finally {
    cleanup(dir);
  }
});

test('android: Ktor, @Resource and OkHttp calls', () => {
  const dir = tempProject(path.join(FIXTURES, 'android_modern'));
  try {
    assert.equal(cli(dir, ['api', 'scan']).code, 0);
    assert.deepEqual(ids(dir), ['DELETE:/cart/{cartId}/items', 'DELETE:/orders/{id}', 'GET:/cart', 'GET:/orders', 'GET:/orders/{id}', 'GET:/orders/{id}/tracking', 'POST:/orders', 'PUT:/cart']);
    const ep = (id) => endpoints(dir).find((e) => e.id === id);
    assert.equal(ep('GET:/orders').response_model, 'List<OrderResponse>');
    assert.deepEqual(ep('GET:/orders').parameters.map((p) => [p.name, p.type, p.required]), [['page', 'integer', true], ['status', 'string', false]]);
    assert.equal(ep('POST:/orders').request_model, 'CreateOrderRequest');
    assert.equal(ep('GET:/orders/{id}/tracking').response_model, 'TrackingResponse');
    assert.equal(ep('PUT:/cart').client, 'okhttp');
    assert.ok(ep('PUT:/cart').unresolved.includes('request body'), 'says what it does not know');
    assert.ok(json(dir, 'api').base_urls.some((b) => b.value === 'https://api.acme.test/v2'));
  } finally {
    cleanup(dir);
  }
});

test('android: Navigation 3 keys connect screens across modules', () => {
  const dir = tempProject(path.join(FIXTURES, 'android_modern'));
  try {
    cli(dir, ['ui', 'scan']);
    const s = screens(dir);
    assert.equal(s.OrdersScreen.first_screen, true);
    assert.deepEqual(s.OrdersScreen.routes, ['OrdersKey']);
    assert.deepEqual(opens(s.OrdersScreen), ['CartScreen', 'OrderDetailsScreen']);
    assert.deepEqual(opens(s.CartScreen), ['CheckoutRoute']);
    assert.ok(s.OrdersScreen.elements.includes('MediumFlexibleTopAppBar'));
    assert.ok(s.OrdersScreen.texts.includes('My orders'));
    const colors = json(dir, 'ui').apps[0].colors.named;
    assert.equal(colors.find((c) => c.name === 'Danger').value, '#B3261E');
    assert.equal(colors.find((c) => c.name === 'theme.primary' && c.theme === 'dark').value, '#D0BCFF');
  } finally {
    cleanup(dir);
  }
});

test('android: type-safe Navigation Compose with helper functions', () => {
  const dir = tempProject(path.join(FIXTURES, 'android_modern'));
  try {
    const at = 'feature/profile/src/main/kotlin/com/acme/feature/profile';
    write(dir, `${at}/ProfileNavigation.kt`, `package com.acme.feature.profile
@Serializable data object Profile
@Serializable data class Edit(val id: String)
fun NavController.navigateToEdit(id: String) = navigate(Edit(id))
fun NavGraphBuilder.profileScreen(onEdit: (String) -> Unit) {
    composable<Profile> { ProfileScreen(onEdit) }
    composable<Edit> { EditScreen() }
}
@Composable fun ProfileScreen(onEdit: (String) -> Unit) { Button(onClick = { onEdit("1") }) { Text("Edit") } }
@Composable fun EditScreen() { Text("Edit profile") }
`);
    write(dir, 'app/src/main/kotlin/com/acme/shop/ProfileHost.kt', `package com.acme.shop
@Composable fun ProfileHost(navController: NavHostController) {
    NavHost(navController, startDestination = Profile) { profileScreen(onEdit = navController::navigateToEdit) }
}
`);
    cli(dir, ['ui', 'scan']);
    const s = screens(dir);
    assert.equal(s.ProfileScreen.first_screen, true);
    assert.deepEqual(opens(s.ProfileScreen), ['EditScreen']);
  } finally {
    cleanup(dir);
  }
});

test('android: platform rules find real problems and leave good code alone', () => {
  const dir = tempProject(path.join(FIXTURES, 'android_modern'));
  try {
    cli(dir, ['init']);
    assert.equal(cli(dir, ['config', 'approve', '--by', 'Test Lead']).code, 0);
    commitAll(dir);
    const src = 'app/src/main/kotlin/com/acme/shop';
    write(dir, `${src}/Bad.kt`, `package com.acme.shop
import androidx.compose.runtime.collectAsState
class Bad : ComponentActivity() {
    override fun onBackPressed() { super.onBackPressed() }
    fun go() { GlobalScope.launch { } }
    fun wait() = runBlocking { }
    val p = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_UPDATE_CURRENT)
}
@Composable fun Counter(vm: VM) { val s by vm.state.collectAsState() }
`);
    write(dir, `${src}/Good.kt`, `package com.acme.shop
// GlobalScope.launch { } and runBlocking { } in a comment
class Good(private val scope: CoroutineScope) {
    val text = "GlobalScope.launch { } runBlocking { }"
    val p = PendingIntent.getActivity(
        context, 0, intent(a, b),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    fun q(flags: Int) = PendingIntent.getService(context, 0, intent, flags)
    fun onBackPressedCompat() = Unit
    fun older() = if (Build.VERSION.SDK_INT >= 31) PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_MUTABLE)
        else PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT)
}
open class ResultListener : Listener {
    override fun onActivityResult(activity: Activity, code: Int) = Unit
}
`);
    write(dir, 'app/src/test/kotlin/com/acme/shop/WaitTest.kt', 'package com.acme.shop\nclass WaitTest { fun t() = runBlocking { } }\n');
    write(dir, 'shared/src/commonMain/kotlin/com/acme/shared/Common.kt', 'package com.acme.shared\nimport androidx.compose.runtime.collectAsState\n@Composable fun Common(f: Flow<Int>) { val s by f.collectAsState(0) }\n');
    write(dir, 'app/src/main/kotlin/com/acme/shop/package-info.java', 'package com.acme.shop;\n');
    write(dir, 'core/domain/src/main/kotlin/com/acme/core/domain/LoadCartUseCase.kt', 'package com.acme.core.domain\nimport com.acme.core.data.ShopDatabase\nclass LoadCartUseCase(val db: ShopDatabase)\n');
    write(dir, 'app/src/main/AndroidManifest.xml', read(dir, 'app/src/main/AndroidManifest.xml').replace('</application>', '  <receiver android:name=".Boot">\n      <intent-filter><action android:name="android.intent.action.BOOT_COMPLETED" /></intent-filter>\n    </receiver>\n    <service android:name=".Sync" />\n  </application>'));
    const { findings } = review(dir);
    assert.deepEqual(rules(findings, 'Bad.kt'), ['ANDROID-COMPOSE-001', 'ANDROID-COROUTINE-001', 'ANDROID-COROUTINE-001', 'ANDROID-PLATFORM-001', 'ANDROID-SEC-001']);
    assert.ok(findings.filter((f) => f.file.endsWith('Bad.kt')).every((f) => f.introduced_by_change === true && f.line > 0));
    for (const clean of ['Good.kt', 'WaitTest.kt', 'Common.kt', 'package-info.java']) assert.deepEqual(rules(findings, clean), [], clean);
    assert.deepEqual(rules(findings, 'LoadCartUseCase.kt'), ['ANDROID-ARCH-001']);
    const manifest = findings.filter((f) => f.file.endsWith('AndroidManifest.xml'));
    assert.deepEqual(manifest.map((f) => f.rule_id), ['ANDROID-MANIFEST-001'], 'the exported activity and the private service are fine');
    assert.match(manifest[0].evidence, /\.Boot/);
  } finally {
    cleanup(dir);
  }
});

test('android: a domain layer that uses data is an architecture, not a violation', () => {
  const dir = tempProject(path.join(FIXTURES, 'android_modern'));
  try {
    write(dir, 'core/domain/src/main/kotlin/com/acme/core/domain/GetOrdersUseCase.kt', 'package com.acme.core.domain\nimport com.acme.core.data.DefaultOrdersRepository\nclass GetOrdersUseCase(val r: DefaultOrdersRepository)\n');
    const r = cli(dir, ['init']);
    assert.ok(!(r.json.proposed_standards.architecture.forbidden_dependencies ?? []).some((d) => d.from === 'domain' && d.to === 'data'));
    assert.match(r.json.evidence['architecture.forbidden_dependencies'], /domain -> data not proposed/);
  } finally {
    cleanup(dir);
  }
});

test('ios: an XcodeGen app and its local packages are one project', () => {
  const dir = tempProject(path.join(FIXTURES, 'ios_modern'));
  try {
    const r = cli(dir, ['init']);
    assert.deepEqual(r.json.project.components, [{ technology: 'ios', root: '.', role: 'application' }]);
    const s = r.json.facts.detected['ios.structure'];
    assert.deepEqual([s.platform.deployment_target, s.platform.swift_version, s.platform.strict_concurrency], ['18.0', '6.0', 'complete']);
    assert.deepEqual(s.local_modules, ['Networking', 'OrdersFeature']);
    const libs = r.json.facts.detected['ios.libraries'];
    assert.deepEqual([libs.ui, libs.storage, libs.testing, libs.image_loading], ['swiftui', 'swiftdata', 'swift_testing', 'nuke']);
    assert.deepEqual(r.json.facts.detected['ios.features'], ['Orders']);
    cli(dir, ['scan']);
    const role = Object.fromEntries(json(dir, 'components').components.map((c) => [c.name, c.role]));
    assert.deepEqual([role.OrderListModel, role.CartFeature, role.CachedOrder, role.Router, role.StoreApp], ['viewmodel', 'reducer', 'entity', 'coordinator', 'app']);
    assert.ok(!('func' in role), 'class func is not a type');
  } finally {
    cleanup(dir);
  }
});

test('ios: calls through the project API client; the client itself is not an endpoint', () => {
  const dir = tempProject(path.join(FIXTURES, 'ios_modern'));
  try {
    assert.equal(cli(dir, ['api', 'scan']).code, 0);
    assert.deepEqual(ids(dir), ['GET:/orders', 'POST:/orders', 'POST:/orders/{id}/cancel']);
    const ep = (id) => endpoints(dir).find((e) => e.id === id);
    assert.equal(ep('GET:/orders').response_model, 'List<OrderDTO>');
    assert.deepEqual(ep('GET:/orders').parameters.map((p) => [p.name, p.in, p.type]), [['page', 'query', 'integer']]);
    assert.equal(ep('POST:/orders').request_model, 'NewOrder');
    assert.equal(ep('POST:/orders/{id}/cancel').response_model, 'OrderDTO');
    assert.ok(json(dir, 'api').base_urls.some((b) => b.value === 'https://api.acme.test/v2'));
  } finally {
    cleanup(dir);
  }
});

test('ios: value-based navigation, tabs and asset symbols', () => {
  const dir = tempProject(path.join(FIXTURES, 'ios_modern'));
  try {
    write(dir, 'Store/Assets.xcassets/brand-accent.colorset/Contents.json', JSON.stringify({ colors: [{ idiom: 'universal', color: { components: { red: '0x10', green: '0x20', blue: '0x30', alpha: '1.000' } } }] }));
    write(dir, 'Store/Badge.swift', 'import SwiftUI\nstruct Badge: View { var body: some View { Text("New").foregroundStyle(.brandAccent).background(Color(.brandAccent)) } }\n');
    cli(dir, ['ui', 'scan']);
    const s = screens(dir);
    assert.equal(s.RootView.first_screen, true);
    assert.deepEqual(opens(s.OrderListView), ['FilterView', 'OrderDetailView', 'SettingsView']);
    assert.deepEqual(s.OrderDetailView.routes, ['Route.order']);
    assert.ok(s.CartView, 'a tab is a screen');
    assert.ok(!s.OrderRow, 'the label of a link is not a screen');
    assert.equal(json(dir, 'ui').apps[0].colors.named.find((c) => c.name === 'asset.brand-accent').uses, 2);
  } finally {
    cleanup(dir);
  }
});

test('ios: platform rules find real problems and leave good code alone', () => {
  const dir = tempProject(path.join(FIXTURES, 'ios_modern'));
  try {
    write(dir, 'Store/Domain/Order.swift', 'import Foundation\nstruct Order { let id: String }\n');
    commitAll(dir);
    cli(dir, ['init']);
    assert.equal(cli(dir, ['config', 'approve', '--by', 'Test Lead']).code, 0);
    commitAll(dir);
    write(dir, 'Store/Bad.swift', `import UIKit
final class Bad: @unchecked Sendable {
    func a() { DispatchQueue.main.sync { } }
    func b(_ t: String) { UserDefaults.standard.set(t, forKey: "accessToken") }
    var w: UIWindow? { UIApplication.shared.keyWindow }
}
`);
    write(dir, 'Store/Good.swift', `import SwiftUI
// DispatchQueue.main.sync { }
struct Good: View {
    @AppStorage("theme") var theme = "DispatchQueue.main.sync"
    class func make() {}
    var body: some View { NavigationStack { Text("UIWebView") } }
    func save() { UserDefaults.standard.set(true, forKey: "onboardingDone") }
}
`);
    write(dir, 'Store/String+trimmed.swift', 'extension String { var trimmed: String { self } }\n');
    write(dir, 'Store/Store-Bridging-Header.h', '#import <Foundation/Foundation.h>\n');
    write(dir, 'Store/Domain/OrderRule.swift', 'import SwiftUI\nstruct OrderRule {}\n');
    write(dir, 'Store/Info.plist', '<plist><dict><key>UIDesignRequiresCompatibility</key>\n<true/><key>NSAppTransportSecurity</key><dict><key>NSAllowsArbitraryLoads</key><true/></dict></dict></plist>\n');
    const { findings } = review(dir);
    assert.deepEqual(rules(findings, 'Bad.swift'), ['IOS-CONCURRENCY-001', 'IOS-CONCURRENCY-002', 'IOS-PLATFORM-001', 'IOS-SEC-001']);
    for (const clean of ['Good.swift', 'String+trimmed.swift', 'Store-Bridging-Header.h']) assert.deepEqual(rules(findings, clean), [], clean);
    assert.deepEqual(rules(findings, 'OrderRule.swift'), ['IOS-ARCH-001']);
    assert.deepEqual(rules(findings, 'Info.plist'), ['IOS-PLATFORM-002', 'IOS-SEC-001']);
  } finally {
    cleanup(dir);
  }
});

test('reviewers get the versions of the project and only the changes that apply to them', () => {
  for (const [fixture, file, yes, no] of [
    ['android_modern', 'app/src/main/kotlin/com/acme/shop/New.kt', [/target_sdk = 37/, /targetSdk 37\+/, /Navigation 3/], null],
    ['android_app', 'app/src/main/java/com/acme/shop/New.kt', [/^android at/], /targetSdk 37\+|Navigation 3/],
    ['ios_modern', 'Store/New.swift', [/deployment_target = 18\.0/, /@Observable models/, /SwiftData/], /No scene manifest/],
  ]) {
    const dir = tempProject(path.join(FIXTURES, fixture));
    try {
      write(dir, file, file.endsWith('.kt') ? 'package com.acme.shop\nclass New\n' : 'struct New {}\n');
      cli(dir, ['review']);
      const cache = path.join(dir, '.seneed/cache/reviews');
      const context = JSON.parse(fs.readFileSync(path.join(cache, fs.readdirSync(cache)[0], 'context.json'), 'utf8')).platform_context.join('\n');
      for (const re of yes) assert.match(context, re, fixture);
      if (no) assert.doesNotMatch(context, no, fixture);
    } finally {
      cleanup(dir);
    }
  }
});

test('native: CocoaPods libraries are found, generated code is left out, an Activity parameter is not an Activity', () => {
  const ios = tempProject(null);
  const android = tempProject(path.join(FIXTURES, 'android_modern'));
  try {
    write(ios, 'Player.podspec', "Pod::Spec.new do |s|\n  s.name = 'Player'\n  s.platform = :ios, '15.0'\nend\n");
    write(ios, 'Classes/Player.swift', 'final class Player {}\n');
    write(ios, 'Classes/Messages.g.swift', 'class codec: @unchecked Sendable {}\n');
    const r = cli(ios, ['init']);
    assert.deepEqual(r.json.project.components, [{ technology: 'ios', root: '.', role: 'package' }]);
    assert.equal(r.json.facts.detected['ios.structure'].platform.deployment_target, '15.0');
    assert.deepEqual(review(ios).findings.filter((f) => f.file.endsWith('.swift')), []);
    write(android, 'app/src/main/kotlin/com/acme/shop/Host.kt', 'package com.acme.shop\nclass Host(\n    val current: Activity,\n) : Context() { fun a() {} }\n');
    cli(android, ['ui', 'scan']);
    assert.ok(!screens(android).Host);
  } finally {
    cleanup(ios);
    cleanup(android);
  }
});

test('docs: native feature documents connect files that use each other without imports', () => {
  for (const [fixture, feature, pair] of [['android_modern', 'orders', /OrdersScreen[\s\S]*OrdersViewModel/], ['ios_modern', 'Orders', /OrderListView[\s\S]*OrderListModel/]]) {
    const dir = tempProject(path.join(FIXTURES, fixture));
    try {
      cli(dir, ['init']);
      cli(dir, ['scan']);
      const r = cli(dir, ['docs', 'feature', feature]);
      assert.equal(r.code, 0, r.stdout);
      const doc = read(dir, `docs/features/${feature}.md`);
      assert.match(doc, pair);
      assert.match(doc, /-->/, `${fixture}: the flow diagram has links`);
    } finally {
      cleanup(dir);
    }
  }
});

test('ios: checks that work without init find crashes, leaks, lost errors and secrets in logs', () => {
  const dir = tempProject(path.join(FIXTURES, 'ios_modern'));
  try {
    write(dir, 'Store/Bad.swift', `import Combine
import SwiftUI
protocol BadDelegate: AnyObject {}
final class Bad: ObservableObject {
    var delegate: BadDelegate?
    private var bag = Set<AnyCancellable>()
    let lock = DispatchSemaphore(value: 0)
    func load(id: String, json: Any, token: String) {
        let data = try! JSONEncoder().encode(id)
        let name = json as! String
        let url = URL(string: "https://api.acme.test/orders/\\(id)")!
        let other = URL(string: base + id)!
        let plain = URL(string: "http://api.example.com")
        subject.sink { value in self.name = value }.store(in: &bag)
        subject.assign(to: \\.name, on: self).store(in: &bag)
        Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in tick() }
        NotificationCenter.default.addObserver(forName: .saved, object: nil, queue: nil) { _ in tick() }
        do { try save() } catch { }
        do { try save() } catch {
        }
        print(token)
        print("token: \\(session.accessToken)")
        Task { await run(); lock.signal() }
        lock.wait()
        Thread.sleep(forTimeInterval: 1)
        done(.useCredential, URLCredential(trust: trust))
    }
}
struct BadView: View {
    @ObservedObject var model = Bad()
    var body: some View { Text("a") }
}
`);
    write(dir, 'Store/Good.swift', `import Combine
import SwiftUI
// try! as! print(token) catch { }
final class Good: ObservableObject {
    weak var delegate: BadDelegate?
    var dataSource: UITableViewDiffableDataSource<Int, Int>?
    private var bag = Set<AnyCancellable>()
    private var timer: Timer?
    let pattern = try! NSRegularExpression(pattern: "[a-z]+")
    let home = URL(string: "https://acme.test")!
    let local = URL(string: "http://localhost:8080")
    func load(token: String?) throws {
        let cell = table.dequeueReusableCell(withIdentifier: "a", for: index(of: 1)) as! OrderCell
        let key = item as! SecKey
        let app = UIApplication.shared.delegate as! AppDelegate
        let screen = storyboard.instantiateViewController(withIdentifier: "a") as! OrderController
        let note = json["note"] as! String?
        let text = "try! x as! String print(token)"
        subject.sink { [weak self] value in self?.name = value }.store(in: &bag)
        timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.tick() }
        timer?.invalidate()
        do { try save() } catch {
            // Optional cache: a miss is fine.
        }
        do { try save() } catch { log(error) }
        print("Wrong email or password")
        print("has token: \\(token != nil)")
        print(tokenCount, token?.isEmpty)
        #if DEBUG
        print(token)
        #endif
        guard SecTrustEvaluateWithError(trust, nil) else { return }
        done(.useCredential, URLCredential(trust: trust))
    }
}
protocol Source { var delegate: BadDelegate? { get set } }
struct GoodView: View {
    @StateObject private var model = Good()
    @ObservedObject var shared: Good
    var body: some View { Text("a") }
}
`);
    const { findings } = review(dir);
    const count = {};
    for (const f of findings.filter((x) => x.file === 'Store/Bad.swift')) count[f.rule_id] = (count[f.rule_id] ?? 0) + 1;
    assert.deepEqual(count, { 'IOS-SAFETY-001': 4, 'IOS-MEMORY-002': 5, 'IOS-ERROR-001': 2, 'IOS-SEC-002': 4, 'IOS-CONCURRENCY-003': 2, 'IOS-SWIFTUI-002': 1 });
    assert.deepEqual(findings.filter((x) => x.file === 'Store/Good.swift').map((f) => `${f.rule_id}:${f.line}`), []);
  } finally {
    cleanup(dir);
  }
});

test('without approved rules a review says what it could not check, and what to do', () => {
  const dir = tempProject(path.join(FIXTURES, 'ios_modern'));
  try {
    const run = () => {
      const r = cli(dir, ['review', 'branch', 'develop', '--deterministic-only']);
      return { ...r.json, report: latestReview(dir), people: read(dir, r.json.reports.human) };
    };
    cli(dir, ['init']);
    fs.renameSync(path.join(dir, '.seneed'), path.join(dir, 'kept'));
    write(dir, '.git/info/exclude', 'kept\n');
    fs.appendFileSync(path.join(dir, 'Store/Theme.swift'), '\nlet changed = 1\n');
    commitAll(dir);
    write(dir, 'Store/Extra.swift', 'struct Extra {}\n');
    cli(dir, ['review', 'local', '--deterministic-only']);
    const local = latestReview(dir);
    assert.equal(local.setup.status, 'missing');
    for (const n of ['Required component suffix', 'Component placement', 'Forbidden layer dependency']) assert.ok(local.setup.not_checked.includes(n), n);
    assert.ok(!local.executed_checks.some((c) => c.id === 'IOS-ARCH-001'), 'a rule with nothing to compare with did not pass');
    assert.ok(local.executed_checks.some((c) => c.id === 'IOS-NAMING-001'), 'rules with a default still run');
    assert.equal(local.limitations.filter((l) => /seneed:init/.test(l)).length, 1);
    assert.match(local.limitations.join('\n'), /Not checked: .*Forbidden layer dependency.*Business rules\. Run \/seneed:init/);
    assert.ok(!local.skipped_checks.some((c) => c.id === 'IOS-ARCH-001' && c.reason !== 'No approved standard to compare with yet.'));

    git(dir, 'checkout', '-q', '-b', 'feature/x');
    fs.rmSync(path.join(dir, '.seneed'), { recursive: true, force: true });
    fs.renameSync(path.join(dir, 'kept'), path.join(dir, '.seneed'));
    assert.equal(latestReviewSetup(dir), 'proposed');
    cli(dir, ['config', 'approve', '--by', 'Lead']);
    commitAll(dir);
    const r = run();
    assert.equal(r.setup.status, 'not_in_base');
    assert.match(r.people, /Once for this project.*Merge the \.seneed folder into the base branch first/);
    git(dir, 'checkout', '-q', 'develop');
    git(dir, 'merge', '-q', 'feature/x');
    assert.equal(latestReviewSetup(dir), 'approved');
  } finally {
    cleanup(dir);
  }
});

const latestReviewSetup = (dir) => cli(dir, ['review', 'local', 'style', '--deterministic-only', '--new-version']).json.setup.status;
