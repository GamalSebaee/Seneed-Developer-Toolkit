// Baseline, SARIF and annotations, pre-commit hook, reusable GitHub Action.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempProject, cli, read, write, git, commitAll, initApproved, cleanup, FLUTTER_EXAMPLE, REPO_ROOT } from '../helpers.mjs';
import { validate } from '../../plugins/seneed/core/validation/schemas.mjs';
import { applyBaseline, buildBaseline } from '../../plugins/seneed/modules/review/baseline.mjs';
import { toAnnotations } from '../../plugins/seneed/modules/review/formats.mjs';

const BASELINE = '.seneed/review-baseline.json';
const BLOC = 'lib/features/orders/presentation/bloc/order_bloc.dart';
const BAD_IMPORT = "import '../../data/datasources/order_remote_data_source.dart';";
const SECRET = `const apiKey = 'sk_live_${'4eC39HqLyjWDarjtT1zdp7dc'}';\n`;
const latest = (dir) => JSON.parse(read(dir, '.seneed/reports/reviews/latest.json'));
const arch = (json) => json.findings.filter((f) => f.rule === 'FLUTTER-ARCH-001');
const addBadImport = (dir, p = BLOC) => write(dir, p, `${BAD_IMPORT}\n${read(dir, p)}`);

test('baseline: hides known issues, shows new ones, survives moved lines', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    addBadImport(dir);
    initApproved(dir);
    assert.equal(arch(cli(dir, ['review', 'all', '--deterministic-only']).json).length, 1);

    const b = cli(dir, ['config', 'baseline']);
    assert.equal(b.code, 0, b.stdout);
    assert.ok(b.json.recorded >= 1);
    assert.ok(validate('reviewBaseline', JSON.parse(read(dir, BASELINE))).valid);
    commitAll(dir, 'baseline');

    write(dir, BLOC, `// moved down\n\n${read(dir, BLOC)}`);
    const all = cli(dir, ['review', 'all', '--deterministic-only', '--fail-on', 'high']);
    assert.equal(arch(all.json).length, 0, all.stdout);
    assert.equal(all.code, 0);
    assert.equal(all.json.summary.baselined, b.json.recorded);
    assert.ok(all.json.limitations.some((l) => l.includes('--no-baseline')), 'hiding is always disclosed');
    assert.ok(validate('report', latest(dir)).valid, validate('report', latest(dir)).errors.join('\n'));
    assert.equal(arch(cli(dir, ['review', 'all', '--deterministic-only', '--no-baseline']).json).length, 1);

    addBadImport(dir, 'lib/features/orders/presentation/pages/order_list_page.dart');
    const added = cli(dir, ['review', 'all', '--deterministic-only', '--fail-on', 'high']);
    assert.equal(arch(added.json).length, 1);
    assert.match(arch(added.json)[0].location, /order_list_page/);
    assert.equal(added.code, 3);

    assert.equal(cli(dir, ['config', 'baseline']).code, 1, 'an existing baseline is not replaced silently');
    assert.equal(cli(dir, ['config', 'baseline', '--force']).code, 0);
    assert.equal(arch(cli(dir, ['review', 'all', '--deterministic-only']).json).length, 0);
  } finally {
    cleanup(dir);
  }
});

test('baseline: secrets are never hidden', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    write(dir, 'lib/core/network/keys.dart', SECRET);
    initApproved(dir);
    const b = cli(dir, ['config', 'baseline']);
    assert.ok(b.json.not_baselined_findings.some((f) => f.rule === 'COMMON-SEC-001'), b.stdout);
    assert.ok(!read(dir, BASELINE).includes('COMMON-SEC-001'));
    assert.ok(!read(dir, BASELINE).includes('4eC39'));
    assert.ok(cli(dir, ['review', 'all', '--deterministic-only']).json.findings.some((f) => f.rule === 'COMMON-SEC-001'));
  } finally {
    cleanup(dir);
  }
});

test('baseline: a branch cannot hide its own findings by editing the baseline', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    initApproved(dir);
    git(dir, 'checkout', '-q', '-b', 'feature/x');
    addBadImport(dir);
    assert.equal(cli(dir, ['config', 'baseline']).code, 0);
    commitAll(dir, 'violation and baseline');
    const r = cli(dir, ['review', 'branch', 'develop', '--deterministic-only', '--fail-on', 'high']);
    assert.equal(arch(r.json).length, 1);
    assert.equal(r.code, 3);
    assert.ok(r.json.standards_changes.some((c) => c.file === BASELINE), 'the edit is reported');
  } finally {
    cleanup(dir);
  }
});

test('baseline: an invalid file is reported and hides nothing', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    addBadImport(dir);
    initApproved(dir);
    write(dir, BASELINE, '{ broken');
    const r = cli(dir, ['review', 'all', '--deterministic-only']);
    assert.equal(arch(r.json).length, 1);
    assert.ok(r.json.limitations.some((l) => l.includes('not valid JSON')));
  } finally {
    cleanup(dir);
  }
});

test('baseline matching: counts, introduced findings and mandatory rules', () => {
  const f = (over = {}) => ({ rule_id: 'R-1', category: 'naming', source: 'deterministic', file: 'a', title: 't', evidence: 'x  y', introduced_by_change: null, ...over });
  const no = () => false;
  const { doc } = buildBaseline([f(), f({ line: 9 })], no);
  assert.equal(doc.findings[0].count, 2);
  assert.equal(applyBaseline([f(), f(), f()], doc.findings, no).kept.length, 1, 'a third copy is new');
  assert.equal(applyBaseline([f({ evidence: 'x y' })], doc.findings, no).kept.length, 0, 'whitespace does not matter');
  assert.equal(applyBaseline([f({ introduced_by_change: true })], doc.findings, no).kept.length, 1);
  assert.equal(applyBaseline([f()], doc.findings, () => true).kept.length, 1, 'mandatory rules stay visible');
  assert.equal(buildBaseline([f({ source: 'ai' })], no).excluded.length, 1);
});

test('severity options are validated: a typo cannot disable a CI gate', () => {
  for (const a of [['--fail-on', 'hihg'], ['--fail-on'], ['--min-severity', 'nope']]) {
    const r = cli(REPO_ROOT, ['route', 'review', ...a]);
    assert.equal(r.code, 1, a.join(' '));
    assert.match(r.json.message, /must be one of/);
  }
});

test('report formats: SARIF and annotations use repository paths and leave out pre-existing findings', () => {
  const dir = tempProject(null);
  try {
    const app = path.join(dir, 'apps', 'my app');
    fs.cpSync(FLUTTER_EXAMPLE, app, { recursive: true });
    commitAll(dir, 'app');
    initApproved(app);
    write(app, 'lib/core/network/keys.dart', SECRET);
    addBadImport(app);
    assert.equal(cli(app, ['review', '--deterministic-only']).code, 0);

    const out = cli(app, ['report', 'latest', '--format', 'sarif', '--output', 'out/r.sarif']);
    assert.equal(out.code, 0, out.stdout + out.stderr);
    const sarif = JSON.parse(read(app, 'out/r.sarif'));
    const run = sarif.runs[0];
    assert.equal(sarif.version, '2.1.0');
    const hit = run.results.find((r) => r.ruleId === 'FLUTTER-ARCH-001');
    assert.equal(hit.locations[0].physicalLocation.artifactLocation.uri, `apps/my%20app/${BLOC}`);
    assert.equal(hit.locations[0].physicalLocation.region.startLine, 1);
    assert.equal(hit.level, 'error');
    for (const r of run.results) assert.equal(run.tool.driver.rules[r.ruleIndex].id, r.ruleId);
    const secretRule = run.tool.driver.rules.find((r) => r.id === 'COMMON-SEC-001');
    assert.ok(Number(secretRule.properties['security-severity']) >= 7);
    assert.ok(!JSON.stringify(sarif).includes('4eC39'), 'secrets are not exported');

    const notes = cli(app, ['report', '--format=annotations']).stdout;
    assert.match(notes, new RegExp(`^::error file=apps/my app/${BLOC},line=1`, 'm'));
    assert.ok(!notes.includes('4eC39'));
    assert.equal(cli(app, ['report', '--format', 'xml']).code, 1);
    assert.equal(cli(app, ['report', '../../x']).code, 1);
  } finally {
    cleanup(dir);
  }
});

test('annotations escape file names and titles, and skip pre-existing findings', () => {
  const f = { kind: 'defect', severity: 'high', title: 'bad\n::error::x', description: '100%\nnext', file: 'a,b:c\n::warning::z.dart', line: 2, introduced_by_change: true };
  const text = toAnnotations({ findings: [f, { ...f, introduced_by_change: false }] });
  assert.equal(text.split('\n').length, 1);
  assert.match(text, /^::error file=a%2Cb%3Ac%0A%3A%3Awarning%3A%3Az\.dart,line=2,title=/);
  assert.match(text, /::100%25%0Anext$/);
});

const commit = (cwd, ...args) => spawnSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', 'commit', '-m', 'x', ...args], { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(cwd, 'no-global-config') } });

test('pre-commit hook: blocks new violations, allows clean and partial commits, works in worktrees', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  const wt = `${dir}-wt`;
  try {
    initApproved(dir);
    const s = cli(dir, ['setup', 'hooks']);
    assert.equal(s.code, 0, s.stdout);
    assert.equal(s.json.written.length, 1, s.stdout);
    assert.ok(!fs.existsSync(path.join(dir, 'AGENTS.md')), 'hooks do not connect agents');
    assert.equal(cli(dir, ['setup', 'hooks']).json.unchanged.length, 1);

    addBadImport(dir);
    write(dir, 'README.md', 'clean\n');
    git(dir, 'add', '-A');
    const blocked = commit(dir);
    assert.equal(blocked.status, 1, blocked.stdout + blocked.stderr);
    assert.match(blocked.stdout + blocked.stderr, /FLUTTER|Forbidden dependency/);
    assert.match(blocked.stderr, /commit blocked/);

    // A partial commit uses a temporary index: only README.md is checked.
    const partial = commit(dir, 'README.md');
    assert.equal(partial.status, 0, partial.stdout + partial.stderr);
    assert.match(partial.stdout + partial.stderr, /Files reviewed 1\/1/);

    git(dir, 'worktree', 'add', '-q', '-b', 'wt', wt);
    addBadImport(wt);
    git(wt, 'add', '-A');
    assert.equal(commit(wt).status, 1, 'linked worktree');
    assert.equal(commit(dir, '--no-verify').status, 0);
  } finally {
    cleanup(wt);
    cleanup(dir);
  }
});

test('pre-commit hook: project in a subfolder', () => {
  const dir = tempProject(null);
  const wt = `${dir}-wt`;
  try {
    const app = path.join(dir, "apps/it's mobile");
    fs.cpSync(FLUTTER_EXAMPLE, app, { recursive: true });
    commitAll(dir, 'app');
    initApproved(app);
    assert.equal(cli(app, ['setup', 'hooks']).json.written.length, 1);
    addBadImport(app);
    const r = commit(app, '-a');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, /commit blocked/);
    git(dir, 'worktree', 'add', '-q', '-b', 'wt', wt);
    addBadImport(path.join(wt, "apps/it's mobile"));
    const w = commit(wt, '-a');
    assert.equal(w.status, 1, w.stdout + w.stderr);
  } finally {
    cleanup(wt);
    cleanup(dir);
  }
});

test('pre-commit hook: never replaces other hooks and never blocks when Seneed cannot run', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    const hook = path.join(dir, '.git', 'hooks', 'pre-commit');
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(hook, '#!/bin/sh\nexit 0\n');
    const own = cli(dir, ['setup', 'hooks', '--fail-on', 'critical']);
    assert.equal(own.json.status, 'manual');
    assert.match(own.json.manual[0].snippet, /review staged .*--fail-on critical/);
    assert.equal(fs.readFileSync(hook, 'utf8'), '#!/bin/sh\nexit 0\n');

    git(dir, 'config', 'core.hooksPath', '.husky');
    assert.equal(cli(dir, ['setup', 'hooks', '--force']).json.status, 'manual', 'a hook manager owns its folder');
    git(dir, 'config', '--unset', 'core.hooksPath');

    assert.equal(cli(dir, ['setup', 'hooks', '--force']).json.written.length, 1);
    fs.writeFileSync(hook, fs.readFileSync(hook, 'utf8').replace(/^run review staged/m, 'run review no-such-scope'));
    write(dir, 'x.txt', 'x');
    git(dir, 'add', '-A');
    const c = commit(dir);
    assert.equal(c.status, 0, c.stderr);
    assert.match(c.stderr, /could not run/);

    assert.equal(cli(dir, ['setup', 'hooks', '--fail-on', 'nope']).code, 1);
    assert.equal(cli(dir, ['setup', 'hooks', 'cursor']).code, 1);
  } finally {
    cleanup(dir);
  }
});

test('GitHub Action: annotations, summary, SARIF, outputs and exit code', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  const tmp = `${dir}-out`;
  try {
    initApproved(dir);
    git(dir, 'checkout', '-q', '-b', 'feature/x');
    addBadImport(dir);
    commitAll(dir, 'violation');
    fs.mkdirSync(tmp);
    const run = (env) => spawnSync(process.execPath, [path.join(REPO_ROOT, 'integrations/github-actions/action.mjs')], { cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_WORKSPACE: dir, GITHUB_OUTPUT: path.join(tmp, 'output'), GITHUB_STEP_SUMMARY: path.join(tmp, 'summary'), SENEED_BASE: 'develop', ...env } });

    const r = run({ SENEED_SARIF_FILE: 'seneed.sarif' });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const token = r.stdout.match(/^::stop-commands::(.+)$/m)[1];
    const resume = r.stdout.indexOf(`\n::${token}::`);
    const annotation = r.stdout.indexOf(`::error file=${BLOC}`);
    assert.ok(resume > 0 && annotation > resume, 'commands are enabled again before the annotations');
    assert.match(fs.readFileSync(path.join(tmp, 'summary'), 'utf8'), /# Seneed Review/);
    assert.match(fs.readFileSync(path.join(tmp, 'output'), 'utf8'), /^recommendation=changes_required$/m);
    assert.ok(JSON.parse(read(dir, 'seneed.sarif')).runs[0].results.length >= 1);

    assert.equal(run({ SENEED_FAIL_ON: 'none' }).status, 0);
    assert.ok(!run({ SENEED_ANNOTATIONS: 'false' }).stdout.includes('::error file='));
    const bad = run({ SENEED_BASE: 'missing' });
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /fetch-depth: 0/);
    assert.equal(run({ SENEED_FAIL_ON: 'hihg' }).status, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    cleanup(dir);
  }
});
