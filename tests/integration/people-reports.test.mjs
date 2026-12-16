// Reports for people of test, release, api, upgrade and plan: by day, with ticks that stay and progress since the last one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { FLUTTER_EXAMPLE, tempProject, cleanup, cli, read, write, commitAll, git } from '../helpers.mjs';
import { box, readBoxes, untick } from '../../plugins/seneed/core/project/ticks.mjs';
import { loadRegistry } from '../../plugins/seneed/core/registry/registry.mjs';
import { Operation } from '../../plugins/seneed/core/execution/operation.mjs';
import { testCommand } from '../../plugins/seneed/modules/testing/index.mjs';
import { detailsMarkdown, planMarkdown } from '../../plugins/seneed/modules/planning/render.mjs';
import { TOPICS } from '../../plugins/seneed/modules/planning/index.mjs';

const ask = { env: { CI: '' } };
const tick = (dir, file, text) => {
  const before = read(dir, file);
  const after = before.split('\n').map((l) => (l.includes(text) && l.includes('<!-- seneed:') ? l.replace('- [ ]', '- [x]') : l)).join('\n');
  assert.notEqual(after, before, `a box with "${text}"`);
  write(dir, file, after);
};

test('ticks: the key finds the point, the hash says if it changed, and a tick is not an edit', () => {
  const line = box({ key: 'Android:a b--c', hash: 'ab12', kind: 'manual', text: 'Text <!-- x' });
  const found = readBoxes(`# T\r\n${line.replace('[ ]', '[X]')}\r\n- [ ] no marker`);
  assert.deepEqual([found.size, found.get('Android:a b--c').checked, found.get('Android:a b--c').hash], [1, true, 'ab12']);
  assert.equal(untick(line.replace('[ ]', '[x]')), line);
});

test('release: a folder for each version, ticks stay, and what is solved or still there is said', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  const run = (...flags) => cli(dir, ['release', 'report', ...flags], ask).json;
  try {
    write(dir, 'lib/address.dart', "const a = 'http://10.0.2.2:8080';\n");
    write(dir, 'lib/cert.dart', 'void f(c) { c.badCertificateCallback = null; }\n');
    commitAll(dir);
    const first = run();
    assert.match(first.file, /^docs\/release\/1\.0\.0\/REL-\d{8}-report\.md$/);
    const md = read(dir, first.file);
    for (const part of ['# Release check: version 1.0.0', '⛔ Not ready: fix 2 problems first', '| 🔴 Must fix |', '## ✅ Next steps']) assert.ok(md.includes(part), part);
    const again = run();
    assert.deepEqual([again.status, again.kind], ['choice_needed', 'existing_report']);
    assert.equal(again.options[1].arguments, 'report --replace');

    tick(dir, first.file, 'Addresses of a development computer');
    tick(dir, first.file, 'Data safety form');
    tick(dir, first.file, 'Version 1.0.0+1');
    fs.rmSync(path.join(dir, 'lib/cert.dart'));
    write(dir, 'pubspec.yaml', read(dir, 'pubspec.yaml').replace('1.0.0+1', '1.0.0+2'));
    const second = run('--new-version');
    assert.notEqual(second.file, first.file);
    assert.ok(read(dir, first.file).includes('[x]'), 'the old report is not touched');
    assert.deepEqual(second.since.fixed, ['Flutter: Server certificates may not be checked']);
    assert.deepEqual(second.since.found_again, ['Flutter: Addresses of a development computer'], 'a ticked problem that is still there is open again');
    assert.deepEqual(second.since.changed, ['Flutter: Version 1.0.0+2'], 'another build has to be confirmed again');
    assert.equal(second.since.kept, 1);
    assert.match(read(dir, second.file), /- \[x\] \*\*Android: Data safety form/);

    write(dir, 'pubspec.yaml', read(dir, 'pubspec.yaml').replace('1.0.0+2', '1.1.0+3'));
    const next = run();
    assert.match(next.file, /\/1\.1\.0\//);
    assert.equal(next.since, null);
    assert.ok(!read(dir, next.file).includes('[x]'), 'a new version starts with empty boxes');
  } finally {
    cleanup(dir);
  }
});

test('test changes: only the files of the branch, read without checking it out, with progress', async () => {
  const dir = tempProject(FLUTTER_EXAMPLE, { branch: 'main' });
  const usecase = (n) => `class ${n} {\n  Future<void> call(String id) async {}\n}\n`;
  const run = async (target, prRunner, flags = {}) => testCommand({ projectRoot: dir, registry: await loadRegistry(), op: new Operation('test', []), operation: 'changes', params: { target }, flags: { 'new-version': true, ...flags }, prRunner });
  try {
    git(dir, 'checkout', '-q', '-b', 'dev');
    git(dir, 'checkout', '-q', '-b', 'feature/login');
    write(dir, 'lib/features/login/domain/usecases/login_usecase.dart', usecase('LoginUseCase'));
    write(dir, 'lib/features/login/domain/usecases/logout_usecase.dart', usecase('LogoutUseCase'));
    commitAll(dir, 'login');
    const sha = (ref) => git(dir, 'rev-parse', ref).trim();
    const pr = { number: 4, title: 'Login', url: 'https://example.invalid/pull/4', state: 'OPEN', baseRefName: 'dev', headRefName: 'feature/login', baseRefOid: sha('dev'), headRefOid: sha('feature/login'), updatedAt: '2026-01-01', changedFiles: 2, isCrossRepository: false, files: [] };
    git(dir, 'checkout', '-q', 'main');
    const gh = (args) => JSON.stringify(args[1] === 'list' ? [pr] : pr);
    const first = await run('', gh);
    assert.deepEqual(first.without_tests.map((c) => c.name).sort(), ['LoginUseCase', 'LogoutUseCase']);
    assert.match(first.file, /^docs\/tests\/pr-4\/TEST-\d{8}-report\.md$/);
    assert.match(read(dir, first.file), /# Missing tests: pull request #4, `feature\/login` → `dev`/);
    assert.equal(git(dir, 'branch', '--show-current').trim(), 'main');
    assert.equal(git(dir, 'status', '--porcelain', '--', 'lib', 'test').trim(), '', 'no file of the project changed');

    tick(dir, first.file, 'LogoutUseCase');
    git(dir, 'stash', '-q', '-u');
    git(dir, 'checkout', '-q', 'feature/login');
    write(dir, 'test/login_test.dart', 'void main() { LoginUseCase().call("1"); }\n');
    commitAll(dir, 'test');
    git(dir, 'checkout', '-q', 'main');
    git(dir, 'stash', 'pop', '-q');
    pr.headRefOid = sha('feature/login');
    const second = await run('pr 4', gh);
    assert.deepEqual([second.since.solved, second.since.found_again], [['LoginUseCase'], ['LogoutUseCase']]);
    assert.match(read(dir, second.file), /\*\*1 of 2 classes and screens named in a test\*\*/);

    const two = (args) => JSON.stringify(args[1] === 'list' ? [pr, { ...pr, number: 5 }] : pr);
    await assert.rejects(run('', two), (e) => e.choice.options[0].arguments === 'changes pr 4' && /missing tests of\?$/.test(e.choice.message));
    await assert.rejects(run('file lib/main.dart', gh), /not a pull request or branch/);
  } finally {
    cleanup(dir);
  }
});

test('api: a report for people with screens, questions and steps, in a folder for what was compared', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['api', 'openapi']);
    const doc = JSON.parse(read(dir, 'docs/api/openapi.json'));
    write(dir, 'v1.json', JSON.stringify(doc));
    doc.info.version = '2.0.0';
    delete doc.paths['/api/v1/customers'];
    doc.paths['/api/v1/new'] = { get: { responses: { 200: { description: 'ok' } } } };
    write(dir, 'v2.json', JSON.stringify(doc));
    cli(dir, ['api', 'import', 'v1.json', '--as', 'baseline']);
    cli(dir, ['api', 'import', 'v2.json', '--as', 'new_version']);
    const r = cli(dir, ['api', 'breaking'], ask);
    assert.equal(r.code, 0, r.stdout);
    assert.match(r.json.reports.human, /^\.seneed\/reports\/api\/baseline-to-latest\/API-BREAKING-\d{8}-report\.md$/);
    const md = read(dir, r.json.reports.human);
    for (const part of ['⛔ 1 endpoint will break the app', 'GET /api/v1/customers', 'customer_list_page.dart', '**Update the app**']) assert.ok(md.includes(part), `${part}\n${md}`);
    assert.match(read(dir, r.json.reports.markdown), /^# Breaking change analysis/, 'the technical report stays');
    assert.equal(cli(dir, ['api', 'breaking'], ask).json.kind, 'existing_report');
    assert.equal(cli(dir, ['api', 'impact'], ask).json.status, 'completed', 'another kind of report is another file');
    const log = cli(dir, ['api', 'changelog'], ask).json;
    assert.match(log.files[0], /^docs\/api\/changelog\/baseline-to-latest\/API-CHANGES-\d{8}\.md$/);
    assert.equal(cli(dir, ['api', 'changelog', '--replace'], ask).json.files[0], log.files[0]);
  } finally {
    cleanup(dir);
  }
});

test('upgrade: a summary, and the plan can be written again without losing ticks or notes', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  const run = (...flags) => cli(dir, ['upgrade', 'plan', 'flutter', '3.50', ...flags]);
  try {
    const first = run().json;
    const md = read(dir, first.file);
    for (const part of ['## Summary', '| From | To | Size | Risk |', '### To decide before you start', '**Progress:** 0 of']) assert.ok(md.includes(part), part);
    write(dir, first.file, md.replace(/### 1\.[\s\S]*?### 2\./, (x) => x.replaceAll('- [ ]', '- [x]')));
    const second = run().json;
    assert.equal(second.progress.tasks_done, 1, JSON.stringify(second));
    assert.equal(second.progress.reopened, 0);
    assert.match(read(dir, second.file), /\| 1 \| Prepare the tools and libraries \|.*✅ \|/);
    assert.equal(run().code, 0, 'a third time too');
    write(dir, first.file, `${read(dir, first.file)}\nMy own note\n`);
    assert.equal(run().json.code, 'E_EXISTS', 'other edits are never replaced without a yes');
    assert.match(read(dir, first.file), /My own note/);
    assert.equal(run('--overwrite').json.progress.tasks_done, 1);
  } finally {
    cleanup(dir);
  }
});

test('plan: one page for the person who approves, and ticks of the final plan stay', () => {
  const item = (id, text, source = 'user', ref) => ({ id, text, source, ...(ref ? { ref } : {}) });
  const topics = Object.fromEntries(Object.keys(TOPICS).map((id) => [id, { status: 'answered', items: [item(`${TOPICS[id].prefix}-1`, `About ${id}`)] }]));
  topics.rules.items.push(item('BR-2', 'Only while pending', 'code', 'lib/order.dart'));
  topics.quality = { status: 'not_applicable', items: [] };
  const plan = { id: 'x', feature: 'Cancel order', version: 2, topics, questions: [], files: [], change_requests: [{ version: 1, text: 'Reason is optional' }], approval: { by: 'Sara', at: '2026-01-01T00:00:00Z' } };
  const details = detailsMarkdown(plan, TOPICS);
  for (const part of ['## Summary for the person who approves', '- About goal', '**Please check these first.**', '- **BR-2** Only while pending', '**Marked as not needed:** Security', '- Reason is optional']) assert.ok(details.includes(part), part);
  assert.ok(details.indexOf('## Summary') < details.indexOf('## Goal'));
  const task = { id: 't1', title: 'Add the button', description: 'd', files: [{ path: 'a.dart', action: 'create' }], done_when: ['It works', 'It looks right'], covers: ['AC-1'] };
  plan.tasks = { items: [task], risks: ['Backend is late'], warnings: [] };
  const first = planMarkdown(plan, TOPICS);
  assert.match(first, /\| 1 \| 1 to create \| 1 \| 1 \|/);
  task.done_when = ['It works', 'It looks right in dark mode'];
  const second = planMarkdown(plan, TOPICS, first.replaceAll('- [ ]', '- [x]'));
  assert.match(second, /- \[x\] It works </);
  assert.match(second, /- \[ \] It looks right in dark mode </, 'a changed point is open again');
});
