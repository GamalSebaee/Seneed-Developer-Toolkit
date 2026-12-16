// GitHub pull-request metadata through the GitHub CLI (gh). Read-only:
// this module never comments, approves, requests changes or merges.
import { execFileSync } from 'node:child_process';
import { runGit, revParse } from './git.mjs';

export class GitHubError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GitHubError';
    this.code = 'E_GITHUB';
  }
}

export function isGhAvailable() {
  try {
    execFileSync('gh', ['--version'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

const PR_FIELDS = 'number,title,url,state,baseRefName,headRefName,baseRefOid,headRefOid,changedFiles,additions,deletions,isCrossRepository,files';

function ghRunner(cwd, timeout) {
  return (args) =>
    execFileSync('gh', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout, env: { ...process.env, GH_PROMPT_DISABLED: '1' } });
}

const LIST_FIELDS = 'number,title,baseRefName,headRefName,headRefOid,updatedAt,isCrossRepository,isDraft';

/** Open pull requests, the last updated first. Throws GitHubError when they cannot be read. */
export function listOpenPullRequests(cwd, { runner } = {}) {
  if (!runner && !isGhAvailable()) throw new GitHubError('the GitHub CLI is not installed');
  let prs;
  try {
    prs = JSON.parse((runner ?? ghRunner(cwd, 20000))(['pr', 'list', '--state', 'open', '--limit', '50', '--json', LIST_FIELDS]));
  } catch (e) {
    throw new GitHubError(String(e.stderr || e.message).trim());
  }
  return prs
    .map((p) => ({ number: p.number, title: p.title, base_ref: p.baseRefName, head_ref: p.headRefName, head_sha: p.headRefOid, updated_at: p.updatedAt ?? null, is_cross_repository: Boolean(p.isCrossRepository), is_draft: Boolean(p.isDraft) }))
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
}

/** Retrieves PR metadata. `runner` is injectable for tests. */
export function fetchPullRequest(cwd, number, { runner } = {}) {
  const run = runner ?? ghRunner(cwd);
  if (!runner && !isGhAvailable()) {
    throw new GitHubError('GitHub CLI (gh) is not installed or not on PATH. Install it from https://cli.github.com and run `gh auth login`, or review the branch with /seneed:review branch <base>.');
  }
  let out;
  try {
    out = run(['pr', 'view', String(number), '--json', PR_FIELDS]);
  } catch (e) {
    const msg = String(e.stderr ?? e.message).trim();
    throw new GitHubError(`Could not read pull request #${number}: ${msg}`);
  }
  const pr = JSON.parse(out);
  return {
    number: pr.number,
    title: pr.title,
    url: pr.url,
    state: pr.state,
    base_ref: pr.baseRefName,
    head_ref: pr.headRefName,
    base_sha: pr.baseRefOid,
    head_sha: pr.headRefOid,
    changed_files: pr.changedFiles,
    is_cross_repository: pr.isCrossRepository,
    files: (pr.files ?? []).map((f) => f.path),
  };
}

/**
 * Makes sure the PR's base and head commits exist locally. Fetching only adds
 * objects and updates FETCH_HEAD: it does not touch branches or the working tree.
 */
export function ensureCommits(cwd, pr, remote = 'origin') {
  const fetched = [];
  if (!revParse(cwd, pr.head_sha)) {
    // GitHub has the source as "head". Azure DevOps has only the test merge, or the branch itself when there are conflicts.
    const refs = pr.files === null ? [`pull/${pr.number}/merge`, `refs/heads/${pr.head_ref}`] : [`pull/${pr.number}/head`];
    for (const ref of refs) {
      if (runGit(cwd, ['fetch', '--no-tags', '--quiet', remote, ref], { allowFail: refs.length > 1 }) !== null) fetched.push(ref);
      if (revParse(cwd, pr.head_sha)) break;
    }
  }
  if (!revParse(cwd, pr.base_sha)) {
    runGit(cwd, ['fetch', '--no-tags', '--quiet', remote, pr.base_ref]);
    fetched.push(pr.base_ref);
  }
  const missing = [pr.head_sha, pr.base_sha].filter((s) => !revParse(cwd, s));
  return { fetched, missing };
}
