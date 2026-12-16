// Thin, read-only git wrapper. Commands run without a shell (execFile), so
// branch names or paths from untrusted PR data cannot inject shell syntax.
// Nothing here checks out, switches branches, stages, commits or pushes.
import { execFileSync } from 'node:child_process';
import path from 'node:path';

export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

export class GitError extends Error {
  constructor(message, stderr) {
    super(message);
    this.name = 'GitError';
    this.code = 'E_GIT';
    this.stderr = stderr;
  }
}

export function runGit(cwd, args, { allowFail = false, maxBuffer = 256 * 1024 * 1024, env } = {}) {
  try {
    return execFileSync('git', ['-c', 'core.quotepath=off', ...args], {
      cwd,
      encoding: 'utf8',
      maxBuffer,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      ...(env ? { env: { ...process.env, ...env } } : {}),
    });
  } catch (e) {
    if (allowFail) return null;
    const stderr = String(e.stderr ?? '').trim();
    throw new GitError(`git ${args.join(' ')} failed: ${stderr || e.message}`, stderr);
  }
}

/**
 * Writes the files of a commit into an empty folder outside the repository, so another branch can be read without
 * checking it out. A separate index is used: yours, your branches and your files do not change. Links become text.
 */
export function exportRevision(cwd, sha, dir) {
  const env = { GIT_INDEX_FILE: path.join(dir, '.seneed-index') };
  runGit(cwd, ['read-tree', sha], { env });
  runGit(cwd, ['-c', 'core.symlinks=false', 'checkout-index', '--all', '--force', `--prefix=${dir.replace(/\\/g, '/')}/files/`], { env });
  return path.join(dir, 'files');
}

export function isGitAvailable() {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore', windowsHide: true });
    return true;
  } catch {
    return false;
  }
}

export function repoRoot(cwd) {
  const out = runGit(cwd, ['rev-parse', '--show-toplevel'], { allowFail: true });
  return out ? out.trim() : null;
}

/**
 * Path of cwd inside its repository ('' at the root, 'apps/mobile' in a subfolder).
 * Asked from git rather than computed, so Windows 8.3 short paths, symlinks and
 * case differences cannot produce a wrong prefix.
 */
export function repoPrefix(cwd) {
  const out = runGit(cwd, ['rev-parse', '--show-prefix'], { allowFail: true });
  return out == null ? null : out.trim().replace(/\/$/, '');
}

export function hasHead(cwd) {
  return runGit(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD'], { allowFail: true }) !== null;
}

export function revParse(cwd, rev) {
  const out = runGit(cwd, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`], { allowFail: true });
  return out ? out.trim() : null;
}

export function currentBranch(cwd) {
  const out = runGit(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { allowFail: true });
  return out ? out.trim() : null;
}

/** Default branch from origin/HEAD, falling back to common names that exist locally. */
export function defaultBranch(cwd, remote = 'origin') {
  const out = runGit(cwd, ['symbolic-ref', '--quiet', '--short', `refs/remotes/${remote}/HEAD`], { allowFail: true });
  if (out) return out.trim().replace(`${remote}/`, '');
  for (const b of ['develop', 'main', 'master']) {
    if (revParse(cwd, b) || revParse(cwd, `${remote}/${b}`)) return b;
  }
  return null;
}

export function remoteUrl(cwd, remote = 'origin') {
  const out = runGit(cwd, ['remote', 'get-url', remote], { allowFail: true });
  return out ? out.trim() : null;
}

export function mergeBase(cwd, a, b) {
  const out = runGit(cwd, ['merge-base', a, b], { allowFail: true });
  return out ? out.trim() : null;
}

/** Content of a file at a revision ("HEAD", a sha, or "" for the index), or null when absent. */
export function showFile(cwd, rev, relPath) {
  return runGit(cwd, ['show', `${rev}:${relPath}`], { allowFail: true });
}

/** Lists files tracked at a revision. */
export function lsTree(cwd, rev) {
  const out = runGit(cwd, ['ls-tree', '-r', '--name-only', '-z', rev], { allowFail: true });
  return out ? out.split('\0').filter(Boolean) : [];
}

const STATUS = { A: 'added', M: 'modified', D: 'deleted', R: 'renamed', C: 'copied', T: 'type_changed', U: 'modified' };

/** Parses `git diff --name-status -z -M` output. */
export function parseNameStatus(out) {
  const parts = (out ?? '').split('\0').filter((x) => x !== '');
  const changes = [];
  for (let i = 0; i < parts.length; ) {
    const code = parts[i++];
    const letter = code[0];
    if (letter === 'R' || letter === 'C') {
      const oldPath = parts[i++];
      const newPath = parts[i++];
      changes.push({ status: STATUS[letter], path: newPath, old_path: oldPath, similarity: parseInt(code.slice(1), 10) || null });
    } else {
      changes.push({ status: STATUS[letter] ?? 'modified', path: parts[i++], old_path: null, similarity: null });
    }
  }
  return changes;
}

export function diffNameStatus(cwd, args) {
  return parseNameStatus(runGit(cwd, ['diff', '--name-status', '-z', '-M', ...args]));
}

export function untrackedFiles(cwd) {
  const out = runGit(cwd, ['ls-files', '--others', '--exclude-standard', '-z']);
  return out.split('\0').filter(Boolean);
}

export function isWorkingTreeDirty(cwd) {
  const out = runGit(cwd, ['status', '--porcelain'], { allowFail: true });
  return Boolean(out && out.trim());
}

/** Unified diff text for agents/reports, limited in size. */
export function diffText(cwd, args, maxBytes = 2 * 1024 * 1024) {
  const out = runGit(cwd, ['diff', '-M', ...args], { allowFail: true }) ?? '';
  return out.length > maxBytes ? { text: out.slice(0, maxBytes), truncated: true } : { text: out, truncated: false };
}

export function headSha(cwd) {
  return revParse(cwd, 'HEAD');
}
