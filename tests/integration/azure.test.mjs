// Azure DevOps: pull requests with and without the Azure CLI, and the step of the pipeline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { FIXTURES, REPO_ROOT, tempProject, cleanup, read, write, commitAll, git } from '../helpers.mjs';
import { azureRepository, isAzureUrl } from '../../plugins/seneed/core/git/azure.mjs';
import { loadRegistry } from '../../plugins/seneed/core/registry/registry.mjs';
import { route } from '../../plugins/seneed/core/registry/commands.mjs';
import { Operation } from '../../plugins/seneed/core/execution/operation.mjs';
import { runReview } from '../../plugins/seneed/modules/review/engine.mjs';

const sha = (dir, ref) => git(dir, 'rev-parse', ref).trim();

/** A project whose origin looks like Azure Repos. The source branch exists only there, as the test merge of pull request 242. */
function azureProject() {
  const dir = tempProject(path.join(FIXTURES, 'ios_modern'));
  const home = fs.mkdtempSync(path.join(path.dirname(dir), 'seneed-azure-'));
  const server = path.join(home, 'dev.azure.com', 'org', 'proj', '_git', 'My App').replace(/\\/g, '/');
  git(dir, 'init', '-q', '--bare', server);
  git(dir, 'remote', 'add', 'origin', server);
  git(dir, 'push', '-q', 'origin', 'develop');
  git(dir, 'checkout', '-q', '-b', 'feature/login');
  write(dir, 'Store/Login.swift', 'struct Login {\n    let url = URL(string: base)!\n}\n');
  commitAll(dir, 'login');
  const head = sha(dir, 'HEAD');
  git(dir, 'checkout', '-q', 'develop');
  write(dir, 'Store/Later.swift', 'struct Later {}\n');
  commitAll(dir, 'develop goes on');
  const base = sha(dir, 'HEAD');
  git(dir, 'push', '-q', 'origin', 'develop');
  git(dir, 'checkout', '-q', '--detach');
  git(dir, 'merge', '-q', '--no-ff', '-m', 'test merge', 'feature/login');
  git(dir, 'push', '-q', 'origin', 'HEAD:refs/pull/242/merge');
  git(dir, 'checkout', '-q', 'develop');
  return { dir, home, server, head, base };
}
const answer = ({ head, base }, over = {}) => ({
  pullRequestId: 242, title: 'Login', status: 'active', sourceRefName: 'refs/heads/feature/login', targetRefName: 'refs/heads/develop', isDraft: false, creationDate: '2026-12-01T00:00:00Z',
  lastMergeSourceCommit: { commitId: head }, lastMergeTargetCommit: { commitId: base }, repository: { name: 'My App', webUrl: 'https://dev.azure.com/org/proj/_git/My%20App' }, ...over,
});
const review = async (dir, args, prRunner) => runReview({ projectRoot: dir, registry: await loadRegistry(), route: { ...route('review', args), flags: { 'deterministic-only': true, 'new-version': true } }, op: new Operation('review', []), prRunner });
const changed = (r) => r.changes.map((c) => c.path);

test('Azure addresses and pull request links are recognised', () => {
  for (const u of ['https://org@dev.azure.com/org/proj/_git/My%20App', 'git@ssh.dev.azure.com:v3/org/proj/My%20App', 'https://org.visualstudio.com/proj/_git/My%20App', 'https://tfs.example.com/Default/proj/_git/My%20App']) {
    assert.ok(isAzureUrl(u), u);
    assert.equal(azureRepository(u), 'my app', u);
  }
  assert.ok(!isAzureUrl('https://github.com/org/app.git'));
  assert.equal(route('review', 'https://dev.azure.com/org/proj/_git/My%20App/pullrequest/242').params.number, 242);
});

test('az: the pull request by number, with its real target, and found by itself', async () => {
  const p = azureProject();
  try {
    const calls = [];
    const az = (list, show = list[0]) => (args) => (calls.push(args), JSON.stringify(args[2] === 'list' ? list : show));
    const { report } = await review(p.dir, 'pr 242', az([answer(p)]));
    assert.deepEqual(calls[0].slice(0, 5), ['repos', 'pr', 'show', '--id', '242']);
    assert.deepEqual(changed(report), ['Store/Login.swift'], 'nothing that is only in develop');
    assert.deepEqual([report.scope_details.pr.head_ref, report.scope_details.pr.base_ref, report.scope_details.pr.url], ['feature/login', 'develop', 'https://dev.azure.com/org/proj/_git/My%20App/pullrequest/242']);
    assert.ok(report.findings.some((f) => f.rule_id === 'IOS-SAFETY-001'));
    assert.ok(!report.limitations.some((l) => /GitHub/.test(l)), report.limitations.join('\n'));

    const other = answer(p, { pullRequestId: 7, repository: { name: 'Other' } });
    const found = await review(p.dir, '', az([other, answer(p)], answer(p)));
    assert.equal(found.report.scope_details.pr.number, 242, 'pull requests of other repositories are not offered');
  } finally {
    cleanup(p.dir);
    cleanup(p.home);
  }
});

test('without az: the exact commits come from the test merge, and a clear message when there is none', async () => {
  const p = azureProject();
  try {
    const none = () => {
      throw Object.assign(new Error('spawn az ENOENT'), { code: 'ENOENT' });
    };
    // A fresh copy, where the source branch was never fetched.
    const copy = path.join(p.home, 'copy');
    git(p.home, 'clone', '-q', '-b', 'develop', p.server, copy);
    const { report } = await review(copy, 'pr 242', none);
    assert.deepEqual(changed(report), ['Store/Login.swift']);
    assert.deepEqual([report.revisions.base, report.revisions.head], [p.base, p.head]);
    assert.equal(report.scope_details.pr.base_ref, 'develop');
    assert.match(report.limitations.join('\n'), /the Azure CLI is not installed\)\. Its commits are exact/);
    assert.match(report.limitations.join('\n'), /The target is develop: that branch points to the compared commit/);

    // The name comes from the compared commit, not from the closest branch.
    git(p.dir, 'push', '-q', '-f', 'origin', `${p.base}:refs/heads/release/9.0`, `${p.head}:refs/heads/develop`);
    assert.equal((await review(copy, 'pr 242', none)).report.scope_details.pr.base_ref, 'release/9.0');
    git(p.dir, 'push', '-q', 'origin', `${p.base}:refs/heads/stage`);
    const two = (await review(copy, 'pr 242', none)).report;
    assert.equal(two.scope_details.pr.base_ref, 'unknown target', 'two branches point to it');
    assert.match(two.limitations.join('\n'), /The name of the target is unknown/);
    assert.deepEqual(changed(two), ['Store/Login.swift'], 'the commits stay exact');
    assert.equal(git(copy, 'status', '--porcelain'), '');
    assert.equal(git(copy, 'branch', '--show-current').trim(), 'develop');
    await assert.rejects(review(copy, 'pr 99', none), /may have conflicts.*review branch <source> against <target>/s);
  } finally {
    cleanup(p.dir);
    cleanup(p.home);
  }
});

test('the pipeline step shows new problems, fails on serious ones, and runs no commands from a pull request', () => {
  const p = azureProject();
  try {
    const copy = path.join(p.home, 'agent');
    git(p.home, 'clone', '-q', p.server, copy);
    git(copy, 'fetch', '-q', 'origin', 'refs/pull/242/merge');
    git(copy, 'checkout', '-q', '--detach', 'FETCH_HEAD');
    const step = (env = {}) => spawnSync(process.execPath, [path.join(REPO_ROOT, 'integrations/azure-devops/review.mjs')], { cwd: copy, encoding: 'utf8', env: { ...process.env, BUILD_SOURCESDIRECTORY: copy, SYSTEM_PULLREQUEST_TARGETBRANCH: 'refs/heads/develop', SENEED_FAIL_ON: 'high', ...env } });
    const ok = step();
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /##vso\[task\.logissue type=warning;sourcepath=Store\/Login\.swift;linenumber=2;\]medium: /);
    assert.ok(!ok.stdout.includes('Later.swift'));
    const summary = ok.stdout.match(/##vso\[task\.uploadsummary\](.+)/)[1].trim();
    assert.match(fs.readFileSync(summary, 'utf8'), /^# Code review/);
    assert.equal(step({ SENEED_FAIL_ON: 'medium' }).status, 1);

    const none = step({ SYSTEM_PULLREQUEST_TARGETBRANCH: '$(System.PullRequest.TargetBranch)' });
    assert.equal(none.status, 1);
    assert.match(none.stdout, /not for a pull request/);
    const missing = step({ SYSTEM_PULLREQUEST_TARGETBRANCH: 'refs/heads/a]##vso[task.complete result=Succeeded;]' });
    assert.equal(missing.status, 1);
    assert.equal(missing.stdout.split('\n').filter((l) => /##vso\[(?!task\.logissue type=error;\])/.test(l.replace(/^##vso\[task\.logissue type=error;\]/, ''))).length, 0, missing.stdout);
  } finally {
    cleanup(p.dir);
    cleanup(p.home);
  }
});

test('the pipeline file names real inputs, and basic mode has search words for the iOS rules', () => {
  const yml = read(REPO_ROOT, 'integrations/azure-devops/seneed-pr-review.yml');
  const script = read(REPO_ROOT, 'integrations/azure-devops/review.mjs');
  for (const name of yml.match(/SENEED_(?!HOME|VERSION)\w+/g)) assert.ok(script.includes(`'${name}'`), name);
  const basic = read(REPO_ROOT, 'plugins/seneed/modules/basic/SENEED-BASIC.md');
  for (const word of ['`try!` · `as!`', '`var delegate`', '`URLCredential(trust:`', '`Thread.sleep`', 'pull/<number>/merge']) assert.ok(basic.includes(word), word);
});
