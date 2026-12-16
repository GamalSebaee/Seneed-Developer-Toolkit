// A review can compare anything: branches, two refs, pull requests, commits, the last commits, a tag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { route } from '../../plugins/seneed/core/registry/commands.mjs';
import { FLUTTER_EXAMPLE, tempProject, cleanup, cli, write, commitAll, git } from '../helpers.mjs';

const params = (text) => {
  const r = route('review', text);
  return r.status === 'ok' ? [r.operation, r.params, r.filters] : r.status;
};
const file = (n) => `lib/features/orders/presentation/widgets/${n}.dart`;
const widget = (n) => `import 'package:flutter/material.dart';\nclass ${n} extends StatelessWidget {\n  const ${n}({super.key});\n  @override\n  Widget build(BuildContext context) => const SizedBox();\n}\n`;
const review = (dir, ...args) => cli(dir, ['review', ...args, '--deterministic-only'], { env: { PATH: process.env.PATH } }).json;

test('review arguments: every way to name a change', () => {
  assert.deepEqual(params('branch develop security'), ['branch', { base: 'develop' }, ['security']]);
  for (const word of ['against', 'vs', 'into']) assert.deepEqual(params(`branch feature/login ${word} develop`), ['branch', { base: 'develop', head: 'feature/login' }, []]);
  assert.deepEqual(params('compare develop feature/login architecture'), ['compare', { from: 'develop', to: 'feature/login' }, ['architecture']]);
  for (const t of ['compare v1.0..v1.1', 'v1.0..v1.1', 'v1.0...v1.1']) assert.deepEqual(params(t), ['compare', { from: 'v1.0', to: 'v1.1' }, []], t);
  assert.deepEqual(params('compare develop'), ['compare', { from: 'develop' }, []]);
  for (const t of ['pr 125', '#125', 'mr 125', 'https://github.com/a/b/pull/125/files', 'pr https://gitlab.com/a/b/-/merge_requests/125']) assert.deepEqual(params(t), ['pr', { number: 125 }, []], t);
  assert.deepEqual(params('pr 125 against release/2.0 api'), ['pr', { number: 125, base: 'release/2.0' }, ['api']]);
  assert.deepEqual(params('commit a1b2c3d style'), ['commit', { commit: 'a1b2c3d' }, ['style']]);
  assert.deepEqual(params('last 3'), ['last', { count: 3 }, []]);
  assert.deepEqual(params('since v1.4.0'), ['since', { ref: 'v1.4.0' }, []]);
  assert.deepEqual(params('file ../other/a..b.dart'), ['file', { path: '../other/a..b.dart' }, []]);
  for (const bad of ['branch x against', 'last many', 'compare', 'compare -x y', 'branch a against --x', 'commit']) assert.equal(params(bad), 'error', bad);
});

test('review compares branches, refs, commits and tags without touching the project', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    cli(dir, ['config', 'set', 'git.base_branch', 'develop']);
    commitAll(dir, 'seneed');
    git(dir, 'tag', 'v1');
    git(dir, 'checkout', '-q', '-b', 'feature/a');
    write(dir, file('FirstTile'), widget('FirstTile'));
    commitAll(dir, 'first');
    write(dir, file('SecondTile'), widget('SecondTile'));
    commitAll(dir, 'second');
    git(dir, 'checkout', '-q', 'develop');
    write(dir, file('BaseTile'), widget('BaseTile'));
    commitAll(dir, 'base moves on');

    const files = (r) => r.findings.map((f) => f.location.split('/').pop().replace(/\.dart.*/, '')).filter((v, i, a) => a.indexOf(v) === i).sort();
    const other = review(dir, 'branch', 'feature/a', 'against', 'develop', 'style');
    assert.deepEqual([other.scope, other.scope_details, files(other)], ['branch', { base_branch: 'develop', branch: 'feature/a' }, ['FirstTile', 'SecondTile']]);
    const short = review(dir, 'branch', 'feature/a', 'style');
    assert.deepEqual(files(short), ['FirstTile', 'SecondTile'], 'on the base branch, the named branch is reviewed');
    assert.ok(short.limitations.some((l) => /Reviewed feature\/a against develop/.test(l)));
    assert.deepEqual(files(review(dir, 'compare', 'feature/a..develop', 'style')), ['BaseTile']);
    const commit = review(dir, 'commit', git(dir, 'rev-parse', '--short', 'feature/a').trim(), 'style');
    assert.deepEqual([commit.scope, commit.scope_details.subject, files(commit)], ['commit', 'second', ['SecondTile']]);
    assert.deepEqual(files(review(dir, 'last', '1', 'style')), ['BaseTile']);
    assert.deepEqual(files(review(dir, 'since', 'v1', 'style')), ['BaseTile']);
    assert.ok(review(dir, 'last', '50').limitations.some((l) => /only 3 commit/.test(l)));
    assert.ok(review(dir, 'compare', 'develop', 'v1').limitations.some((l) => /swap them/.test(l)));
    assert.match(review(dir, 'compare', 'nope', 'develop').message, /"nope" was not found/);
    git(dir, 'checkout', '-q', 'feature/a');
    assert.deepEqual(files(review(dir, 'branch', 'feature/a', 'style')), ['FirstTile', 'SecondTile'], 'naming your own branch compares it with the base');
    assert.equal(git(dir, 'status', '--porcelain').trim(), '');
  } finally {
    cleanup(dir);
  }
});

test('review finds branches and pull requests that are only on the server', () => {
  const remote = tempProject(FLUTTER_EXAMPLE);
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    git(remote, 'checkout', '-q', '-b', 'feature/remote');
    write(remote, file('RemoteTile'), widget('RemoteTile'));
    commitAll(remote, 'remote work');
    git(remote, 'update-ref', 'refs/pull/7/head', 'HEAD');
    git(remote, 'update-ref', 'refs/merge-requests/8/head', 'HEAD');
    git(remote, 'checkout', '-q', 'develop');
    git(dir, 'remote', 'add', 'origin', remote);
    git(dir, 'fetch', '-q', 'origin', 'develop');
    git(dir, 'reset', '-q', '--hard', 'FETCH_HEAD');
    const before = git(dir, 'for-each-ref', 'refs/heads');
    const r = review(dir, 'branch', 'feature/remote', 'against', 'develop', 'style');
    assert.equal(r.summary?.files_in_scope, 1, JSON.stringify(r));
    for (const n of ['7', '8']) {
      const pr = review(dir, 'pr', n, 'against', 'develop', 'style');
      assert.deepEqual([pr.scope, pr.summary.files_in_scope], ['pull_request', 1]);
      assert.ok(pr.limitations.some((l) => /compared with develop/.test(l)));
    }
    assert.equal(git(dir, 'for-each-ref', 'refs/heads'), before, 'local branches are unchanged');
  } finally {
    cleanup(remote);
    cleanup(dir);
  }
});
