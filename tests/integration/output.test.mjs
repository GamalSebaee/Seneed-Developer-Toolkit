// Output must be complete before a program exits. slow-stdout.cjs imitates macOS on every system.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { tempProject, cli, git, initApproved, cleanup, FLUTTER_EXAMPLE, PLUGIN_ROOT, REPO_ROOT } from '../helpers.mjs';

const SLOW = { NODE_OPTIONS: `--require "${path.join(REPO_ROOT, 'tests', 'slow-stdout.cjs').replace(/\\/g, '/')}"` };

test('slow output: the command line prints everything, for results and errors', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    const init = cli(dir, ['init'], { env: SLOW });
    assert.equal(init.code, 0, init.stderr);
    assert.equal(init.json?.status, 'completed', init.stdout.slice(-200));
    const usage = cli(dir, ['config', 'nope'], { env: SLOW });
    assert.equal(usage.code, 1);
    assert.match(usage.json?.message, /Unsupported operation/);
    const failed = cli(dir, ['report', 'missing'], { env: SLOW });
    assert.equal(failed.code, 1);
    assert.match(failed.json?.message, /No report/);
  } finally {
    cleanup(dir);
  }
});

test('slow output: the MCP server answers before it exits', async () => {
  const p = spawn(process.execPath, [path.join(PLUGIN_ROOT, 'mcp', 'server.mjs')], { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, ...SLOW } });
  let out = '';
  p.stdout.setEncoding('utf8').on('data', (d) => (out += d));
  p.stdin.end(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'seneed_help', arguments: { project_root: REPO_ROOT } } })}\n`);
  await new Promise((resolve) => p.on('close', resolve));
  const answer = JSON.parse(out);
  assert.equal(answer.id, 1);
  assert.ok(!answer.result.isError, out.slice(0, 300));
  assert.match(out, /flutter/);
});

test('slow output: the GitHub Action prints its annotations and errors', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    initApproved(dir);
    git(dir, 'checkout', '-q', '-b', 'feature/x');
    const p = 'lib/features/orders/presentation/bloc/order_bloc.dart';
    fs.writeFileSync(path.join(dir, p), `import '../../data/datasources/order_remote_data_source.dart';\n${fs.readFileSync(path.join(dir, p), 'utf8')}`);
    git(dir, 'commit', '-q', '-am', 'violation');
    const run = (base) => spawnSync(process.execPath, [path.join(REPO_ROOT, 'integrations/github-actions/action.mjs')], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...SLOW, GITHUB_WORKSPACE: dir, GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '', SENEED_BASE: base } });
    const r = run('develop');
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stdout, /^::error file=lib/m);
    const bad = run('missing');
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /^::error title=Seneed::/m);
  } finally {
    cleanup(dir);
  }
});
