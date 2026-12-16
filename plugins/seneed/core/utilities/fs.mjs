// File-system helpers. Writes are always confined to the project root.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { YAML } from '../../scripts/vendor/deps.mjs';
import { isInside, relativeTo, toPosix } from './paths.mjs';
import { matchAny } from './glob.mjs';

export function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}

export function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function readText(p) {
  return fs.readFileSync(p, 'utf8');
}

export function readTextIfExists(p) {
  return exists(p) ? readText(p) : null;
}

export function readJson(p) {
  return JSON.parse(readText(p));
}

export function parseYaml(text, source = 'document') {
  try {
    return YAML.parse(text, { prettyErrors: true });
  } catch (err) {
    const e = new Error(`Invalid YAML in ${source}: ${err.message}`);
    e.code = 'E_YAML';
    throw e;
  }
}

export function readYaml(p) {
  return parseYaml(readText(p), p);
}

export function readYamlIfExists(p) {
  return exists(p) ? readYaml(p) : null;
}

export function stringifyYaml(value) {
  return YAML.stringify(value, { lineWidth: 0 });
}

export function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/**
 * Caches, reports and indexes never belong in git. After init, .seneed/.gitignore says so; before it, each of these
 * folders ignores itself, so a review leaves nothing in `git status`.
 */
function keepOutOfGit(root, rel) {
  const folder = rel.match(/^\.seneed\/(?:cache|reports|index)(?=\/)/)?.[0];
  if (!folder || exists(path.join(root, '.seneed/.gitignore')) || exists(path.join(root, folder, '.gitignore'))) return;
  fs.writeFileSync(path.join(root, folder, '.gitignore'), '*\n');
}

/**
 * Writes a file inside `root`. Refuses paths outside the root.
 * With `overwrite: false` an existing file is left untouched and `false` is returned.
 */
export function writeInside(root, absOrRel, content, { overwrite = true } = {}) {
  const abs = path.isAbsolute(absOrRel) ? absOrRel : path.resolve(root, absOrRel);
  if (!isInside(root, abs)) {
    const e = new Error(`Refusing to write outside the project root: ${absOrRel}`);
    e.code = 'E_PATH';
    throw e;
  }
  if (!overwrite && exists(abs)) return false;
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  keepOutOfGit(root, relativeTo(root, abs));
  return true;
}

export function mkdirInside(root, rel) {
  const abs = path.resolve(root, rel);
  if (!isInside(root, abs)) throw new Error(`Refusing to create a directory outside the project root: ${rel}`);
  fs.mkdirSync(abs, { recursive: true });
  return abs;
}

const ALWAYS_SKIP_DIRS = new Set(['.git', 'node_modules', '.dart_tool', '.gradle', '.idea', 'Pods', 'DerivedData', '.build', '.seneed']);

/**
 * Recursively lists files under `root` as POSIX relative paths.
 * `ignore` is a list of globs; `maxFiles` bounds very large repositories.
 */
export function walk(root, { ignore = [], maxFiles = 50000, skipDirs = ALWAYS_SKIP_DIRS, start = '' } = {}) {
  const out = [];
  const stack = [path.resolve(root, start)];
  let truncated = false;
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => (a.name < b.name ? 1 : -1));
    for (const e of entries) {
      const abs = path.join(dir, e.name);
      const rel = relativeTo(root, abs);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (skipDirs.has(e.name)) continue;
        if (matchAny(ignore, rel + '/') || matchAny(ignore, rel)) continue;
        stack.push(abs);
      } else if (e.isFile()) {
        if (matchAny(ignore, rel)) continue;
        out.push(rel);
        if (out.length >= maxFiles) {
          truncated = true;
          stack.length = 0;
          break;
        }
      }
    }
  }
  out.sort();
  out.truncated = truncated;
  return out;
}

export function listDirs(absDir) {
  try {
    return fs
      .readdirSync(absDir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch {
    return [];
  }
}

export { toPosix };
