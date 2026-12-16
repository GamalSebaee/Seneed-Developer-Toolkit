// Finds what to review when the developer names nothing: an open pull request with its own target, or a branch
// with the closest base. The branch that is checked out never decides the base. Reads only: no checkout, no merge.
import { currentBranch, hasHead, remoteUrl, repoRoot, revParse, runGit } from './git.mjs';
import { listOpenPullRequests } from './github.mjs';
import { AZURE_HINT, isAzure, listAzurePullRequests } from './azure.mjs';

/** Branches that others are merged into. */
const BASE_NAME = /^(main|master|trunk|dev|develop|development|stage|staging|uat|qa|prod|production|release|releases?\/.+|support\/.+)$/i;
/** Names that are safe to put in a command the agent runs. Anything else is never suggested. */
const SAFE_NAME = /^[\p{L}\p{N}_][\p{L}\p{N}_./#@+-]*$/u;
const MAX_BASES = 25;
const MAX_BRANCHES = 30;
const MAX_OPTIONS = 10;

export const isBaseBranch = (name, configured) => Boolean(name) && (name === configured || BASE_NAME.test(name));

const count = (cwd, range) => Number(runGit(cwd, ['rev-list', '--count', range, '--'], { allowFail: true }) ?? NaN);

/** Local and fetched branches, the newest first: { name, ref, date }. */
function listBranches(cwd, remote) {
  const out = runGit(cwd, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)%09%(committerdate:relative)', 'refs/heads', `refs/remotes/${remote}`], { allowFail: true }) ?? '';
  return out
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      const [ref, date] = l.split('\t');
      return { ref, date, name: ref.startsWith('refs/heads/') ? ref.slice(11) : ref.slice(`refs/remotes/${remote}/`.length) };
    })
    .filter((b) => b.name !== 'HEAD');
}

/**
 * The base branch with the fewest commits between it and `head`. Git does not record where a branch started,
 * so this is a good guess, not a fact. When bases tie they give the same changes; the configured one is named.
 * Returns { name, ref, commits, same } or null.
 */
export function closestBase(cwd, head, { remote = 'origin', configured = null, exclude = null, branches = listBranches(cwd, remote) } = {}) {
  const best = new Map();
  for (const b of branches.filter((x) => x.name !== exclude && isBaseBranch(x.name, configured)).slice(0, MAX_BASES)) {
    const commits = count(cwd, `${b.ref}..${head}`);
    // Without a common commit there is nothing to compare.
    if (Number.isNaN(commits) || runGit(cwd, ['merge-base', b.ref, head], { allowFail: true }) === null) continue;
    if (!best.has(b.name) || commits < best.get(b.name).commits) best.set(b.name, { name: b.name, ref: b.ref, commits });
  }
  const sorted = [...best.values()].sort((a, b) => a.commits - b.commits || Number(b.name === configured) - Number(a.name === configured));
  if (!sorted.length) return null;
  return { ...sorted[0], same: sorted.slice(1).filter((b) => b.commits === sorted[0].commits).map((b) => b.name) };
}

/** Uncommitted files, without the ones Seneed writes itself. */
export function hasUncommittedWork(cwd) {
  return Boolean((runGit(cwd, ['status', '--porcelain', '--', '.', ':(exclude,glob)**/.seneed/**'], { allowFail: true }) ?? '').trim());
}

function unmergedBranches(cwd, { remote, configured, current }) {
  const branches = listBranches(cwd, remote);
  const seen = new Set();
  const out = [];
  for (const b of branches) {
    if (seen.has(b.name) || b.name === current || isBaseBranch(b.name, configured) || !SAFE_NAME.test(b.name)) continue;
    seen.add(b.name);
    if (seen.size > MAX_BRANCHES) break;
    const base = closestBase(cwd, b.ref, { remote, configured, branches });
    if (base?.commits && SAFE_NAME.test(base.name)) out.push({ ...b, base });
  }
  return out;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const sameNote = (base) => (base.same.length ? ` ${base.same.join(' and ')} would show the same changes.` : '');

const prOption = (pr) => ({ label: `Pull request #${pr.number}: ${pr.head_ref} → ${pr.base_ref}`, detail: [pr.title, pr.updated_at ? `updated ${pr.updated_at.slice(0, 10)}` : null, pr.is_draft ? 'draft' : null].filter(Boolean).join(' · '), arguments: `pr ${pr.number}` });
/** The newest copy of a branch: the server's when your local one is older. */
const argName = (branch, remote) => (branch.ref.startsWith('refs/remotes/') ? `${remote}/${branch.name}` : branch.name);
const branchOption = (remote) => (b) => ({ label: `${b.name} → ${b.base.name}`, detail: `${plural(b.base.commits, 'commit')}, the last one ${b.date}. The target was detected, not confirmed.`, arguments: `branch ${argName(b, remote)} against ${argName(b.base, remote)}` });

function choose(message, options, notes = []) {
  return { choice: { message, options: options.slice(0, MAX_OPTIONS), more: Math.max(0, options.length - MAX_OPTIONS), notes } };
}

/**
 * Returns { scope, detected: { reason, confirmed }, notes } to review, or { choice: { message, options } } when
 * several changes are equally possible and guessing could review the wrong one.
 */
export function detectReviewTarget(projectRoot, { config, prRunner } = {}) {
  const cwd = repoRoot(projectRoot);
  const local = (reason, notes = []) => ({ scope: { type: 'local' }, detected: { reason, confirmed: true }, notes });
  if (!cwd || !hasHead(cwd)) return local('There are no commits to compare yet.');
  const remote = config?.git?.remote ?? 'origin';
  const configured = config?.git?.base_branch ?? null;
  const current = currentBranch(cwd);
  const onBase = !current || isBaseBranch(current, configured);
  const here = current ? `You are on ${current}` : 'No branch is checked out';
  const hasRemote = Boolean(prRunner || remoteUrl(cwd, remote));
  const dirty = hasUncommittedWork(cwd);
  const notes = [];

  let prs = null;
  if (hasRemote) {
    const azure = isAzure(cwd, remote);
    try {
      prs = azure ? listAzurePullRequests(cwd, { runner: prRunner, remote }) : listOpenPullRequests(cwd, { runner: prRunner });
    } catch (e) {
      notes.push(`Open pull requests could not be read (${e.message.split(/\.\s|\n/)[0]}), so the target branch was detected from git. ${azure ? AZURE_HINT : "With the GitHub CLI (gh), installed and signed in, Seneed uses the pull request's real target."}`);
    }
  }

  const reviewPr = (pr, reason) => {
    const extra = [];
    if (dirty) extra.push('You have uncommitted changes. They are not part of the pull request: use "review local" to review them.');
    const unpushed = pr.head_ref === current && !pr.is_cross_repository && revParse(cwd, pr.head_sha) ? count(cwd, `${pr.head_sha}..HEAD`) : 0;
    if (unpushed) extra.push(`${plural(unpushed, 'commit')} on your branch ${unpushed === 1 ? 'is' : 'are'} not in the pull request yet. Push to include ${unpushed === 1 ? 'it' : 'them'}.`);
    return { scope: { type: 'pr', number: pr.number }, detected: { reason, confirmed: true }, notes: [...notes, ...extra] };
  };

  if (!onBase) {
    // A fork can have a branch with the same name: it is this one only when its commit is here.
    const own = (prs ?? []).filter((p) => p.head_ref === current && (!p.is_cross_repository || revParse(cwd, p.head_sha)));
    if (own.length === 1) return reviewPr(own[0], `Your branch ${current} has an open pull request into ${own[0].base_ref}.`);
    if (own.length) return choose(`Your branch ${current} has ${own.length} open pull requests. Which one should be reviewed?`, own.map(prOption), notes);
    const base = closestBase(cwd, 'HEAD', { remote, configured, exclude: current });
    if (!base) return local(`No base branch was found to compare ${current} with, so only uncommitted changes were reviewed.`, notes);
    return {
      scope: { type: 'work', base: base.name, base_ref: base.ref, branch: current },
      detected: { reason: `${current} has no open pull request that Seneed can see. ${base.name} is the closest base branch.${sameNote(base)}`, confirmed: false },
      notes,
    };
  }

  if (prs?.length === 1) return reviewPr(prs[0], `${here}, and there is one open pull request, into ${prs[0].base_ref}.`);
  if (prs?.length) return choose(`${here}, and there are ${prs.length} open pull requests. Which one should be reviewed?`, prs.map(prOption), notes);

  const tracking = current && revParse(cwd, `refs/remotes/${remote}/${current}`) ? `refs/remotes/${remote}/${current}` : null;
  const unpushed = tracking ? count(cwd, `${tracking}..HEAD`) : 0;
  const own = unpushed
    ? { scope: { type: 'work', base: `${remote}/${current}`, base_ref: tracking, branch: current }, detected: { reason: `${here}: your ${plural(unpushed, 'unpushed commit')} and uncommitted changes were reviewed.`, confirmed: true }, notes }
    : local(`${here}: your uncommitted changes were reviewed.`, notes);

  // Pull requests are unknown: the branches that are not merged yet are the best candidates.
  if (prs === null && (hasRemote || !dirty)) {
    const branches = unmergedBranches(cwd, { remote, configured, current });
    const hasWork = dirty || unpushed > 0;
    if (branches.length === 1 && !hasWork) {
      const [b] = branches;
      return { scope: { type: 'branch', head: b.name, head_ref: b.ref, base: b.base.name, base_ref: b.base.ref }, detected: { reason: `${here}, and ${b.name} is the only branch that is not merged yet. ${b.base.name} is its closest base branch.${sameNote(b.base)}`, confirmed: false }, notes };
    }
    if (branches.length) {
      const mine = hasWork ? [{ label: `Your own work on ${current ?? 'this commit'}`, detail: unpushed ? `${plural(unpushed, 'unpushed commit')}${dirty ? ' and uncommitted changes' : ''}` : 'Uncommitted changes', arguments: unpushed ? `since ${remote}/${current}` : 'local' }] : [];
      const safe = mine.filter((o) => !current || SAFE_NAME.test(current) || o.arguments === 'local');
      return choose(`${here}. Which change should be reviewed?`, [...safe, ...branches.map(branchOption(remote))], notes);
    }
  }
  return own;
}
