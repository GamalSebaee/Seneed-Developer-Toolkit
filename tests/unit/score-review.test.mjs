// The scoring tool for reviews of real pull requests. Its findings here are invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { assertPrivate, knownFrom, scoreReview } from '../evaluation/score-review.mjs';
import { REPO_ROOT, cleanup } from '../helpers.mjs';

const SCRIPT = path.join(REPO_ROOT, 'tests/evaluation/score-review.mjs');
const f = (id, file, line, title, description = '') => ({ id, file, line, end_line: line, title, description, severity: 'medium', source: 'ai' });
const first = {
  review_id: 'pr-1.REV-20260101',
  findings: [
    f('FIND-001', 'Feed.swift', 20, 'The stream buffer has no limit', 'Events are kept in memory when the consumer is slow.'),
    f('FIND-002', 'Feed.swift', 24, 'The continuation is never finished', 'Readers wait forever after disconnect.'),
    f('FIND-003', 'Feed.swift', 90, 'Two updates of the counter can be lost', 'The lock is released between read and write.'),
    f('FIND-004', 'FeedTests.swift', 12, 'The test can hang', 'It awaits an event without a time limit.'),
  ],
};
const known = (marks = []) => {
  const k = knownFrom(first, 'pr-1');
  k.findings.forEach((x, i) => (x.mark = marks[i] ?? null));
  return k;
};
const ids = (rows) => rows.map((x) => x.id);

test('a report finds everything in the list made from it, and neighbours are not mixed up', () => {
  const s = scoreReview(known(), first);
  assert.deepEqual([s.found.length, s.expected, s.recall, s.extra.length, s.marked], [4, 4, 1, 0, false]);
  assert.deepEqual(s.found.map((x) => x.finding), ids(first.findings));
});

test('other words for the same place and subject match; another problem at that place is unclear', () => {
  const report = {
    review_id: 'pr-1.REV-2',
    findings: [
      f('FIND-001', 'Feed.swift', 26, 'Unlimited buffering in AsyncStream', 'A slow consumer makes the buffer grow, so events fill the memory.'),
      f('FIND-002', 'Feed.swift', 92, 'Wrong text colour', 'Contrast is low.'),
      f('FIND-003', 'Other.swift', 12, 'The test can hang', 'It awaits an event without a time limit.'),
    ],
  };
  const s = scoreReview(known(), report);
  assert.deepEqual(s.found.map((x) => [x.id, x.finding]), [['K1', 'FIND-001']]);
  assert.deepEqual(ids(s.missed), ['K2', 'K3', 'K4']);
  assert.deepEqual(s.unclear.map((x) => [x.known, x.finding]), [['K3', 'FIND-002']]);
  assert.deepEqual(ids(s.extra), ['FIND-002', 'FIND-003'], 'the same words in another file are another problem');
});

test('only findings marked real count, and wrong ones that come back are shown', () => {
  const s = scoreReview(known(['real', 'wrong', 'not_important', null]), first);
  assert.deepEqual([s.expected, s.recall, s.unmarked], [1, 1, 1]);
  assert.deepEqual([ids(s.wrong_again), ids(s.not_important)], [['K2'], ['K3']]);
});

test('command: makes the list, keeps the marks, saves decisions, and stays out of git', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seneed-score-'));
  try {
    const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' });
    const report = path.join(dir, 'report.json');
    const later = path.join(dir, 'later.json');
    const list = path.join(dir, 'known.json');
    fs.writeFileSync(report, JSON.stringify(first));
    fs.writeFileSync(later, JSON.stringify({ review_id: 'pr-1.REV-2', findings: [f('FIND-001', 'Feed.swift', 91, 'Not atomic', 'x')] }));
    assert.equal(run('init', report, '--name', list).status, 0);
    assert.match(run('init', report, '--name', list).stderr, /may have your marks/);
    assert.match(run(later, '--known', list).stdout, /found 0 of 4 \(0%\), missed 4, extra 1, unclear 1[\s\S]*K3=FIND-001/);
    const said = run(later, '--known', list, '--same', 'K3=FIND-001', '--tokens', '130,000', '--minutes', '9');
    assert.match(said.stdout, /found 1 of 4 \(25%\), missed 3, extra 0, unclear 0\nTokens: 130,000 \| Minutes: 9/);
    assert.match(run(later, '--known', list).stdout, /found 1 of 4/, 'the decision is saved');
    assert.match(run(later, '--known', list, '--different', 'K3=FIND-001').stdout, /found 0 of 4.*unclear 0/);
    assert.equal(run(later, '--known', list, '--same', 'K9=FIND-001').status, 1);

    execFileSync('git', ['init', '-q'], { cwd: dir });
    assert.throws(() => assertPrivate(path.join(dir, 'lists/known.json')), /could be published/);
    fs.writeFileSync(path.join(dir, '.gitignore'), 'lists/\n');
    assertPrivate(path.join(dir, 'lists/known.json'));
    assertPrivate(path.join(REPO_ROOT, 'tests/evaluation/results/known/pr-1.json'));
  } finally {
    cleanup(dir);
  }
});
