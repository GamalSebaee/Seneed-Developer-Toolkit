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
} from './git.mjs';
import { fetchPullRequest, ensureCommits } from './github.mjs';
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
      .filter((p) => p != null)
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

  // Pair deleted + new files with similar content as renames (a move done
  // without `git mv` shows up as one deletion and one untracked file).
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
  files = files.filter((c) => !(c.status === 'deleted' && paired.has(c.path)));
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

/** Diff between two commits, reading both sides from git objects only. */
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
 * scope: { type: local|staged|branch|pr|revisions|file|dir|feature|all, ... }
 * listFiles(): project files (for non-diff scopes); features: feature index for "feature" scope.
 */
export function resolveChangeSet(projectRoot, scope, { listFiles, features = [], prRunner, remote = 'origin' } = {}) {
  const g = makeGitContext(projectRoot);
  const needsGit = ['local', 'staged', 'branch', 'pr', 'revisions'].includes(scope.type);
  if (needsGit && !g) throw new ScopeError(`"${scope.type}" reviews need a git repository; ${projectRoot} is not inside one.`);

  switch (scope.type) {
    case 'local':
    case 'staged': {
      const cs = localChanges(projectRoot, g, { stagedOnly: scope.type === 'staged' });
      return { ...cs, scope: scope.type, details: {} };
    }
    case 'branch': {
      const base = scope.base;
      const baseSha = revParse(g.gitRoot, base) ?? revParse(g.gitRoot, `${remote}/${base}`);
      if (!baseSha) throw new ScopeError(`Base branch "${base}" was not found locally or as ${remote}/${base}. Fetch it first (git fetch ${remote} ${base}).`);
      const headSha = revParse(g.gitRoot, 'HEAD');
      if (!headSha) throw new ScopeError('The repository has no commits to compare.');
      const cs = revisionChanges(projectRoot, g, baseSha, headSha);
      if (isWorkingTreeDirty(g.gitRoot)) cs.limitations.push('Uncommitted changes are not part of a branch review. Run /seneed:review to review them.');
      return { ...cs, scope: 'branch', details: { base_branch: base } };
    }
    case 'pr': {
      const pr = fetchPullRequest(g.gitRoot, scope.number, { runner: prRunner });
      const { fetched, missing } = ensureCommits(g.gitRoot, pr, remote);
      if (missing.length) throw new ScopeError(`Pull request commits are not available locally (${missing.join(', ')}). Check access to the remote.`);
      const cs = revisionChanges(projectRoot, g, pr.base_sha, pr.head_sha);
      const reported = pr.changed_files ?? pr.files.length;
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
