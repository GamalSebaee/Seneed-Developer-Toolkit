import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tempProject, cli, read, write, cleanup, FIXTURES, FLUTTER_EXAMPLE } from '../helpers.mjs';

const index = (dir) => JSON.parse(read(dir, '.seneed/index/ui.json')).apps[0];
const color = (app, name, theme) => app.colors.named.find((c) => c.name === name && (c.theme ?? null) === (theme ?? null));
const screen = (app, name) => app.screens.find((s) => s.name === name);

test('ui flutter: colors, fonts, styles, themes and problems', () => {
  const dir = tempProject(path.join(FIXTURES, 'flutter_ui'));
  try {
    const r = cli(dir, ['ui', 'scan']);
    assert.equal(r.code, 0, r.stdout);
    const app = index(dir);
    assert.equal(color(app, 'AppColors.primary').value, '#1E88E5');
    assert.equal(color(app, 'AppColors.overlay').value, '#00000080');
    assert.equal(color(app, 'AppColors.brand.900').value, '#0D47A1');
    assert.equal(color(app, 'theme.colorScheme.primary', 'light').reference, 'AppColors.primary');
    assert.equal(color(app, 'theme.colorScheme.primary', 'dark').value, '#90CAF9');
    assert.ok(!app.colors.named.some((c) => /old/.test(c.name)), 'commented code is ignored');
    assert.deepEqual(app.themes.map((t) => t.mode), ['light', 'dark']);
    assert.deepEqual(app.fonts.map((f) => [f.family, f.files.length]), [['Cairo', 2]]);
    assert.deepEqual(app.text_styles.named[0].details, { font: 'Cairo', size: 24, weight: 'bold', color: 'AppColors.primary' });
    assert.deepEqual(app.spacing.named.map((s) => [s.name, s.value, s.uses]), [['AppSpacing.medium', 16, 1], ['AppSpacing.small', 8, 0]]);
    const messages = app.problems.map((p) => p.message).join('\n');
    assert.match(messages, /#1E88E5 is written directly\. Use AppColors\.primary/);
    assert.match(messages, /#1E88E6 is almost the same as AppColors\.primary/);
    assert.match(messages, /AppColors\.forgotten is never used/);
    assert.match(messages, /missing\.png does not exist/);
    assert.doesNotMatch(messages, /brand\.50|logo\.png/);
    assert.deepEqual(app.unreferenced_images, ['assets/images/old.png']);
  } finally {
    cleanup(dir);
  }
});

test('ui flutter: screens, routes, navigation and what cannot be read', () => {
  const dir = tempProject(path.join(FIXTURES, 'flutter_ui'));
  try {
    const list = cli(dir, ['ui', 'screens']).json.screens;
    assert.deepEqual(list.map((s) => s.name), ['OrderListPage', 'OrderDetailsPage', 'Profile'], 'a routed widget is a screen; a dialog is not');
    assert.deepEqual(list.map((s) => s.routes[0]), ['/orders', '/orders/:id', '/profile']);
    const page = cli(dir, ['ui', 'screen', 'order list']).json.screens[0];
    assert.equal(page.first_screen, true);
    assert.deepEqual(page.components.map((c) => c.name), ['OrderTile']);
    assert.deepEqual(page.opens.map((o) => [o.screen, o.via ?? null]), [['Profile', null], ['OrderDetailsPage', 'OrderTile']]);
    assert.ok(page.texts.includes('Search orders'));
    assert.ok(page.colors.includes('AppColors.error'), 'includes the colors of its components');
    assert.equal(page.unresolved[0].target, 'target', 'a destination built at run time is reported, not guessed');
    const details = screen(index(dir), 'OrderDetailsPage');
    assert.deepEqual(details.opens.map((o) => [o.screen, o.how]), [['CancelOrderDialog', 'dialog']]);
    assert.deepEqual(details.opened_by, ['OrderListPage']);
    const none = cli(dir, ['ui', 'screen', 'OrderLstPage']);
    assert.equal(none.code, 1);
    assert.equal(none.json.suggestion, 'OrderListPage');
  } finally {
    cleanup(dir);
  }
});

test('ui flutter: other navigation styles', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  const widget = (name) => `class ${name} extends StatelessWidget { @override Widget build(BuildContext context) => const SizedBox(); }`;
  try {
    write(dir, 'lib/main.dart', `import 'package:flutter/material.dart';
void main() => runApp(MaterialApp(
  initialRoute: Login.routeName,
  routes: {
    Login.routeName: (context) => const Login(),
    '/home': (_) { return const HomeView(); },
  },
  onGenerateRoute: (settings) {
    switch (settings.name) {
      case '/help': return MaterialPageRoute(builder: (_) => const Help());
      default: return null;
    }
  },
));
class Login extends StatelessWidget {
  static const routeName = '/login';
  @override
  Widget build(BuildContext context) => TextButton(onPressed: () {
    Navigator.pushNamed(context, '/home');
    Navigator.of(context).pushNamed('/help');
    Get.to(() => const Terms());
    Navigator.push(context, MaterialPageRoute<void>(builder: (_) => Wrapper(child: const About())));
    Navigator.pushNamed(context, '/gone');
  }, child: const Text('{ "quoted" }'));
}
class HomeView extends StatefulWidget { @override State<HomeView> createState() => _HomeViewState(); }
class _HomeViewState extends State<HomeView> { @override Widget build(BuildContext context) => IndexedStack(children: [const OrdersPage(), Badge(count: map['x']!)]); }
${['OrdersPage', 'Help', 'Terms', 'About'].map(widget).join('\n')}
`);
    cli(dir, ['ui', 'screens']);
    const app = index(dir);
    const login = screen(app, 'Login');
    assert.equal(login.first_screen, true);
    assert.deepEqual(login.opens.map((o) => o.screen).sort(), ['About', 'Help', 'HomeView', 'Terms']);
    assert.match(login.unresolved[0].target, /"\/gone" is not declared/);
    assert.deepEqual(screen(app, 'HomeView').contains, ['OrdersPage']);
    assert.deepEqual(screen(app, 'Help').routes, ['/help']);
  } finally {
    cleanup(dir);
  }
});

test('ui android: resources, Compose, layouts and navigation graphs', () => {
  const dir = tempProject(path.join(FIXTURES, 'android_ui'));
  try {
    const r = cli(dir, ['ui', 'scan']);
    assert.equal(r.code, 0, r.stdout);
    assert.match(r.json.notes.join(), /partial/);
    const app = index(dir);
    assert.equal(color(app, '@color/brand').value, '#1E88E5');
    assert.equal(color(app, '@color/brand', 'dark').value, '#90CAF9');
    assert.equal(color(app, '@color/button').value, '#1E88E5', 'follows a reference');
    assert.equal(color(app, '@color/scrim').value, '#00000080');
    assert.equal(color(app, 'theme.colorPrimary', 'light').value, '#1E88E5');
    assert.equal(color(app, 'theme.primary', 'dark').value, '#90CAF9');
    assert.ok(!color(app, '@color/gone'));
    assert.ok(app.text_styles.named.some((s) => s.name === 'theme.typography.titleLarge' && s.details.size === 22));
    assert.deepEqual(app.spacing.named.map((s) => s.name).sort(), ['@dimen/padding_small', 'Spacing.paddingLarge']);
    const orders = screen(app, 'OrdersScreen');
    assert.deepEqual([orders.routes[0], orders.first_screen], ['orders', true]);
    assert.deepEqual(orders.opens.map((o) => o.screen).sort(), ['OrderDetailsScreen', 'SettingsActivity']);
    assert.deepEqual(screen(app, 'InboxFragment').opens.map((o) => o.screen), ['MessageFragment']);
    assert.deepEqual(screen(app, 'SettingsActivity').texts, ['Settings', 'Sign out']);
    assert.ok(!screen(app, 'OrdersPreviewScreen'), 'previews are not screens');
  } finally {
    cleanup(dir);
  }
});

test('ui ios: asset catalog, SwiftUI, UIKit and storyboards', () => {
  const dir = tempProject(path.join(FIXTURES, 'ios_ui'));
  try {
    const r = cli(dir, ['ui', 'scan']);
    assert.equal(r.code, 0, r.stdout);
    const app = index(dir);
    assert.equal(color(app, 'asset.Brand').value, '#1E88E5');
    assert.equal(color(app, 'asset.Brand', 'dark').value, '#90CAF9');
    assert.equal(color(app, 'Color.brand').value, '#1E88E5');
    assert.equal(color(app, 'Color.brand').uses, 1, '.foregroundColor(.brand) is a use');
    assert.equal(color(app, 'Color.danger').value, '#D32F2F');
    assert.deepEqual(app.text_styles.named.map((s) => [s.name, s.details.font, s.details.size]), [['Font.heading', 'Cairo', 24]]);
    const orders = screen(app, 'OrdersView');
    assert.equal(orders.first_screen, true);
    assert.deepEqual(orders.opens.map((o) => [o.screen, o.how]), [['OrderDetailsView', 'push'], ['FilterView', 'sheet']]);
    assert.deepEqual(screen(app, 'InboxViewController').opens.map((o) => o.screen), ['MessageViewController'], 'follows a local variable');
    assert.equal(screen(app, 'SettingsViewController').first_screen, true);
  } finally {
    cleanup(dir);
  }
});

test('ui report: files, chosen folder, escaping and protection of edits', () => {
  const dir = tempProject(path.join(FIXTURES, 'flutter_ui'));
  try {
    write(dir, 'lib/features/orders/presentation/pages/evil_page.dart', `import 'package:flutter/material.dart';
class EvilPage extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Scaffold(body: Column(children: [
    Text('<script>alert(1)</script>'),
    Image.asset('assets/<img src=x onerror=alert(1)>.png'),
  ]));
}
`);
    const r = cli(dir, ['ui', 'report', '--output', 'design/mobile']);
    assert.equal(r.code, 0, r.stdout);
    assert.deepEqual(r.json.files, ['design-guide.md', 'screens.md', 'design-tokens.json', 'index.html'].map((f) => `design/mobile/${f}`));
    const html = read(dir, 'design/mobile/index.html');
    assert.match(html, /EvilPage/);
    assert.doesNotMatch(html, /<script|<img/i);
    assert.doesNotMatch(html, /https?:\/\//, 'loads nothing from the network');
    assert.match(html, /@font-face\{font-family:'Cairo';src:url\("\.\.\/\.\.\/assets\/fonts\/Cairo-Regular\.ttf"\)/);
    const tokens = JSON.parse(read(dir, 'design/mobile/design-tokens.json'));
    assert.equal(tokens.colors.AppColors.primary.$value, '#1E88E5');
    assert.equal(tokens.colors.AppColors['brand-50'].$value, '#E3F2FD');
    assert.equal(tokens.colors_dark.theme.colorScheme.primary.$value, '#90CAF9');
    assert.match(read(dir, 'design/mobile/screens.md'), /s\d --> s\d/);
    assert.equal(cli(dir, ['ui', 'report', '--output', 'design/mobile']).code, 0, 'can be repeated');
    write(dir, 'design/mobile/design-guide.md', 'Generated by Seneed, then edited by me\n');
    assert.equal(cli(dir, ['ui', 'report', '--output', 'design/mobile']).json.code, 'E_EXISTS');
    assert.equal(cli(dir, ['ui', 'report']).json.output, 'docs/ui', 'the default is unchanged');
  } finally {
    cleanup(dir);
  }
});

test('ui without a supported app says so', () => {
  const dir = tempProject(null);
  try {
    assert.equal(cli(dir, ['ui', 'scan']).json.status, 'skipped');
  } finally {
    cleanup(dir);
  }
});
