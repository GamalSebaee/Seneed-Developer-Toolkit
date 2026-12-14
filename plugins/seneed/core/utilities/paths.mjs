// Path helpers. All project-relative paths inside Seneed DevKit are POSIX style
// ("lib/features/orders/order_bloc.dart") regardless of the host OS.
import path from 'node:path';

export function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

/** Normalizes a project-relative path and rejects traversal or absolute paths. */
export function normalizeRelative(rel) {
  const posix = toPosix(rel).replace(/^\.\/+/, '');
  if (posix === '' || posix === '.') return '';
  if (path.posix.isAbsolute(posix) || /^[a-zA-Z]:/.test(posix)) {
    throw new PathError(`Absolute paths are not allowed here: ${rel}`);
  }
  const normalized = path.posix.normalize(posix);
  if (normalized === '..' || normalized.startsWith('../')) {
    throw new PathError(`Path escapes the project root: ${rel}`);
  }
  return normalized.replace(/\/$/, '');
}

/** True when `target` is `root` or inside it (after resolving). */
export function isInside(root, target) {
  const r = path.resolve(root);
  const t = path.resolve(target);
  const rel = path.relative(r, t);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** Resolves a project-relative path to an absolute one, refusing anything outside the root. */
export function resolveInside(root, rel) {
  const normalized = normalizeRelative(rel);
  const abs = path.resolve(root, normalized);
  if (!isInside(root, abs)) throw new PathError(`Path escapes the project root: ${rel}`);
  return abs;
}

/** Converts an absolute path to a POSIX project-relative path. */
export function relativeTo(root, abs) {
  return toPosix(path.relative(path.resolve(root), path.resolve(abs)));
}

export class PathError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PathError';
    this.code = 'E_PATH';
  }
}
