// What a review knows beyond its own change: earlier reviews of the branches below it, which files were really read,
// what reviews really cost, and which code needs a specialist.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, cli, read, write, git, commitAll, cleanup, FIXTURES, latestReview } from '../helpers.mjs';
import { loadRegistry } from '../../plugins/seneed/core/registry/registry.mjs';
import { loadConfig } from '../../plugins/seneed/core/configuration/config.mjs';
import { selectAgents } from '../../plugins/seneed/modules/review/agents.mjs';

const IOS = path.join(FIXTURES, 'ios_modern');
const reviewers = (r) => r.json.ai_review.agents_planned.filter((a) => a.brief);
const finding = (file, line, evidence, title, over) => ({ kind: 'risk', category: 'maintainability', severity: 'low', confidence: 'medium', title, description: 'd', file, line, evidence, ...over });
const send = (dir, id, payload, args = [], sub = 'merge') => {
  const rel = `.seneed/cache/reviews/${id}/answer.json`;
  write(dir, rel, JSON.stringify(payload));
  return cli(dir, ['findings', sub, '--report', id, '--input', rel, ...args]);
};
const answer = (over) => ({ agent: 'code-reviewer', status: 'completed', findings: [], ...over });

test('stacked branches: open findings of the branch below are followed, not reported again', () => {
  const dir = tempProject(IOS);
  try {
    git(dir, 'checkout', '-q', '-b', 'feature/one');
    write(dir, 'Store/Cart.swift', 'struct Cart {\n    func total() -> Int { prices.first! }\n\n\n\n\n\n    func clear() { items = nil }\n}\n');
    write(dir, 'Store/Old.swift', 'struct Old {\n    func load() { run(slowly) }\n}\n');
    write(dir, 'Store/Gone.swift', 'struct Gone {\n    func go() { leave(now) }\n}\n');
    write(dir, 'Store/Far.swift', 'struct Far {\n    func away() { drift(off) }\n}\n');
    commitAll(dir);
    const first = cli(dir, ['review', 'branch', 'develop']).json.review_id;
    send(dir, first, answer({ findings: [
      finding('Store/Cart.swift', 2, 'func total() -> Int { prices.first! }', 'An empty cart crashes the total'),
      finding('Store/Cart.swift', 8, 'func clear() { items = nil }', 'Clearing leaves the badge behind'),
      finding('Store/Old.swift', 2, 'func load() { run(slowly) }', 'Loading is slow on old phones'),
      finding('Store/Gone.swift', 2, 'func go() { leave(now) }', 'Leaving early loses the draft'),
      finding('Store/Far.swift', 2, 'func away() { drift(off) }', 'Drift has no limit'),
    ] }));

    git(dir, 'checkout', '-q', '-b', 'feature/two');
    write(dir, 'Store/Cart.swift', 'import Foundation\n\nstruct Cart {\n    func total() -> Int { prices.first ?? 0 }\n\n\n\n\n\n    func clear() { items = nil }\n}\n');
    git(dir, 'mv', 'Store/Old.swift', 'Store/New.swift');
    fs.rmSync(path.join(dir, 'Store/Gone.swift'));
    commitAll(dir);
    const r = cli(dir, ['review', 'branch', 'feature/one']);
    const id = r.json.review_id;
    const of = () => Object.fromEntries(latestReview(dir).earlier_findings.map((e) => [e.title.split(' ')[0], e]));
    const e = of();
    assert.deepEqual(Object.fromEntries(Object.entries(e).map(([k, v]) => [k, [v.state, v.file, v.line, v.touched]])), {
      An: ['unclear', 'Store/Cart.swift', null, true],
      Clearing: ['open', 'Store/Cart.swift', 10, true],
      Loading: ['open', 'Store/New.swift', 2, true],
      Leaving: ['fixed', 'Store/Gone.swift', null, true],
      Drift: ['open', 'Store/Far.swift', 2, false],
    });
    assert.deepEqual(r.json.earlier_findings, { open: 3, fixed: 1, unclear: 1 });
    const task = read(dir, reviewers(r)[0].brief);
    assert.match(task, /## Earlier findings: still there\?/);
    for (const k of ['An', 'Clearing', 'Loading']) assert.ok(task.includes(`**${e[k].id}**`), k);
    for (const k of ['Leaving', 'Drift']) assert.ok(!task.includes(e[k].title), `${k}: nothing to ask about`);

    const m = send(dir, id, answer({
      earlier: [{ id: e.An.id, result: 'fixed', note: 'It uses ?? 0 now.' }, { id: e.Clearing.id, result: 'fixed' }, { id: e.Drift.id, result: 'fixed', note: 'Never asked.' }],
      findings: [finding('Store/Cart.swift', 10, 'func clear() { items = nil }', 'Clearing leaves the badge behind'), finding('Store/Cart.swift', 4, 'func total() -> Int { prices.first ?? 0 }', 'The total counts only one price')],
    }));
    assert.deepEqual([m.json.merge.accepted, m.json.merge.duplicates], [1, 1], 'the known one is not reported again');
    const now = of();
    assert.equal(now.An.state, 'fixed');
    assert.equal(now.Clearing.state, 'open', 'fixed needs a reason');
    assert.equal(now.Drift.state, 'open', 'only the files of the reviewer count');
    const human = read(dir, m.json.reports.human);
    assert.match(human, /Of 5 findings there: 2 fixed, 3 still there, 0 not sure/);
    assert.match(human, /\| ✅ Fixed \| An empty cart crashes the total \| `Cart\.swift` \| It uses \?\? 0 now\. \|/);
    assert.ok(!human.includes('Drift has no limit'), 'a file that this change does not touch is only counted');
    assert.equal(m.json.summary.low, 1, 'earlier findings do not change the counts');

    // A third branch sees the open ones of both, and not what the second review found fixed.
    git(dir, 'checkout', '-q', '-b', 'feature/three');
    write(dir, 'Store/Extra.swift', 'struct Extra {}\n');
    commitAll(dir);
    cli(dir, ['review', 'branch', 'feature/two']);
    assert.deepEqual(latestReview(dir).earlier_findings.map((x) => x.title).sort(), ['Clearing leaves the badge behind', 'Drift has no limit', 'Loading is slow on old phones', 'The total counts only one price']);

    for (const args of [['--no-earlier'], ['security']]) {
      cli(dir, ['review', 'branch', 'feature/two', ...args]);
      assert.equal(latestReview(dir).earlier_findings, undefined, args[0]);
    }
    cli(dir, ['review', 'branch', 'develop']);
    assert.equal(latestReview(dir).earlier_findings, undefined, 'reviews of the change itself are not below it');
  } finally {
    cleanup(dir);
  }
});

test('coverage: names that are not in the file do not count, and the report names the files', () => {
  const dir = tempProject(IOS);
  try {
    git(dir, 'checkout', '-q', '-b', 'feature/cover');
    write(dir, 'Store/A.swift', 'struct Alpha {\n    func open(_ x: Int) {}\n}\n');
    write(dir, 'Store/B.swift', 'struct Bravo {}\n');
    write(dir, 'Store/C.swift', 'struct Charlie {}\n');
    write(dir, 'NOTES.md', '# Notes\n');
    git(dir, 'mv', 'Store/Theme.swift', 'Store/Look.swift');
    commitAll(dir);
    const r = cli(dir, ['review', 'branch', 'develop']);
    const [one] = reviewers(r);
    assert.equal(one.cover, undefined, 'the answer does not repeat the file list');
    assert.match(read(dir, one.brief), /## Show what you checked/);
    const m = send(dir, r.json.review_id, answer({ coverage: [{ file: './Store/A.swift', names: ['Alpha.open(_:)'] }, { file: 'Store/B.swift', names: ['Brav', 'checked everything'] }] }));
    assert.deepEqual(m.json.ai_review.coverage, [{ reviewer: 'seneed:code-reviewer', files: 3, missing: ['Store/B.swift', 'Store/C.swift'] }], 'no notes, and no file that only moved');
    assert.equal(m.json.ai_review.status, 'completed', 'a gap is shown, it does not block');
    assert.match(read(dir, m.json.reports.human), /code-reviewer did not show that it checked 2 of 3 changed code files: Store\/B\.swift, Store\/C\.swift\./);
    const again = send(dir, r.json.review_id, answer({ coverage: [['A', 'Alpha'], ['B', 'Bravo'], ['C', 'Charlie']].map(([f, n]) => ({ file: `Store/${f}.swift`, names: [`struct ${n}`] })) }));
    assert.deepEqual(again.json.ai_review.coverage[0].missing, []);
    assert.ok(!read(dir, again.json.reports.human).includes('did not show'));
  } finally {
    cleanup(dir);
  }
});

test('tokens: after three measured reviews the estimate comes from them, and half a number is never learned', () => {
  const dir = tempProject(IOS);
  try {
    git(dir, 'checkout', '-q', '-b', 'feature/tokens');
    write(dir, 'Store/T.swift', 'struct Tango {}\n');
    commitAll(dir);
    const review = () => cli(dir, ['review', 'branch', 'develop', '--new-version']).json;
    const measured = (tokens) => send(dir, review().review_id, answer(), ['--tokens', String(tokens)]).json;
    const guess = review();
    assert.ok(!guess.ai_review.estimated_cost.includes('from your last'));
    const [, low, high] = guess.ai_review.estimated_cost.match(/^about (\d+)–(\d+)k tokens$/).map(Number);
    assert.ok(low >= 40 && high >= 110, 'a small change also pays for the start of each reviewer');
    assert.equal(send(dir, guess.review_id, answer(), ['--tokens', 'many']).code, 1);
    assert.equal(send(dir, guess.review_id, answer()).json.ai_review.actual_tokens, null);
    assert.equal(send(dir, guess.review_id, answer(), ['--tokens', '9']).json.ai_review.actual_tokens, null, 'one step is unknown, so the total is');

    const one = measured(90000);
    assert.equal(one.ai_review.actual_tokens, 90000);
    assert.match(read(dir, one.reports.markdown), /Tokens used: [\d,]+ \(estimate: about/);
    measured(150000);
    assert.ok(!review().ai_review.estimated_cost.includes('from your last'), 'two are not enough');
    measured(120000);
    assert.equal(review().ai_review.estimated_cost, 'about 90–150k tokens, from your last 3 reviews');
    assert.ok(!cli(dir, ['review', 'branch', 'develop', '--deep', '--new-version']).json.ai_review.estimated_cost.includes('from your last'), '--deep is measured apart');
    assert.equal(git(dir, 'status', '--porcelain'), '');
  } finally {
    cleanup(dir);
  }
});

test('the second check adds its own tokens', () => {
  const dir = tempProject(IOS);
  try {
    git(dir, 'checkout', '-q', '-b', 'feature/second');
    write(dir, 'Store/S.swift', 'struct Sierra { let a = b! }\n');
    commitAll(dir);
    const { review_id: id } = cli(dir, ['review', 'branch', 'develop']).json;
    send(dir, id, answer({ findings: [finding('Store/S.swift', 1, 'let a = b!', 'It can crash', { confidence: 'low' })] }), ['--tokens', '50,000']);
    const f = latestReview(dir).findings.find((x) => x.source === 'ai').id;
    const v = send(dir, id, { checks: [{ id: f, verdict: 'keep', reason: 'b can be nil.' }] }, ['--tokens', '7000'], 'verify');
    assert.equal(v.json.ai_review.actual_tokens, 57000);
    const saved = () => (fs.existsSync(path.join(dir, '.seneed/cache/token-use.json')) ? JSON.parse(read(dir, '.seneed/cache/token-use.json')).reviews.map((r) => r.actual) : []);
    assert.deepEqual(saved(), [57000]);

    // The number of the second check can come late. Until then the total is unknown and nothing is learned from it.
    const next = cli(dir, ['review', 'branch', 'develop', '--new-version']).json.review_id;
    const doubt = answer({ findings: [finding('Store/S.swift', 1, 'let a = b!', 'It can crash', { confidence: 'low' })] });
    send(dir, next, doubt, ['--tokens', '60000']);
    assert.deepEqual(saved(), [57000], 'the second check is still missing');
    const ids = latestReview(dir).findings.filter((x) => x.source === 'ai').map((x) => x.id);
    assert.equal(send(dir, next, { checks: [{ id: ids[0], verdict: 'keep', reason: 'b can be nil.' }] }, [], 'verify').json.ai_review.actual_tokens, null);
    assert.equal(cli(dir, ['findings', 'tokens', '--report', next, '--tokens', '45000']).json.actual_tokens, 105000);
    assert.equal(cli(dir, ['findings', 'tokens', '--report', next, '--tokens', '45000']).code, 1, 'only once');
    assert.deepEqual(saved(), [57000, 105000]);
  } finally {
    cleanup(dir);
  }
});

test('weak points: the task asks for them, the report shows why they are safe, and silence is noted', () => {
  const dir = tempProject(IOS);
  try {
    git(dir, 'checkout', '-q', '-b', 'feature/weak');
    write(dir, 'Store/W.swift', 'struct Whiskey { let a = b! }\n');
    commitAll(dir);
    const r = cli(dir, ['review', 'branch', 'develop']);
    assert.match(read(dir, reviewers(r)[0].brief), /## Name the weak points[\s\S]*nothing calls it yet/);
    const notes = (payload) => send(dir, r.json.review_id, answer(payload)).json.ai_review.notes.join('\n');
    const silent = /code-reviewer: reported no doubts and named no weak points/;
    assert.match(notes({}), silent);
    const id = cli(dir, ['review', 'branch', 'develop', '--new-version']).json.review_id;
    const m = send(dir, id, answer({ weak_points: [{ file: 'Store/W.swift', line: 1, question: 'Can b be nil?', why_safe: 'init sets it.' }] }));
    assert.match(m.json.ai_review.notes.join('\n'), /looked at Store\/W\.swift:1 and found it safe: Can b be nil\? init sets it\./);
    assert.ok(!silent.test(m.json.ai_review.notes.join('\n')));
  } finally {
    cleanup(dir);
  }
});

test('a document on the reviewed branch is a valid reference, also when it is not in the folder', () => {
  const dir = tempProject(IOS);
  try {
    git(dir, 'checkout', '-q', '-b', 'feature/docs');
    write(dir, 'docs/DECISIONS.md', '# D15\n');
    write(dir, 'Store/D.swift', 'struct Delta {}\n');
    commitAll(dir);
    git(dir, 'checkout', '-q', 'develop');
    const { review_id: id } = cli(dir, ['review', 'branch', 'feature/docs', 'against', 'develop']).json;
    const at = (title, ref) => finding('Store/D.swift', 1, 'struct Delta {}', title, { references: [ref] });
    send(dir, id, answer({ findings: [at('Delta breaks a decision', 'docs/DECISIONS.md#D15'), at('Another name is needed here', 'docs/DECISIONS.md (the first part)'), at('Nothing explains this type', 'docs/NONE.md:4')] }));
    assert.deepEqual(latestReview(dir).findings.filter((f) => f.source === 'ai').map((f) => [f.title.split(' ')[0], f.validation.status]).sort(), [['Another', 'validated'], ['Delta', 'validated'], ['Nothing', 'unverified']]);
  } finally {
    cleanup(dir);
  }
});

test('specialists: strong signs of each technology start one, and one reviewer reads the files of two technologies', async () => {
  const registry = await loadRegistry();
  assert.deepEqual(registry.errors, []);
  const { config } = loadConfig(() => null);
  const plan = (files, { filters = [], ...o } = {}) => {
    const reviewable = Object.keys(files).map((p) => ({ path: p, technology: p.endsWith('.dart') ? 'flutter' : p.endsWith('.swift') ? 'ios' : p.endsWith('.ts') ? 'node' : 'android' }));
    const techs = [...new Set(reviewable.map((f) => f.technology))];
    return selectAgents({ registry, techs, categories: filters.length ? filters : ['architecture', 'security', 'performance'], filters, reviewable, config, projectRoot: FIXTURES, changedCode: (p) => files[p], contentOf: (p) => files[p], ...o });
  };
  const extra = (files, o) => plan(files, o).agents.filter((a) => a.specialist).map((a) => [a.agent.replace('seneed:', ''), a.files.length]);

  assert.deepEqual(extra({ 'a/Feed.kt': 'val e = MutableSharedFlow<Int>()', 'a/Plain.kt': 'val s = MutableStateFlow(1)' }), [['android-concurrency-reviewer', 1]]);
  assert.deepEqual(extra({ 'a/Feed.java': 'synchronized (this) { n++; }' }), [['android-concurrency-reviewer', 1]]);
  assert.deepEqual(extra({ 'lib/feed.dart': 'final c = StreamController<int>();', 'lib/plain.dart': 'StreamSubscription? s; Future<void> f() async {}' }), [['flutter-concurrency-reviewer', 1]]);
  assert.deepEqual(extra({ 'App/Keys.swift': 'SecItemAdd(query, nil)' }), [['security-reviewer', 1]]);
  assert.deepEqual(extra({ 'src/run.ts': 'import { exec } from "x"; const { execSync } = require("child_process"); execSync(cmd)' }), [['security-reviewer', 1]]);
  assert.deepEqual(extra({ 'App/View.swift': 'Text("SecItemAdd")', 'a/V.kt': '// Cipher.getInstance\nval x = 1', 'lib/v.dart': 'Text("StreamController")', 'src/v.ts': 'const x = "child_process"' }), []);

  const both = { 'lib/safe.dart': 'const s = FlutterSecureStorage();', 'android/Vault.kt': 'val c = Cipher.getInstance(name)' };
  assert.deepEqual(extra(both), [['security-reviewer', 2]], 'one result file for each reviewer');
  assert.deepEqual(extra(both, { filters: ['security'] }), [], 'that review already has the security reviewer');
  assert.deepEqual(extra(both, { filters: ['performance'] }), []);
  assert.deepEqual(extra(both, { deep: true }), []);
  const fast = plan(both, { fast: true });
  assert.equal(fast.agents.filter((a) => a.specialist).length, 0);
  assert.match(fast.notes.join('\n'), /--fast: the security reviewer was left out, although 2 changed file/);
});
