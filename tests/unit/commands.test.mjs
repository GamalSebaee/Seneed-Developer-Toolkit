import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route, tokenize, PUBLIC_COMMANDS } from '../../plugins/seneed/core/registry/commands.mjs';

test('exactly eight public command groups', () => {
  assert.deepEqual(PUBLIC_COMMANDS, ['init', 'scan', 'sync', 'config', 'help', 'review', 'docs', 'api']);
});

test('review routing: default, scopes, filters and combinations', () => {
  assert.equal(route('review', '').operation, 'default');
  const pr = route('review', 'pr 125 style');
  assert.equal(pr.status, 'ok');
  assert.equal(pr.operation, 'pr');
  assert.equal(pr.params.number, 125);
  assert.deepEqual(pr.filters, ['style']);
  const br = route('review', 'branch develop security');
  assert.equal(br.operation, 'branch');
  assert.equal(br.params.base, 'develop');
  assert.deepEqual(br.filters, ['security']);
  assert.equal(route('review', 'feature orders').params.name, 'orders');
  assert.equal(route('review', 'file "lib/my file.dart"').params.path, 'lib/my file.dart');
  assert.equal(route('review', 'all').operation, 'all');
  assert.equal(route('review', 'architecture').operation, 'default');
});

test('review routing errors never fall back to another operation', () => {
  const missing = route('review', 'pr');
  assert.equal(missing.status, 'error');
  assert.match(missing.message, /needs a number/);
  assert.equal(route('review', 'pr abc').status, 'error');
  const typo = route('review', 'stlye');
  assert.equal(typo.status, 'error');
  assert.equal(typo.suggestion, '/seneed:review style');
  assert.equal(route('review', 'pr 1 branch x').status, 'error');
});

test('operation commands: menu, availability, suggestions, extra args', () => {
  const docs = route('docs', '');
  assert.equal(docs.status, 'menu');
  assert.ok(docs.operations.some((o) => o.name === 'onboarding'));
  assert.equal(route('api', 'openapi').status, 'ok');
  assert.equal(route('docs', 'onboarding').status, 'ok');
  const imp = route('api', 'import spec.yaml --as baseline');
  assert.equal(imp.status, 'ok');
  assert.equal(imp.params.path, 'spec.yaml');
  assert.equal(imp.flags.as, 'baseline');
  assert.equal(route('api', 'import').status, 'error');
  const diff = route('api', 'diff baseline latest');
  assert.equal(diff.params.from, 'baseline');
  assert.equal(diff.params.to, 'latest');
  const typo = route('api', 'swager');
  assert.equal(typo.status, 'error');
  assert.equal(typo.suggestion, '/seneed:api swagger');
  assert.equal(route('docs', 'feature').status, 'error');
  assert.equal(route('config', '').operation, 'show');
  assert.equal(route('config', 'set git.base_branch develop').params.value, 'develop');
  assert.equal(route('config', 'get').status, 'error');
  assert.equal(route('scan', 'now').status, 'error');
  assert.equal(route('help', 'review').params.topic, 'review');
  const unknown = route('reveiw', '');
  assert.equal(unknown.status, 'error');
  assert.equal(unknown.suggestion, '/seneed:review');
});

test('flags and tokenization', () => {
  assert.deepEqual(tokenize('a "b c" d'), ['a', 'b c', 'd']);
  assert.deepEqual(tokenize(['approve', '--by', 'Lead Dev']), ['approve', '--by', 'Lead Dev']);
  const r = route('review', 'branch main --min-severity high --deterministic-only');
  assert.equal(r.flags['min-severity'], 'high');
  assert.equal(r.flags['deterministic-only'], true);
  assert.equal(r.params.base, 'main');
});
