// Azure DevOps pull-request metadata through the Azure CLI (az). Read-only: this module never comments, votes,
// completes or changes a pull request. It returns the same shape as github.mjs.
import { execFileSync } from 'node:child_process';
import { GitHubError } from './github.mjs';
import { remoteUrl, revParse, runGit } from './git.mjs';

/** Azure DevOps Services, its older address, and Azure DevOps Server (".../_git/<repository>"). */
export const isAzureUrl = (url) => /\bdev\.azure\.com\b|\.visualstudio\.com\b|\/_git\//i.test(url ?? '');
export const isAzure = (cwd, remote = 'origin') => isAzureUrl(remoteUrl(cwd, remote));

/** https://dev.azure.com/org/project/_git/My%20repo and git@ssh.dev.azure.com:v3/org/project/My%20repo -> "my repo" */
export function azureRepository(url) {
  const name = String(url ?? '').replace(/[?#].*$/, '').match(/(?:\/_git\/|:v3\/[^/]+\/[^/]+\/)([^/]+)\/?$/i)?.[1];
  try {
    return name ? decodeURIComponent(name).toLowerCase() : null;
  } catch {
    return name.toLowerCase();
  }
}

const INSTALL = 'Install it from https://aka.ms/azure-cli, then run "az extension add --name azure-devops" and "az login"';

function azRunner(cwd, timeout = 60000) {
  // On Windows az is a .cmd file, which only cmd.exe can start. Every argument is a fixed word or a number: no text
  // from the developer or from the pull request reaches this command line.
  const [command, first] = process.platform === 'win32' ? [process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'az']] : ['az', []];
  return (args) => execFileSync(command, [...first, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout, env: { ...process.env, AZURE_EXTENSION_USE_DYNAMIC_INSTALL: 'no' } });
}

function ask(cwd, args, runner) {
  let out;
  try {
    out = (runner ?? azRunner(cwd))([...args, '--detect', 'true', '--only-show-errors', '--output', 'json']);
  } catch (e) {
    const said = String(e.stderr || e.message).trim();
    if (e.code === 'ENOENT' || /not recognized|not found.*\baz\b|\baz\b.*not found/i.test(said)) throw new GitHubError('the Azure CLI is not installed');
    throw new GitHubError(said.split('\n')[0]);
  }
  try {
    return JSON.parse(out);
  } catch {
    throw new GitHubError('the Azure CLI gave an answer that is not JSON');
  }
}

const branch = (ref) => String(ref ?? '').replace(/^refs\/heads\//, '');

/** Open pull requests of this repository, the newest first. Throws when they cannot be read. */
export function listAzurePullRequests(cwd, { runner, remote = 'origin' } = {}) {
  const repository = azureRepository(remoteUrl(cwd, remote));
  return ask(cwd, ['repos', 'pr', 'list', '--status', 'active', '--top', '50'], runner)
    .filter((p) => !repository || !p.repository?.name || p.repository.name.toLowerCase() === repository)
    .map((p) => ({
      number: p.pullRequestId,
      title: p.title,
      base_ref: branch(p.targetRefName),
      head_ref: branch(p.sourceRefName),
      head_sha: p.lastMergeSourceCommit?.commitId ?? null,
      updated_at: p.creationDate ?? null,
      is_cross_repository: Boolean(p.forkSource),
      is_draft: Boolean(p.isDraft),
    }))
    .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
}

export function fetchAzurePullRequest(cwd, number, { runner, remote = 'origin' } = {}) {
  const pr = ask(cwd, ['repos', 'pr', 'show', '--id', String(Number(number))], runner);
  const url = remoteUrl(cwd, remote);
  const here = azureRepository(url);
  // Numbers are shared by all repositories of an organization.
  if (here && pr.repository?.name && pr.repository.name.toLowerCase() !== here) throw new GitHubError(`pull request ${number} belongs to the repository ${pr.repository.name}, not to this one`);
  const base = pr.lastMergeTargetCommit?.commitId;
  const head = pr.lastMergeSourceCommit?.commitId;
  if (!base || !head) throw new GitHubError(`Azure DevOps has not prepared the commits of pull request ${number} yet`);
  return {
    number: pr.pullRequestId,
    title: pr.title,
    url: pr.repository?.webUrl ? `${pr.repository.webUrl}/pullrequest/${pr.pullRequestId}` : null,
    state: pr.status,
    base_ref: branch(pr.targetRefName),
    head_ref: branch(pr.sourceRefName),
    base_sha: base,
    head_sha: head,
    changed_files: null,
    is_cross_repository: Boolean(pr.forkSource),
    files: null,
  };
}

/** Azure publishes the test merge of a pull request: its parents are the target and the source. */
export const azureMergeRef = (number) => `pull/${number}/merge`;

/**
 * The commits of a pull request without the Azure CLI. Fetching changes neither branches nor files.
 * Returns { base_sha, head_sha } or null, for example when the pull request has conflicts.
 */
export function azureCommitsByRef(cwd, number, remote = 'origin') {
  if (runGit(cwd, ['fetch', '--no-tags', '--quiet', remote, azureMergeRef(number)], { allowFail: true }) === null) return null;
  const [base, head] = [revParse(cwd, 'FETCH_HEAD^1'), revParse(cwd, 'FETCH_HEAD^2')];
  return base && head ? { base_sha: base, head_sha: head } : null;
}

/**
 * The branch that points to this commit, or null when there is none or it could be several. The server is asked first: the
 * branches of a local copy are only as new as the last fetch.
 */
export function branchAt(cwd, sha, remote, isBase) {
  const names = (args, prefix) => (runGit(cwd, args, { allowFail: true }) ?? '').split('\n').filter((l) => l.startsWith(sha)).map((l) => l.split(/\s/)[1]).filter((r) => r?.startsWith(prefix)).map((r) => r.slice(prefix.length)).filter((n) => n !== 'HEAD');
  const live = names(['ls-remote', '--heads', remote], 'refs/heads/');
  const all = live.length ? live : names(['for-each-ref', '--format=%(objectname) %(refname)', `refs/remotes/${remote}`], `refs/remotes/${remote}/`);
  // A new branch without commits of its own also points here. Changes go into a base branch.
  const bases = all.filter(isBase);
  const found = bases.length ? bases : all;
  return found.length === 1 ? found[0] : null;
}

export const AZURE_HINT = `With the Azure CLI (az), Seneed finds the pull request and its real target. ${INSTALL}.`;
