// Shared test helpers: temporary git repositories built from fixtures, and a CLI runner.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findReview, reportPaths } from '../plugins/seneed/modules/review/report-store.mjs';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PLUGIN_ROOT = path.join(REPO_ROOT, 'plugins', 'seneed');
export const CLI = path.join(PLUGIN_ROOT, 'scripts', 'seneed.mjs');
export const FLUTTER_EXAMPLE = path.join(REPO_ROOT, 'examples', 'flutter', 'orders_app');
export const FIXTURES = path.join(REPO_ROOT, 'tests', 'fixtures');

// The git settings of the person who runs the tests must not change a result: a build server has none.
process.env.GIT_CONFIG_GLOBAL = path.join(os.tmpdir(), 'seneed-test-no-gitconfig');
process.env.GIT_CONFIG_NOSYSTEM = '1';

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'Seneed Test',
  GIT_AUTHOR_EMAIL: 'test@example.invalid',
  GIT_COMMITTER_NAME: 'Seneed Test',
  GIT_COMMITTER_EMAIL: 'test@example.invalid',
};

export function git(cwd, ...args) {
  return execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=Seneed Test', '-c', 'user.email=test@example.invalid', ...args], { cwd, encoding: 'utf8', env: GIT_ENV, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** Copies a fixture into a fresh temp dir, optionally as a git repo with one commit on `branch`. */
export function tempProject(source, { gitInit = true, branch = 'develop' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seneed-test-'));
  if (source) fs.cpSync(source, dir, { recursive: true });
  if (gitInit) {
    git(dir, 'init', '-q', '-b', branch);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-q', '--allow-empty', '-m', 'initial');
  }
  return dir;
}

export function write(dir, rel, content) {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

export function read(dir, rel) {
  return fs.readFileSync(path.join(dir, rel), 'utf8');
}

export function commitAll(dir, message = 'change') {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message);
}

/** The last review that was written. */
export const latestReview = (dir) => JSON.parse(read(dir, reportPaths(findReview(dir)).json));

/** Runs the CLI with --json and returns { code, json, stdout, stderr }. As in CI, a second review never asks. */
export function cli(cwd, args, { env = {} } = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args, '--json'], { cwd, encoding: 'utf8', env: { ...process.env, CI: 'true', ...env } });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    /* not json */
  }
  return { code: r.status, json, stdout: r.stdout, stderr: r.stderr };
}

/** init + approve: a project with approved standards, committed. */
export function initApproved(dir) {
  const init = cli(dir, ['init']);
  if (init.code !== 0) throw new Error(`init failed: ${init.stdout} ${init.stderr}`);
  const ap = cli(dir, ['config', 'approve', '--by', 'Test Lead']);
  if (ap.code !== 0) throw new Error(`approve failed: ${ap.stdout}`);
  commitAll(dir, 'seneed init');
  return init.json;
}

export function rules(report) {
  return report.findings.map((f) => f.rule_id);
}

export function cleanup(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* Windows may hold handles briefly */
  }
}
