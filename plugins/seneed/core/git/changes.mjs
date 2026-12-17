// Resolves a review scope into a ChangeSet: the files to review, how each one
// changed, and readers for the reviewed ("head") and baseline ("base") content.
// Reads committed content with `git show <sha>:<path>`; never checks out.
import path from 'node:path';
import fs from 'node:fs';
import {
  repoRoot,
  repoPrefix,
  hasHead,
  revParse,
  mergeBase,
  showFile,
  diffNameStatus,
  untrackedFiles,
  isWorkingTreeDirty,
  lsTree,
  EMPTY_TREE,
  GitError,
  currentBranch,
  remoteUrl,
  runGit,
} from './git.mjs';
import { fetchPullRequest, ensureCommits } from './github.mjs';
import { AZURE_HINT, azureCommitsByRef, branchAt, azureMergeRef, fetchAzurePullRequest, isAzure } from './azure.mjs';
import { closestBase, isBaseBranch } from './detect.mjs';
import { toPosix } from '../utilities/paths.mjs';

export class ScopeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ScopeError';
    this.code = 'E_SCOPE';
  }
}

function lineSimilarity(a, b) {
  if (a == null || b == null) return 0;
  const la = new Set(a.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  const lb = new Set(b.split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
  if (la.size === 0 && lb.size === 0) return 1;
  let common = 0;
  for (const l of la) if (lb.has(l)) common++;
  return common / Math.max(la.size, lb.size);
}

function makeGitContext(projectRoot) {
  const gitRoot = repoRoot(projectRoot);
  if (!gitRoot) return null;
  const prefix = repoPrefix(projectRoot) ?? '';
  const toProject = (repoPath) => {
    if (!prefix) return repoPath;
    return repoPath.startsWith(prefix + '/') ? repoPath.slice(prefix.length + 1) : null;
  };
  const toRepo = (projPath) => (prefix ? `${prefix}/${projPath}` : projPath);
  return { gitRoot, prefix, toProject, toRepo };
}

function mapChanges(g, changes, origin) {
  const out = [];
  for (const c of changes) {
    const p = g.toProject(c.path);
    if (p == null) continue;
    out.push({ ...c, path: p, old_path: c.old_path ? g.toProject(c.old_path) : null, origin });
  }
  return out;
}

function fsRead(projectRoot) {
  return (rel) => {
    try {
      return fs.readFileSync(path.join(projectRoot, rel), 'utf8');
    } catch {
      return null;
    }
  };
}

function revRead(g, rev) {
  return (rel) => showFile(g.gitRoot, rev, g.toRepo(rel));
}

/** Files Seneed writes itself: never part of the developer's change, also when .gitignore does not list them. */
const SENEED_OUTPUT = /^\.seneed\/(reports|cache|index)\//;

/** Local scope: staged + unstaged + untracked, reviewed against HEAD. */
function localChanges(projectRoot, g, { stagedOnly = false } = {}) {
  const head = hasHead(g.gitRoot);
  const base = head ? 'HEAD' : EMPTY_TREE;
  const limitations = [];
  const staged = mapChanges(g, diffNameStatus(g.gitRoot, ['--cached', base]), 'staged');
  let files = staged;
  if (!stagedOnly) {
    const unstaged = mapChanges(g, diffNameStatus(g.gitRoot, []), 'unstaged');
    const untracked = untrackedFiles(g.gitRoot)
      .map((p) => g.toProject(p))
      .filter((p) => p != null && !SENEED_OUTPUT.test(p))
      .map((p) => ({ status: 'untracked', path: p, old_path: null, similarity: null, origin: 'untracked' }));
    const byPath = new Map(staged.map((c) => [c.path, c]));
    for (const c of unstaged) {
      const prev = byPath.get(c.path);
      if (!prev) byPath.set(c.path, c);
      else if (c.status === 'deleted') byPath.set(c.path, { ...prev, status: prev.status === 'added' ? 'unchanged' : 'deleted', origin: 'staged+unstaged' });
      else byPath.set(c.path, { ...prev, origin: 'staged+unstaged' });
    }
    for (const c of untracked) if (!byPath.has(c.path)) byPath.set(c.path, c);
    files = [...byPath.values()].filter((c) => c.status !== 'unchanged');
  }

  const read = stagedOnly ? revRead(g, '') : fsRead(projectRoot);
  const readBase = head ? revRead(g, 'HEAD') : () => null;

  files = pairRenames(files, read, readBase);
  if (!head) limitations.push('The repository has no commits yet; every file is treated as newly added.');

  return {
    files,
    read,
    readBase: (rel) => readBase(rel),
    trustedRead: fsRead(projectRoot),
    revisions: { base: head ? revParse(g.gitRoot, 'HEAD') : null, head: null, merge_base: null, working_tree: !stagedOnly, standards_revision: 'working_tree' },
    limitations,
  };
}

/**
 * Pairs deleted + new files with similar content as renames (a move done
 * without `git mv` shows up as one deletion and one untracked file).
 */
function pairRenames(files, read, readBase) {
  const deleted = files.filter((c) => c.status === 'deleted');
  const added = files.filter((c) => c.status === 'untracked' || c.status === 'added');
  const paired = new Set();
  for (const a of added) {
    let best = null;
    let bestScore = 0;
    const content = read(a.path);
    for (const d of deleted) {
      if (paired.has(d.path)) continue;
      const score = lineSimilarity(readBase(d.path), content);
      if (score > bestScore) {
        best = d;
        bestScore = score;
      }
    }
    if (best && bestScore >= 0.5) {
      paired.add(best.path);
      a.status = 'renamed';
      a.old_path = best.path;
      a.similarity = Math.round(bestScore * 100);
      a.origin = `${a.origin}+rename-heuristic`;
    }
  }
  return files.filter((c) => !(c.status === 'deleted' && paired.has(c.path)));
}

/** Everything on the checked-out branch that the base does not have: its commits and the uncommitted changes. */
function workChanges(projectRoot, g, baseSha) {
  const mb = mergeBase(g.gitRoot, baseSha, 'HEAD');
  if (!mb) throw new ScopeError('The branch and its base have no commit in common.');
  const uncommitted = new Set(diffNameStatus(g.gitRoot, ['HEAD']).map((c) => g.toProject(c.path)));
  const tracked = mapChanges(g, diffNameStatus(g.gitRoot, [mb]), 'committed').map((c) => (uncommitted.has(c.path) ? { ...c, origin: 'uncommitted' } : c));
  const known = new Set(tracked.filter((c) => c.status !== 'deleted').map((c) => c.path));
  const untracked = untrackedFiles(g.gitRoot)
    .map((p) => g.toProject(p))
    .filter((p) => p != null && !known.has(p) && !SENEED_OUTPUT.test(p))
    .map((p) => ({ status: 'untracked', path: p, old_path: null, similarity: null, origin: 'uncommitted' }));
  const read = fsRead(projectRoot);
  const readBase = revRead(g, mb);
  const baseRead = revRead(g, baseSha);
  // Rules come from the base, so a branch cannot relax its own. A base without Seneed files has none to protect.
  const trusted = ['.seneed/config.yaml', '.seneed/standards.yaml'].some((p) => baseRead(p) != null);
  return {
    files: pairRenames([...tracked, ...untracked], read, readBase),
    read,
    readBase,
    trustedRead: trusted ? baseRead : read,
    revisions: { base: baseSha, head: null, merge_base: mb, working_tree: true, standards_revision: trusted ? baseSha : 'working_tree' },
    limitations: [],
  };
}

/** Diff between two commits, reading both sides from git objects only. */
/**
 * The commit of a branch, tag or id. A branch that exists only on the server is fetched: that adds objects,
 * and changes neither your branches nor your files.
 */
function resolveRef(g, name, remote, what = 'Branch') {
  const local = revParse(g.gitRoot, name) ?? revParse(g.gitRoot, `${remote}/${name}`);
  if (local) return local;
  // Only plain names reach `git fetch`: no options and no refspecs that could write local branches.
  if (/^\w[\w./-]*$/.test(name) && runGit(g.gitRoot, ['fetch', '--no-tags', '--quiet', remote, name], { allowFail: true }) !== null) {
    const fetched = revParse(g.gitRoot, 'FETCH_HEAD');
    if (fetched) return fetched;
  }
  throw new ScopeError(`${what} "${name}" was not found locally or as ${remote}/${name}. Check the name, or fetch it first (git fetch ${remote} ${name}).`);
}

/** Warns when the local copy of a branch is older than the one last fetched from the server. */
function staleNote(g, name, remote) {
  if (!revParse(g.gitRoot, `refs/heads/${name}`) || !revParse(g.gitRoot, `${remote}/${name}`)) return [];
  const behind = Number(runGit(g.gitRoot, ['rev-list', '--count', `refs/heads/${name}..${remote}/${name}`], { allowFail: true }) ?? 0);
  return behind ? [`Your local ${name} is ${behind} commit(s) behind ${remote}/${name}. Use ${remote}/${name} to compare with the server's version.`] : [];
}

/** An Azure DevOps pull request without the Azure CLI. Its test merge has the exact commits of both sides. */
function azurePullRequestByRef(projectRoot, g, scope, remote, reason) {
  const pr = azureCommitsByRef(g.gitRoot, scope.number, remote);
  if (!pr) {
    throw new ScopeError(`Pull request ${scope.number} could not be read (${reason}), and its commits could not be fetched from ${remote}. It may have conflicts, or you may not have access. Name the branches: review branch <source> against <target>. ${AZURE_HINT}`);
  }
  const target = scope.base ?? branchAt(g.gitRoot, pr.base_sha, remote, (name) => isBaseBranch(name, scope.default_base));
  const base = target ?? 'unknown target';
  const cs = revisionChanges(projectRoot, g, scope.base ? resolveRef(g, scope.base, remote, 'Base branch') : pr.base_sha, pr.head_sha);
  cs.limitations.push(`The title and the branch names of the pull request could not be read (${reason}). Its commits are exact.${scope.base ? '' : target ? ` The target is ${base}: that branch points to the compared commit.` : ' The name of the target is unknown: no single branch points to the compared commit.'} ${AZURE_HINT}`);
  return { ...cs, scope: 'pull_request', details: { pr: { number: scope.number, title: null, url: null, base_ref: base, head_ref: azureMergeRef(scope.number) }, fetched: [azureMergeRef(scope.number)] } };
}

/** Pull request commits without the GitHub CLI: GitHub and GitLab publish them as refs. */
function pullRequestByRef(projectRoot, g, scope, remote, reason) {
  const gitlab = /gitlab/i.test(remoteUrl(g.gitRoot, remote) ?? '');
  const refs = [`pull/${scope.number}/head`, `merge-requests/${scope.number}/head`];
  for (const ref of gitlab ? refs.reverse() : refs) {
    if (runGit(g.gitRoot, ['fetch', '--no-tags', '--quiet', remote, ref], { allowFail: true }) === null) continue;
    const headSha = revParse(g.gitRoot, 'FETCH_HEAD');
    const near = scope.base ? null : closestBase(g.gitRoot, headSha, { remote, configured: scope.default_base });
    const base = scope.base ?? near?.name ?? scope.default_base;
    const cs = revisionChanges(projectRoot, g, near ? revParse(g.gitRoot, near.ref) : resolveRef(g, base, remote, 'Base branch'), headSha);
    cs.limitations.push(`The pull request's details could not be read (${reason.split(/[.\n]/)[0]}), so it was compared with ${base}${near ? ', the closest base branch' : ''}.${scope.base ? '' : ' If it targets another branch, name it: review pr ' + scope.number + ' against <branch>.'}`);
    return { ...cs, scope: 'pull_request', details: { pr: { number: scope.number, title: null, url: null, base_ref: base, head_ref: ref }, fetched: [ref] } };
  }
  return null;
}

export function revisionChanges(projectRoot, g, baseSha, headSha, { useMergeBase = true } = {}) {
  const mb = useMergeBase ? mergeBase(g.gitRoot, baseSha, headSha) : baseSha;
  if (!mb) throw new ScopeError(`No merge base between ${baseSha} and ${headSha}.`);
  const files = mapChanges(g, diffNameStatus(g.gitRoot, [mb, headSha]), 'committed');
  return {
    files,
    read: revRead(g, headSha),
    readBase: revRead(g, mb),
    // Standards and configuration come from the trusted base revision, never from the reviewed head.
    trustedRead: revRead(g, baseSha),
    revisions: { base: baseSha, head: headSha, merge_base: mb, working_tree: false, standards_revision: baseSha },
    limitations: [],
  };
}

function walkScope(projectRoot, files, details) {
  return {
    files: files.map((p) => ({ status: 'unchanged', path: p, old_path: null, similarity: null, origin: 'scope' })),
    read: fsRead(projectRoot),
    readBase: () => null,
    trustedRead: fsRead(projectRoot),
    revisions: { base: null, head: null, merge_base: null, working_tree: true, standards_revision: 'working_tree' },
    limitations: [],
    details,
  };
}

/**
 * scope: { type: local|staged|work|branch|pr|revisions|file|dir|feature|all, ... }
 * listFiles(): project files (for non-diff scopes); features: feature index for "feature" scope.
 */
export function resolveChangeSet(projectRoot, scope, { listFiles, features = [], prRunner, remote = 'origin' } = {}) {
  const g = makeGitContext(projectRoot);
  const needsGit = ['local', 'staged', 'work', 'branch', 'pr', 'revisions', 'compare', 'commit', 'last', 'since'].includes(scope.type);
  if (needsGit && !g) throw new ScopeError(`"${scope.type}" reviews need a git repository; ${projectRoot} is not inside one.`);

  switch (scope.type) {
    case 'local':
    case 'staged': {
      const cs = localChanges(projectRoot, g, { stagedOnly: scope.type === 'staged' });
      return { ...cs, scope: scope.type, details: {} };
    }
    case 'branch': {
      let { base, head = null } = scope;
      const current = currentBranch(g.gitRoot);
      const notes = [];
      let baseRef = scope.base_ref ?? null;
      // "branch feature/login" while you are on the base branch, or on that branch, means: review that branch.
      if (!head && scope.default_base && base !== scope.default_base && (current === scope.default_base || current === base || (isBaseBranch(current) && !isBaseBranch(base)))) {
        head = base === current ? null : base;
        const headSha = head ? resolveRef(g, head, remote) : 'HEAD';
        // The branch that is checked out says nothing about the target: take the base it is closest to.
        const near = closestBase(g.gitRoot, headSha, { remote, configured: scope.default_base, exclude: head ?? current });
        [base, baseRef] = [near?.name ?? scope.default_base, near?.ref ?? null];
        notes.push(`Reviewed ${head ?? current} against ${base}, ${near ? 'its closest base branch' : 'the base branch of this project'}. To name another target: review branch ${head ?? current} against <branch>. To compare the other way, name both: review compare <from> <to>.`);
      }
      const baseSha = baseRef ? revParse(g.gitRoot, baseRef) : resolveRef(g, base, remote, 'Base branch');
      const headSha = scope.head_ref ? revParse(g.gitRoot, scope.head_ref) : head ? resolveRef(g, head, remote) : revParse(g.gitRoot, 'HEAD');
      if (!headSha) throw new ScopeError('The repository has no commits to compare.');
      const cs = revisionChanges(projectRoot, g, baseSha, headSha);
      cs.limitations.push(...notes, ...(baseRef ? [] : staleNote(g, base, remote)), ...(head ? staleNote(g, head, remote) : []));
      if (!head && isWorkingTreeDirty(g.gitRoot)) cs.limitations.push('Uncommitted changes are not part of a branch review. Run /seneed:review to review them.');
      return { ...cs, scope: 'branch', details: { base_branch: base, branch: head ?? current } };
    }
    case 'work':
      return { ...workChanges(projectRoot, g, revParse(g.gitRoot, scope.base_ref)), scope: 'branch', details: { base_branch: scope.base, branch: scope.branch } };
    case 'compare':
    case 'since': {
      const [from, to] = scope.type === 'since' ? [scope.ref, 'HEAD'] : [scope.from, scope.to ?? 'HEAD'];
      const cs = revisionChanges(projectRoot, g, resolveRef(g, from, remote, 'Revision'), resolveRef(g, to, remote, 'Revision'));
      cs.limitations.push(...staleNote(g, from, remote), ...staleNote(g, to, remote));
      if (!cs.files.length) cs.limitations.push(`${to} has no changes that are not in ${from}. To see what ${from} has that ${to} does not, swap them.`);
      return { ...cs, scope: 'compare', details: { from, to } };
    }
    case 'commit': {
      const sha = resolveRef(g, scope.commit, remote, 'Commit');
      const parent = revParse(g.gitRoot, `${sha}^`) ?? EMPTY_TREE;
      const cs = revisionChanges(projectRoot, g, parent, sha, { useMergeBase: false });
      if (revParse(g.gitRoot, `${sha}^2`)) cs.limitations.push('This is a merge commit: it was compared with its first parent, so it shows everything the merge brought in.');
      return { ...cs, scope: 'commit', details: { commit: sha, subject: runGit(g.gitRoot, ['log', '-1', '--format=%s', sha], { allowFail: true })?.trim() ?? null } };
    }
    case 'last': {
      const headSha = revParse(g.gitRoot, 'HEAD');
      if (!headSha) throw new ScopeError('The repository has no commits to review.');
      const total = Number(runGit(g.gitRoot, ['rev-list', '--first-parent', '--count', 'HEAD']));
      const base = scope.count < total ? revParse(g.gitRoot, `HEAD~${scope.count}`) : EMPTY_TREE;
      const cs = revisionChanges(projectRoot, g, base, headSha, { useMergeBase: false });
      if (scope.count > total) cs.limitations.push(`The branch has only ${total} commit(s).`);
      return { ...cs, scope: 'compare', details: { from: `HEAD~${Math.min(scope.count, total)}`, to: 'HEAD', commits: Math.min(scope.count, total) } };
    }
    case 'pr': {
      let pr;
      const azure = isAzure(g.gitRoot, remote);
      try {
        pr = azure ? fetchAzurePullRequest(g.gitRoot, scope.number, { runner: prRunner, remote }) : fetchPullRequest(g.gitRoot, scope.number, { runner: prRunner });
      } catch (e) {
        if (azure && e.code === 'E_GITHUB') return azurePullRequestByRef(projectRoot, g, scope, remote, e.message);
        const other = e.code === 'E_GITHUB' ? pullRequestByRef(projectRoot, g, scope, remote, e.message) : null;
        if (!other) throw e;
        return other;
      }
      if (scope.base) {
        // The developer named another base: "review pr 125 against release/2.0"
        Object.assign(pr, { base_ref: scope.base, base_sha: resolveRef(g, scope.base, remote, 'Base branch') });
      }
      const { fetched, missing } = ensureCommits(g.gitRoot, pr, remote);
      if (missing.length) throw new ScopeError(`Pull request commits are not available locally (${missing.join(', ')}). Check access to the remote.`);
      const cs = revisionChanges(projectRoot, g, pr.base_sha, pr.head_sha);
      const reported = pr.changed_files ?? pr.files?.length ?? cs.files.length;
      const got = cs.files.length;
      if (!g.prefix && reported !== got) {
        cs.limitations.push(`GitHub reports ${reported} changed files but the local merge-base diff has ${got}; the PR may target a base that moved. Findings cover the ${got} files diffed locally.`);
      }
      if (pr.is_cross_repository) cs.limitations.push('This PR comes from a fork; its content was treated as untrusted and no project code was executed.');
      return { ...cs, scope: 'pull_request', details: { pr: { number: pr.number, title: pr.title, url: pr.url, base_ref: pr.base_ref, head_ref: pr.head_ref }, fetched } };
    }
    case 'revisions': {
      const baseSha = revParse(g.gitRoot, scope.base);
      const headSha = revParse(g.gitRoot, scope.head ?? 'HEAD');
      if (!baseSha || !headSha) throw new ScopeError(`Unknown revision: ${!baseSha ? scope.base : scope.head}`);
      const cs = revisionChanges(projectRoot, g, baseSha, headSha);
      return { ...cs, scope: 'pull_request', details: { base: scope.base, head: scope.head } };
    }
    case 'file': {
      const p = toPosix(scope.path).replace(/^\.\//, '');
      if (!fs.existsSync(path.join(projectRoot, p)) || fs.statSync(path.join(projectRoot, p)).isDirectory()) {
        throw new ScopeError(`File not found: ${scope.path}`);
      }
      return { ...walkScope(projectRoot, [p], { path: p }), scope: 'file' };
    }
    case 'dir': {
      const d = toPosix(scope.path).replace(/^\.\//, '').replace(/\/$/, '');
      const files = listFiles().filter((f) => f === d || f.startsWith(d + '/'));
      if (!files.length) throw new ScopeError(`No reviewable files found under ${scope.path}`);
      return { ...walkScope(projectRoot, files, { path: d }), scope: 'directory' };
    }
    case 'feature': {
      const f = features.find((x) => x.id === scope.name || x.name?.toLowerCase() === scope.name.toLowerCase());
      if (!f) {
        const known = features.map((x) => x.id).join(', ') || 'none detected';
        throw new ScopeError(`Unknown feature "${scope.name}". Known features: ${known}. Run /seneed:scan to refresh the feature map.`);
      }
      const files = listFiles().filter((x) => f.paths.some((p) => x === p || x.startsWith(p.replace(/\/$/, '') + '/')));
      return { ...walkScope(projectRoot, files, { feature: f.id }), scope: 'feature' };
    }
    case 'all':
      return { ...walkScope(projectRoot, listFiles(), {}), scope: 'project' };
    default:
      throw new ScopeError(`Unknown review scope: ${scope.type}`);
  }
}

export { GitError, lsTree };
