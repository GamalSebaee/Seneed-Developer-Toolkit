// Flutter platform rules, labels for screen readers, fixed texts and missing translations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FIXTURES, FLUTTER_EXAMPLE, tempProject, cleanup, cli, write, read, commitAll } from '../helpers.mjs';
import { translationGroups, translationGaps } from '../../plugins/seneed/core/utilities/translations.mjs';

const review = (dir, ...args) => {
  cli(dir, ['review', ...args, '--deterministic-only']);
  return JSON.parse(read(dir, '.seneed/reports/reviews/latest.json')).findings;
};
const rules = (findings, file) => findings.filter((f) => f.file.endsWith(file)).map((f) => f.rule_id).sort();

test('flutter: platform, accessibility and translation rules', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    write(dir, 'lib/l10n/app_en.arb', '{"@@locale":"en","save":"Save","@save":{},"cancel":"Cancel"}');
    write(dir, 'lib/l10n/app_ar.arb', '{"@@locale":"ar","save":"حفظ","cancel":"إلغاء"}');
    commitAll(dir);
    write(dir, 'lib/l10n/app_en.arb', '{"@@locale":"en","save":"Save","@save":{},"cancel":"Cancel","retry":"Retry"}');
    write(dir, 'lib/bad.dart', `import 'package:shared_preferences/shared_preferences.dart';
Widget a(BuildContext c) => WillPopScope(child: IconButton(onPressed: () {}, icon: const Icon(Icons.add)));
Widget b() => Text('Save changes', style: TextStyle(color: Colors.red.withOpacity(0.5)));
Widget d(Repo r) => FutureBuilder<List<Order>>(future: r.fetchOrders(), builder: (_, s) => Image.asset('assets/a.png'));
void e() { print('x'); client.badCertificateCallback = (cert, host, port) => true;
 prefs.setString('access_token', t); }
void f() { setState(() async { await g(); }); }
`);
    write(dir, 'lib/good.dart', `import 'package:shared_preferences/shared_preferences.dart';
// WillPopScope( print(
Widget a(S s) => PopScope(child: IconButton(tooltip: s.add, onPressed: () {}, icon: const Icon(Icons.add)));
Widget b(S s, int n) => Column(children: [Text(s.save), Text('$n'), Text('—'), Text("\${n}"), const Text('')]);
Widget d() => FutureBuilder(future: _orders, builder: (_, s) => Image.asset('assets/a.png', semanticLabel: l));
class Options { const Options({this.textScaleFactor}); final double? textScaleFactor; Options copy() => Options(textScaleFactor: textScaleFactor); }
void e() { if (kDebugMode) { print('debug'); } debugPrint('WillPopScope()'); prefs.setString('theme', t); }
`);
    write(dir, 'lib/scale.dart', "final a = MediaQuery.of(context).textScaleFactor;\nfinal b = Text(t('x'), textScaleFactor: 1);\n");
    write(dir, 'test_driver/run.dart', "void main() { print('x'); }\n");
    write(dir, 'test/some_test.dart', "void main() { print('x'); find.byType(IconButton); Text('Save it'); }\n");
    const all = review(dir);
    assert.deepEqual(rules(all, 'lib/bad.dart').filter((r) => !/FORMAT|ANALYZE/.test(r)), ['FLUTTER-A11Y-001', 'FLUTTER-A11Y-001', 'FLUTTER-ASYNC-001', 'FLUTTER-ASYNC-001', 'FLUTTER-L10N-001', 'FLUTTER-LOG-001', 'FLUTTER-PLATFORM-001', 'FLUTTER-PLATFORM-001', 'FLUTTER-SEC-001', 'FLUTTER-SEC-001']);
    assert.deepEqual(rules(all, 'lib/good.dart').filter((r) => !/FORMAT|ANALYZE/.test(r)), []);
    assert.deepEqual(rules(all, 'test/some_test.dart').filter((r) => !/FORMAT|ANALYZE/.test(r)), []);
    assert.equal(rules(all, 'lib/scale.dart').filter((r) => r === 'FLUTTER-PLATFORM-001').length, 2);
    assert.ok(!rules(all, 'test_driver/run.dart').includes('FLUTTER-LOG-001'));
    const gap = all.find((f) => f.rule_id === 'FLUTTER-L10N-002');
    assert.match(gap.description, /retry/);
    assert.equal(gap.introduced_by_change, true);
    assert.ok(review(dir, 'accessibility').every((f) => f.category === 'accessibility'));
    assert.ok(review(dir, 'translations').every((f) => f.category === 'localization'));
  } finally {
    cleanup(dir);
  }
});

test('fixed texts are only reported in translated apps', () => {
  const dir = tempProject(path.join(FIXTURES, 'android_modern'));
  try {
    const src = 'app/src/main/kotlin/com/acme/shop/Texts.kt';
    write(dir, src, `package com.acme.shop
@Composable fun Texts() {
    Text("Save changes")
    Text("$" + "name"); Text(stringResource(R.string.save))
    IconButton(onClick = { go(1) }) { Icon(Icons.Default.Add, contentDescription = null) }
    IconButton(onClick = {}) { Icon(Icons.Default.Add, contentDescription = stringResource(R.string.add)) }
    Row { Icon(Icons.Default.Add, contentDescription = null); Text(title) }
}
`);
    write(dir, 'app/src/main/res/layout/a.xml', '<LinearLayout xmlns:android="x">\n<ImageButton android:id="@+id/a" />\n<ImageView android:importantForAccessibility="no" />\n<TextView android:text="Fixed text" />\n<TextView android:text="@string/ok" />\n</LinearLayout>\n');
    assert.deepEqual(rules(review(dir), 'Texts.kt'), ['ANDROID-A11Y-001']);
    write(dir, 'app/src/main/res/values/strings.xml', '<resources><string name="a">A</string><string name="b">B</string><string name="app" translatable="false">Shop</string></resources>');
    write(dir, 'app/src/main/res/values-ar/strings.xml', '<resources><string name="a">أ</string></resources>');
    write(dir, 'app/src/main/res/values-en-rGB/strings.xml', '<resources><string name="a">A</string></resources>');
    const all = review(dir);
    assert.deepEqual(rules(all, 'Texts.kt'), ['ANDROID-A11Y-001', 'ANDROID-L10N-001']);
    assert.deepEqual(rules(all, 'layout/a.xml'), ['ANDROID-A11Y-001', 'ANDROID-L10N-001']);
    const gaps = all.filter((f) => f.rule_id === 'ANDROID-L10N-002');
    assert.deepEqual(gaps.map((f) => [f.file.split('/').at(-2), f.evidence]), [['values-ar', 'b']], 'a regional variant may be partial');
  } finally {
    cleanup(dir);
  }
});

test('ios: symbol buttons, UIKit texts and string catalogs', () => {
  const dir = tempProject(path.join(FIXTURES, 'ios_modern'));
  try {
    write(dir, 'Store/Localizable.xcstrings', JSON.stringify({ sourceLanguage: 'en', strings: { Save: { localizations: { ar: { stringUnit: { state: 'translated', value: 'حفظ' } } } }, Cancel: {}, Brand: { shouldTranslate: false } } }));
    write(dir, 'Store/Buttons.swift', `import SwiftUI
struct Buttons: View {
    var body: some View {
        Button { add(1) } label: { Image(systemName: "plus").font(.title) }
        Button(action: add) { Image(systemName: "plus") }.accessibilityLabel("Add")
        Button { } label: { Label("Add", systemImage: "plus") }
        HStack { Image(systemName: "star") }
        Text("SwiftUI translates this")
    }
}
`);
    write(dir, 'Store/Old.swift', 'import UIKit\nfinal class OldViewController: UIViewController { func a() { label.text = "Hello there"; label.text = String(localized: "Hi"); label.text = "\\(n)" } }\n');
    const all = review(dir);
    assert.deepEqual(rules(all, 'Buttons.swift'), ['IOS-A11Y-001']);
    assert.deepEqual(rules(all, 'Old.swift'), ['IOS-L10N-001']);
    assert.equal(all.find((f) => f.rule_id === 'IOS-L10N-002').evidence, 'Cancel');
  } finally {
    cleanup(dir);
  }
});

test('translation files: .strings folders and broken files', () => {
  const files = { 'A/en.lproj/Main.strings': '"a" = "A";\n/* "x" = 1 */\n"b" = "B";', 'A/fr.lproj/Main.strings': '"a" = "A";', 'l/app_en.arb': '{bad', 'l/app_fr.arb': '{}' };
  const gaps = translationGroups(Object.keys(files)).flatMap((g) => translationGaps(g, (p) => files[p]));
  assert.deepEqual(gaps.map((g) => [g.language, g.keys]), [['fr', ['b']]]);
});
