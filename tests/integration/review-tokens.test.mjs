// The AI phase reads the code once: one reviewer, one prepared file of changes, a short second check.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { tempProject, cli, read, write, git, commitAll, cleanup, FIXTURES, latestReview } from '../helpers.mjs';
import { loadRegistry } from '../../plugins/seneed/core/registry/registry.mjs';
import { loadConfig } from '../../plugins/seneed/core/configuration/config.mjs';
import { selectAgents } from '../../plugins/seneed/modules/review/agents.mjs';

const IOS = path.join(FIXTURES, 'ios_modern');
const CLIENT = 'Packages/Networking/Sources/Networking/APIClient.swift';
const reviewers = (r) => r.json.ai_review.agents_planned.filter((a) => a.brief);
const finding = (over) => ({ kind: 'defect', category: 'security', severity: 'high', confidence: 'high', title: 'Token is printed', description: 'd', file: CLIENT, line: 1, evidence: 'func leak(token: String) { print(token) }', ...over });

/** A branch that changes the client, adds files nobody can read, and deletes one. */
function branch(dir, root = dir) {
  git(root, 'checkout', '-q', '-b', 'feature/x');
  write(dir, CLIENT, `${read(dir, CLIENT)}\nfunc leak(token: String) { print(token) }\nlet apiKey = "sk9f8a7b6c5d4e3f2a1b"\n`);
  write(dir, 'Store/New file.swift', 'struct New {}\n');
  write(dir, 'Package.resolved', '{"pins": []}\n');
  fs.writeFileSync(path.join(dir, 'logo.png'), Buffer.from([137, 80, 78, 71, 0, 1, 2]));
  fs.writeFileSync(path.join(dir, 'Store/Old.strings'), Buffer.from('"a" = "b";', 'utf16le'));
  fs.rmSync(path.join(dir, 'Store/Theme.swift'));
  commitAll(root);
}
const merge = (dir, id, name, payload, sub = 'merge') => {
  const rel = `.seneed/cache/reviews/${id}/${name}.json`;
  write(dir, rel, JSON.stringify(payload));
  return cli(dir, ['findings', sub, '--report', id, '--input', rel]);
};

test('one reviewer by default, with the changed code prepared; --deep plans the specialists', () => {
  const dir = tempProject(IOS);
  try {
    branch(dir);
    const r = cli(dir, ['review', 'branch', 'develop']);
    const [one, ...more] = reviewers(r);
    assert.equal(more.length, 0);
    assert.equal(one.agent, 'seneed:code-reviewer');
    for (const f of ['architecture', 'security', 'performance', 'api', 'lifecycle']) assert.ok(one.focus.includes(f), f);
    assert.ok(r.json.ai_review.estimated_tokens > 0);
    assert.equal(one.files, undefined, 'the answer does not repeat the file list');

    const diff = read(dir, one.diff);
    assert.match(diff, /=== Packages\/Networking\/Sources\/Networking\/APIClient\.swift \(modified\)\n@@ /);
    assert.match(diff, /\+func leak\(token: String\)/);
    assert.match(diff, /=== Store\/New file\.swift \(added\)/);
    assert.ok(!diff.includes('sk9f8a7b6c5d4e3f2a1b'), 'secrets are not written to the cache');
    for (const f of ['Package.resolved', 'logo.png', 'Old.strings']) assert.ok(!diff.includes(f), f);
    assert.match(r.json.ai_review.notes.join('\n'), /3 file\(s\) were checked by the rules but not read by AI/);

    const task = read(dir, one.brief);
    assert.match(task, /## Checklist: iOS/);
    assert.match(task, /Deleted in this change\n\n- `Store\/Theme\.swift`/);
    assert.match(task, /deployment_target/);
    assert.ok(!task.includes('SENEED_REVIEW_CONTRACT'));

    const deep = reviewers(cli(dir, ['review', 'branch', 'develop', '--deep']));
    assert.deepEqual(deep.map((a) => a.agent), ['architecture', 'security', 'performance'].map((x) => `seneed:${x}-reviewer`).concat('seneed:api-analyzer', 'seneed:ios-reviewer'));
    assert.equal(deep[0].diff, deep[2].diff, 'reviewers of the same files share one file');
    const security = reviewers(cli(dir, ['review', 'branch', 'develop', 'security']));
    assert.deepEqual(security.map((a) => a.agent), ['seneed:security-reviewer'], 'one subject keeps its specialist');
  } finally {
    cleanup(dir);
  }
});

test('local, staged and whole-file reviews prepare what there is to read', () => {
  const dir = tempProject(IOS);
  try {
    write(dir, CLIENT, read(dir, CLIENT).replace(/\n/g, '\r\n').replace('public actor', '// staged\r\npublic actor'));
    git(dir, 'add', '-A');
    write(dir, 'Store/Fresh.swift', 'struct Fresh {\n}\n');
    const at = (...args) => reviewers(cli(dir, ['review', ...args]))[0];
    const local = read(dir, at('local').diff);
    assert.match(local, /\+\/\/ staged/);
    assert.match(local, /=== Store\/Fresh\.swift \(untracked\)\n@@ -0,0 \+1,2 @@\n\+struct Fresh \{\n\+\}/);
    const staged = read(dir, at('staged').diff);
    assert.match(staged, /\+\/\/ staged/);
    assert.ok(!staged.includes('Fresh'));
    const file = at('file', CLIENT);
    assert.equal(file.diff, null);
    assert.match(read(dir, file.brief), /Read the files below/);
  } finally {
    cleanup(dir);
  }
});

test('a project in a subfolder: the commands work from any folder, and nothing is left in git status', () => {
  const root = tempProject(null);
  try {
    const dir = path.join(root, 'apps', 'ios');
    fs.cpSync(IOS, dir, { recursive: true });
    commitAll(root, 'app');
    branch(dir, root);
    const r = cli(dir, ['review', 'branch', 'develop']);
    assert.match(read(dir, reviewers(r)[0].diff), /=== Packages\/.*\(modified\)\n@@ /);
    const { files } = JSON.parse(read(dir, r.json.context_bundle));
    const f = files.find((x) => x.path === CLIENT);
    for (const cwd of [root, dir]) {
      const run = (cmd) => execFileSync('git', cmd.match(/'[^']*'|\S+/g).slice(1).map((a) => a.replace(/^'|'$/g, '')), { cwd, encoding: 'utf8' });
      assert.match(run(f.read), /func leak/);
      assert.match(run(f.diff), /\+func leak/);
    }
    assert.match(files.find((x) => x.path.includes('New file')).read, /^git show '[^']+New file\.swift'$/, 'unusual names are quoted');
    assert.equal(git(root, 'status', '--porcelain'), '');
  } finally {
    cleanup(root);
  }
});

test('agent names with or without the prefix complete the review, and wrong lines are corrected', () => {
  const dir = tempProject(IOS);
  try {
    branch(dir);
    const id = cli(dir, ['review', 'branch', 'develop']).json.review_id;
    const m = merge(dir, id, 'code-reviewer', { agent: 'code-reviewer', status: 'completed', findings: [finding({ severity: 'low', confidence: 'medium', line: 9999 })] });
    assert.equal(m.json.ai_review.status, 'completed', JSON.stringify(m.json.ai_review));
    assert.equal(m.json.merge.second_check, null, 'a sure, small finding needs no second check');
    const f = latestReview(dir).findings.find((x) => x.source === 'ai');
    assert.equal(read(dir, CLIENT).split('\n')[f.line - 1], 'func leak(token: String) { print(token) }');
    assert.equal(f.agent, 'seneed:code-reviewer');
    assert.equal(f.kind, 'defect', 'a wrong line does not make a proven finding unverified');
  } finally {
    cleanup(dir);
  }
});

test('second check: only important findings, short answers, applied once', () => {
  const dir = tempProject(IOS);
  try {
    branch(dir);
    const id = cli(dir, ['review', 'branch', 'develop']).json.review_id;
    const at = (text, over) => finding({ evidence: text, title: text, line: read(dir, CLIENT).split('\n').findIndex((l) => l.includes(text)) + 1, ...over });
    const m = merge(dir, id, 'code-reviewer', { agent: 'seneed:code-reviewer', status: 'completed', findings: [
      at('func leak'), at('func get', { category: 'api' }), at('func post', { category: 'performance' }), at('public actor', { severity: 'low', category: 'architecture' }),
    ] });
    assert.equal(m.json.merge.accepted, 4, JSON.stringify(m.json.merge));
    const { count, task } = m.json.merge.second_check;
    assert.equal(count, 3);
    assert.match(read(dir, task), /\d+\tfunc leak/);
    assert.ok(!read(dir, task).includes('sk9f8a7b6c5d4e3f2a1b'));
    assert.match(latestReview(dir).ai_review.notes.join('\n'), /3 important or uncertain finding\(s\) still need/);

    const idOf = (t) => latestReview(dir).findings.find((f) => f.title === t).id;
    assert.equal(merge(dir, id, 'bad', { checks: [{ id: idOf('func get'), verdict: 'remove' }] }, 'verify').code, 1, 'remove needs a reason');
    const low = idOf('public actor');
    const v = merge(dir, id, 'answer', { checks: [
      { id: idOf('func leak'), verdict: 'keep' },
      { id: idOf('func get'), verdict: 'remove', reason: 'The caller handles it.' },
      { id: idOf('func post'), verdict: 'change', severity: 'medium', description: 'Corrected text.' },
      { id: low, verdict: 'remove', reason: 'Not asked for.' },
    ] }, 'verify');
    assert.equal(v.code, 0, v.stdout);
    assert.deepEqual({ ...v.json.second_check, removed: v.json.second_check.removed.length }, { confirmed: 1, changed: 1, removed: 1, ignored: [low], left: null });
    const report = latestReview(dir);
    assert.deepEqual(report.findings.filter((f) => f.source === 'ai').map((f) => [f.title, f.severity]), [['func leak', 'high'], ['func post', 'medium'], ['public actor', 'low']]);
    assert.equal(report.findings.find((f) => f.title === 'func post').description, 'Corrected text.');
    const notes = report.ai_review.notes.join('\n');
    assert.ok(!/still need/.test(notes));
    assert.match(notes, /Removed after the second check: func get \(The caller handles it\.\)/);
    assert.equal(merge(dir, id, 'answer', { checks: [{ id: 'FIND-001', verdict: 'keep' }] }, 'verify').code, 1, 'cannot be applied twice');
  } finally {
    cleanup(dir);
  }
});

test('a large change is split by size, and every part must be merged', async () => {
  const registry = await loadRegistry();
  const { config } = loadConfig(() => null);
  const reviewable = ['A', 'B', 'C'].map((n) => ({ path: `Store/${n}.swift`, technology: 'ios' }));
  const categories = ['architecture', 'security', 'performance'];
  const plan = (size) => selectAgents({ registry, techs: ['ios'], categories, filters: [], reviewable, config, projectRoot: FIXTURES, sizeOf: () => size }).agents.filter((a) => a.files.length);
  assert.equal(plan(1000).length, 1);
  const parts = plan(100_000);
  assert.deepEqual(parts.map((a) => [a.result_name, a.files.length]), [['code-reviewer-1', 1], ['code-reviewer-2', 1], ['code-reviewer-3', 1]]);

  const dir = tempProject(IOS);
  try {
    git(dir, 'checkout', '-q', '-b', 'feature/big');
    for (const n of ['A', 'B', 'C', 'D']) write(dir, `Store/${n}.swift`, `let v${n} = 1 // some code of this line\n`.repeat(2000));
    commitAll(dir);
    const r = cli(dir, ['review', 'branch', 'develop']);
    assert.equal(reviewers(r).length, 2);
    assert.match(read(dir, reviewers(r)[0].diff), /\.\.\. CUT: this change is longer/);
    const answer = { agent: 'code-reviewer', status: 'completed', findings: [] };
    assert.equal(merge(dir, r.json.review_id, 'p1', answer).json.ai_review.status, 'partially_completed');
    assert.equal(merge(dir, r.json.review_id, 'p2', answer).json.ai_review.status, 'completed');
  } finally {
    cleanup(dir);
  }
});
