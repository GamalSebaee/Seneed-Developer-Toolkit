import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectCase, satisfiesCase, toCase, splitFileName, closest } from '../../plugins/seneed/core/utilities/naming.mjs';
import { matchGlob, matchAny } from '../../plugins/seneed/core/utilities/glob.mjs';
import { findSecrets, redact } from '../../plugins/seneed/core/utilities/redact.mjs';
import { normalizeRelative, resolveInside, isInside } from '../../plugins/seneed/core/utilities/paths.mjs';
import { parseNameStatus } from '../../plugins/seneed/core/git/git.mjs';

test('case detection and conversion', () => {
  assert.equal(detectCase('customer_list_page'), 'snake_case');
  assert.equal(detectCase('CustomerListScreen'), 'PascalCase');
  assert.equal(detectCase('customerRepo'), 'camelCase');
  assert.equal(detectCase('getting-started'), 'kebab-case');
  assert.equal(detectCase('main'), 'lowercase');
  assert.ok(satisfiesCase('main', 'snake_case'), 'single lowercase word is valid snake_case');
  assert.ok(!satisfiesCase('CustomerRepo', 'snake_case'));
  assert.equal(toCase('CustomerListScreen', 'snake_case'), 'customer_list_screen');
  assert.equal(toCase('order_bloc', 'PascalCase'), 'OrderBloc');
  assert.equal(toCase('HTTPClient', 'snake_case'), 'http_client');
});

test('splitFileName keeps compound extensions', () => {
  assert.deepEqual(
    { base: splitFileName('lib/a/user.g.dart').base, ext: splitFileName('lib/a/user.g.dart').ext, dir: splitFileName('lib/a/user.g.dart').dir },
    { base: 'user', ext: '.g.dart', dir: 'lib/a' },
  );
});

test('closest suggestion', () => {
  assert.equal(closest('stlye', ['style', 'security', 'tests']), 'style');
  assert.equal(closest('zzzzzz', ['style', 'tests']), null);
});

test('glob matching', () => {
  assert.ok(matchGlob('**/*.g.dart', 'lib/models/user.g.dart'));
  assert.ok(matchGlob('**/*.g.dart', 'user.g.dart'));
  assert.ok(matchGlob('build/**', 'build/app/x.txt'));
  assert.ok(!matchGlob('build/**', 'lib/build.dart'));
  assert.ok(matchGlob('**/presentation/**', 'lib/features/a/presentation/bloc/a_bloc.dart'));
  assert.ok(matchGlob('**/*.{json,yaml}', 'a/b.yaml'));
  assert.ok(matchAny(['x', '**/.env'], 'config/.env'));
});

test('secret detection: a label ending with a quote is not a value', () => {
  for (const s of ['e("label",{htmlFor:"p"},"Password:"),B?h("code",null," *** "):h(x)', 'label("client_secret:"),fe?h("code")', "Text('Password:'),Icon('lock')"]) {
    assert.deepEqual(findSecrets(s), [], s);
    assert.equal(redact(s), s);
  }
  for (const s of ['<db user="a" password="s3cret1"/>', 'f("x"); password = "s3cret1"', 'label("Password:"),password="s3cret1"', 'password = ")s3cret1"']) {
    assert.equal(findSecrets(s).length, 1, s);
    assert.ok(!redact(s).includes('s3cret1'), s);
  }
});

test('secret detection ignores placeholders and redacts values', () => {
  // Fake key, assembled at runtime so the source holds no key-shaped literal (GitHub push protection).
  const fakeKey = ['sk', 'live', '51HxQqQ2eZvKYlo2C8nP4bJm9'].join('_');
  const text = `const apiKey = "${fakeKey}";\nfinal password = "changeme";\nfinal token = "abc";`;
  const found = findSecrets(text);
  assert.equal(found.length, 2, JSON.stringify(found)); // stripe pattern + assigned-secret on line 1
  assert.ok(found.every((f) => f.line === 1));
  assert.ok(!redact(text).includes(fakeKey));
  assert.ok(redact(text).includes('changeme'), 'placeholders are not redacted');
  assert.equal(findSecrets('-----BEGIN RSA PRIVATE KEY-----')[0].id, 'private-key');
});

test('path validation blocks traversal', () => {
  assert.equal(normalizeRelative('./lib//a.dart'), 'lib/a.dart');
  assert.throws(() => normalizeRelative('../secrets.txt'), /escapes/);
  assert.throws(() => normalizeRelative('lib/../../x'), /escapes/);
  assert.throws(() => normalizeRelative('/etc/passwd'), /Absolute/);
  assert.throws(() => normalizeRelative('C:\\Windows\\x'), /Absolute/);
  assert.throws(() => resolveInside('/tmp/project', '../other'), /escapes/);
  assert.ok(isInside('/tmp/project', '/tmp/project/lib/a'));
  assert.ok(!isInside('/tmp/project', '/tmp/project2/a'));
});

test('git name-status parsing handles renames and copies', () => {
  const out = ['M', 'lib/a.dart', 'R087', 'lib/old.dart', 'lib/New.dart', 'A', 'lib/b.dart', 'D', 'lib/c.dart', ''].join('\0');
  const c = parseNameStatus(out);
  assert.deepEqual(
    c.map((x) => [x.status, x.path, x.old_path, x.similarity]),
    [
      ['modified', 'lib/a.dart', null, null],
      ['renamed', 'lib/New.dart', 'lib/old.dart', 87],
      ['added', 'lib/b.dart', null, null],
      ['deleted', 'lib/c.dart', null, null],
    ],
  );
});
