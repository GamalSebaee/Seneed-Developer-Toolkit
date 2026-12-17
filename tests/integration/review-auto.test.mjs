// "/seneed:review" finds the pull request or branch by itself, and writes a report for people.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FLUTTER_EXAMPLE, tempProject, cleanup, cli, read, write, commitAll, git } from '../helpers.mjs';
import { loadRegistry } from '../../plugins/seneed/core/registry/registry.mjs';
import { route } from '../../plugins/seneed/core/registry/commands.mjs';
import { Operation } from '../../plugins/seneed/core/execution/operation.mjs';
import { runReview } from '../../plugins/seneed/modules/review/engine.mjs';
import { detectReviewTarget } from '../../plugins/seneed/core/git/detect.mjs';
import { reportFolder } from '../../plugins/seneed/modules/review/report-store.mjs';
import { validate } from '../../plugins/seneed/core/validation/schemas.mjs';

const file = (n) => `lib/features/orders/presentation/widgets/${n}.dart`;
const widget = (n) => `import 'package:flutter/material.dart';\nclass ${n} extends StatelessWidget {\n  const ${n}({super.key});\n  @override\n  Widget build(BuildContext context) => const SizedBox();\n}\n`;
const config = { git: { base_branch: 'main', remote: 'origin' } };
const paths = (r) => r.changes.map((c) => c.path.split('/').pop()).sort();

/** main <- dev (one commit ahead) <- feature/login (one commit), checked out on main. */
function gitFlow() {
  const dir = tempProject(FLUTTER_EXAMPLE, { branch: 'main' });
  git(dir, 'checkout', '-q', '-b', 'dev');
  write(dir, file('DevOnly'), widget('DevOnly'));
  commitAll(dir, 'dev work');
  git(dir, 'checkout', '-q', '-b', 'feature/login');
  write(dir, file('LoginTile'), widget('LoginTile'));
  commitAll(dir, 'login');
  git(dir, 'checkout', '-q', 'main');
  return dir;
}
const sha = (dir, ref) => git(dir, 'rev-parse', ref).trim();
const prOf = (dir, number, head, base, extra = {}) => ({ number, title: `PR ${number}`, url: `https://example.invalid/pull/${number}`, state: 'OPEN', baseRefName: base, headRefName: head, baseRefOid: sha(dir, base), headRefOid: sha(dir, head), updatedAt: `2026-01-0${number}T00:00:00Z`, changedFiles: 1, isCrossRepository: false, files: [], ...extra });
const gh = (prs) => (args) => JSON.stringify(args[1] === 'list' ? prs : prs.find((p) => String(p.number) === args[2]));
const auto = async (dir, prRunner) => runReview({ projectRoot: dir, registry: await loadRegistry(), route: { ...route('review', ''), flags: { 'deterministic-only': true } }, op: new Operation('review', []), prRunner });

test('on main, the open pull request is reviewed against its own target, not against main', async () => {
  const dir = gitFlow();
  try {
    const { report } = await auto(dir, gh([prOf(dir, 4, 'feature/login', 'dev')]));
    assert.equal(report.scope, 'pull_request');
    assert.deepEqual([report.scope_details.pr.head_ref, report.scope_details.pr.base_ref, report.scope_details.commits], ['feature/login', 'dev', 1]);
    assert.deepEqual(paths(report), ['LoginTile.dart'], 'nothing that is only in dev');
    assert.ok(validate('report', report).valid, validate('report', report).errors.join('\n'));
    assert.equal(git(dir, 'branch', '--show-current').trim(), 'main');
    assert.match(report.review_id, /^pr-4\.REV-\d{8}$/);
    const md = read(dir, `.seneed/reports/reviews/${report.review_id.replace('.', '/')}-report.md`);
    assert.match(md, /^# Code review: Pull request #4: `feature\/login` → `dev`/);
  } finally {
    cleanup(dir);
  }
});

test('several open pull requests: the developer picks; a feature branch uses its own', async () => {
  const dir = gitFlow();
  try {
    git(dir, 'branch', 'hotfix/crash', 'main');
    const prs = [prOf(dir, 1, 'hotfix/crash', 'main'), prOf(dir, 4, 'feature/login', 'dev')];
    const { choice, report } = await auto(dir, gh(prs));
    assert.equal(report, undefined);
    assert.deepEqual(choice.options.map((o) => o.arguments), ['pr 4', 'pr 1'], 'the last updated first');
    assert.match(choice.options[0].label, /feature\/login → dev/);

    git(dir, 'checkout', '-q', 'feature/login');
    write(dir, 'scratch.txt', 'x');
    const mine = detectReviewTarget(dir, { config, prRunner: gh(prs) });
    assert.deepEqual(mine.scope, { type: 'pr', number: 4 });
    assert.ok(mine.notes.some((n) => /uncommitted changes/.test(n)));
    // A fork's branch with the same name, whose commit is not here, is another change.
    const fork = detectReviewTarget(dir, { config, prRunner: gh([prOf(dir, 9, 'feature/login', 'main', { isCrossRepository: true, headRefOid: 'f'.repeat(40) })]) });
    assert.deepEqual([fork.scope.type, fork.scope.base], ['work', 'dev']);
  } finally {
    cleanup(dir);
  }
});

test('a feature branch without a pull request: closest base, with the uncommitted changes', () => {
  const dir = gitFlow();
  try {
    git(dir, 'checkout', '-q', 'feature/login');
    write(dir, file('DraftTile'), widget('DraftTile'));
    const r = cli(dir, ['review', 'style', '--deterministic-only']).json;
    assert.deepEqual([r.scope, r.scope_details.branch, r.scope_details.base_branch, r.scope_details.detected.confirmed], ['branch', 'feature/login', 'dev', false]);
    const report = JSON.parse(read(dir, r.reports.json));
    assert.deepEqual(paths(report), ['DraftTile.dart', 'LoginTile.dart']);
    assert.equal(report.changes.find((c) => c.path.endsWith('DraftTile.dart')).origin, 'uncommitted');
    const again = cli(dir, ['review', 'style', '--deterministic-only']).json;
    assert.equal(again.summary.files_in_scope, 2, 'the files Seneed writes are not reviewed');
  } finally {
    cleanup(dir);
  }
});

test('without the GitHub CLI, on main: the unmerged branch and its closest base', () => {
  const dir = gitFlow();
  const unreadable = () => {
    throw new Error('not signed in');
  };
  try {
    const one = detectReviewTarget(dir, { config, prRunner: unreadable });
    assert.deepEqual([one.scope.head, one.scope.base, one.detected.confirmed], ['feature/login', 'dev', false]);
    assert.ok(one.notes.some((n) => /could not be read \(not signed in\)/.test(n)));
    const r = cli(dir, ['review', 'branch', 'feature/login', '--deterministic-only']).json;
    assert.equal(r.scope_details.base_branch, 'dev', 'a named branch also gets its closest base');

    write(dir, 'scratch.txt', 'x');
    const both = detectReviewTarget(dir, { config, prRunner: unreadable });
    assert.deepEqual(both.choice.options.map((o) => o.arguments), ['local', 'branch feature/login against dev']);
    // Names come from anyone who can push: one that a shell would run is never suggested.
    git(dir, 'branch', 'x;$(id)', 'feature/login');
    assert.ok(!JSON.stringify(detectReviewTarget(dir, { config, prRunner: unreadable })).includes('$('));
    assert.equal(detectReviewTarget(dir, { config, prRunner: gh([]) }).scope.type, 'local', 'no open pull requests: your own work');
  } finally {
    cleanup(dir);
  }
});

test('a choice does not pass a CI gate, and keeps filters; an older "local" setting is explained', () => {
  const dir = gitFlow();
  try {
    git(dir, 'branch', 'feature/cart', 'feature/login');
    const r = cli(dir, ['review', 'security', '--fail-on', 'high']);
    assert.deepEqual([r.code, r.json.status, r.json.options.length], [2, 'choice_needed', 2]);
    assert.match(r.json.options[0].arguments, /^branch feature\/\w+ against dev security --fail-on=high$/);
    git(dir, 'checkout', '-q', 'feature/login');
    cli(dir, ['init']);
    cli(dir, ['config', 'set', 'review.default_scope', 'local']);
    const old = cli(dir, ['review', '--deterministic-only']).json;
    assert.equal(old.scope, 'local');
    assert.ok(old.limitations.some((l) => /review auto/.test(l)), JSON.stringify(old.limitations));
  } finally {
    cleanup(dir);
  }
});

test('each pull request, branch or commit has its own folder, with a file for each day', () => {
  const dir = gitFlow();
  const id = (...args) => cli(dir, ['review', ...args, 'style', '--deterministic-only']).json.review_id.split('.')[0];
  try {
    assert.equal(id('branch', 'feature/login'), 'feature-login');
    assert.equal(id('compare', 'main', 'dev'), 'dev');
    assert.equal(id('commit', 'dev'), `commit-${sha(dir, 'dev').slice(0, 7)}`);
    assert.equal(id('local'), 'main');
    assert.equal(id('file', 'lib/main.dart'), 'file-lib-main-dart', 'never in the way of the branch');
    git(dir, 'checkout', '-q', '-b', 'ميزة');
    assert.match(id('local'), /^branch-[a-f0-9]{6}$/);
    assert.match(reportFolder(dir, { scope: 'branch', details: { branch: 'con' } }), /^con-[a-f0-9]{6}$/, 'Windows cannot make a folder named con');
  } finally {
    cleanup(dir);
  }
});

test('a second review on the same day asks: replace, or a new version', async () => {
  const dir = gitFlow();
  // Not the fake clock of node:test: Node 18 cannot change Date with it.
  const RealDate = Date;
  let now = 0;
  const at = (d, h) => (now = new RealDate(2026, 0, d, h, 4, 5).getTime());
  const ci = process.env.CI;
  delete process.env.CI;
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [now]));
    }
    static now() {
      return now;
    }
  };
  const prs = [prOf(dir, 4, 'feature/login', 'dev'), prOf(dir, 5, 'dev', 'main')];
  const registry = await loadRegistry();
  const run = async (n, flags = {}) => runReview({ projectRoot: dir, registry, route: { ...route('review', `pr ${n}`), flags: { 'deterministic-only': true, ...flags } }, op: new Operation('review', []), prRunner: gh(prs) });
  const files = (d) => fs.readdirSync(path.join(dir, '.seneed/reports/reviews', d)).sort();
  try {
    at(2, 3);
    assert.equal((await run(4)).report.review_id, 'pr-4.REV-20260102');
    assert.deepEqual(files('pr-4'), ['REV-20260102-report.md', 'REV-20260102.json', 'REV-20260102.md']);
    assert.equal((await run(5)).report.review_id, 'pr-5.REV-20260102', 'another pull request is never asked about');

    at(2, 9);
    const before = read(dir, '.seneed/reports/reviews/pr-4/REV-20260102.json');
    const { choice, report } = await run(4);
    assert.equal(report, undefined);
    assert.deepEqual([choice.kind, choice.options.map((o) => o.flag)], ['existing_report', ['new-version', 'replace']]);
    assert.equal(read(dir, '.seneed/reports/reviews/pr-4/REV-20260102.json'), before, 'asking changes nothing');

    write(dir, '.seneed/cache/reviews/pr-4.REV-20260102/old.json', '{}');
    assert.equal((await run(4, { replace: true })).report.review_id, 'pr-4.REV-20260102');
    assert.equal(files('pr-4').length, 3);
    assert.notEqual(read(dir, '.seneed/reports/reviews/pr-4/REV-20260102.json'), before);
    assert.ok(!fs.existsSync(path.join(dir, '.seneed/cache/reviews/pr-4.REV-20260102/old.json')), 'old agent results are gone');

    assert.equal((await run(4, { 'new-version': true })).report.review_id, 'pr-4.REV-20260102-090405');
    assert.equal((await run(4, { 'fail-on': 'high' })).report.review_id, 'pr-4.REV-20260102-090405-2', 'a pipeline cannot answer');
    at(3, 9);
    assert.equal((await run(4)).report.review_id, 'pr-4.REV-20260103', 'a new day, a new file, no question');
  } finally {
    globalThis.Date = RealDate;
    if (ci !== undefined) process.env.CI = ci;
    cleanup(dir);
  }
});

test('the question names the same command; reports open by folder; old "latest" copies are removed', () => {
  const dir = gitFlow();
  const ask = { env: { CI: '' } };
  try {
    const args = ['review', 'branch', 'feature/login', 'against', 'dev', 'style', '--deterministic-only'];
    const first = cli(dir, args, ask).json;
    const again = cli(dir, args, ask);
    assert.deepEqual([again.code, again.json.status], [0, 'choice_needed']);
    assert.equal(again.json.options[1].arguments, 'branch feature/login against dev style --deterministic-only --replace');
    assert.equal(cli(dir, [...args, '--replace', '--new-version'], ask).json.status, 'error');

    const reviews = '.seneed/reports/reviews';
    const text = read(dir, first.reports.json);
    write(dir, `${reviews}/REV-20250101-000000-abcd.json`, text.replaceAll(first.review_id, 'REV-20250101-000000-abcd'));
    write(dir, `${reviews}/latest.json`, text.replaceAll(first.review_id, 'REV-20250101-000000-abcd'));
    write(dir, `${reviews}/latest.md`, 'old');
    const second = cli(dir, [...args, '--new-version'], ask).json;
    assert.deepEqual(fs.readdirSync(path.join(dir, reviews)).sort(), ['REV-20250101-000000-abcd.json', 'feature-login'], 'older reviews stay');
    for (const name of ['latest', 'feature-login', second.review_id, second.review_id.replace('.', '/')]) assert.ok(cli(dir, ['report', name]).stdout.includes(`# Seneed Review ${second.review_id}`), name);
    assert.equal(cli(dir, ['report', '../../config']).code, 1);
  } finally {
    cleanup(dir);
  }
});

test('the human report: decision, issues with solutions, questions, next steps and what was not checked', () => {
  const dir = gitFlow();
  try {
    git(dir, 'checkout', '-q', 'feature/login');
    const p = 'lib/features/orders/presentation/widgets/login_store.dart';
    write(dir, p, "class LoginStore {\n  void save(prefs, String token) => prefs.setString('token', token);\n}\n");
    commitAll(dir, 'store');
    const r = cli(dir, ['review']).json;
    assert.match(read(dir, r.reports.human), /The AI review has not finished/);
    const base = { category: 'security', confidence: 'high', file: p, line: 2 };
    write(dir, 'ai.json', JSON.stringify({
      agent: 'seneed:security-reviewer', status: 'completed', change_summary: 'Adds login and saves the session.',
      findings: [
        { ...base, kind: 'defect', severity: 'high', title: 'Token saved as plain text | List<String>', description: 'The token is in normal storage.', impact: 'Someone with the device could use the account.', evidence: "prefs.setString('token', token);", suggested_fix: 'Use secure storage.', fix_example: "await secureStorage.write(key: 'token', value: token);" },
        { ...base, line: null, kind: 'clarification', category: 'business', severity: 'medium', title: 'Should users stay logged in?', description: 'No approved rule covers this.', options: ['Stay logged in: easier', 'Log in again: safer'], suggested_fix: 'Stay logged in, with secure storage.' },
      ],
    }));
    const m = cli(dir, ['findings', 'merge', '--report', r.review_id, '--input', 'ai.json']).json;
    assert.equal(m.merge.accepted, 2, JSON.stringify(m.merge));
    const md = read(dir, m.reports.human);
    for (const part of ['⛔ Fix 1 issue before merging', 'Adds login and saves the session.', 'Token saved as plain text \\| List&lt;String&gt;', '**Why it matters:** Someone with the device', "**Suggested**\n\n```dart\nawait secureStorage", '**Option B:** Log in again: safer', '## ✅ Final recommendation', '1. **Fix issue 1** before merging.', '## Not checked, and good to know']) assert.ok(md.includes(part), `${part}\n---\n${md}`);
    assert.match(read(dir, m.reports.markdown), /^# Seneed Review/, 'the full report stays');
  } finally {
    cleanup(dir);
  }
});
