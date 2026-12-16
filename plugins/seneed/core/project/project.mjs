// Project context and technology resolution. Runs every registered adapter's
// detectProject(), then resolves claims so that, for example, the android/ and
// ios/ folders of a Flutter app become embedded hosts of that app rather than
// three independent applications.
import path from 'node:path';
import fs from 'node:fs';
import { walk, exists } from '../utilities/fs.mjs';
import { toPosix } from '../utilities/paths.mjs';
import { repoRoot, currentBranch, defaultBranch, remoteUrl, headSha, isGitAvailable } from '../git/git.mjs';

/** The read-only view of a project handed to adapters. */
export function makeProjectContext(projectRoot, { files, maxFiles = 50000 } = {}) {
  const root = path.resolve(projectRoot);
  const list = files ?? walk(root, { maxFiles });
  const set = new Set(list);
  const cache = new Map();
  return {
    projectRoot: root,
    files: list,
    truncated: Boolean(list.truncated),
    read(rel) {
      if (cache.has(rel)) return cache.get(rel);
      let text = null;
      try {
        const abs = path.join(root, rel);
        if (fs.statSync(abs).size <= 2 * 1024 * 1024) text = fs.readFileSync(abs, 'utf8');
      } catch {
        text = null;
      }
      cache.set(rel, text);
      return text;
    },
    exists(rel) {
      return set.has(rel) || exists(path.join(root, rel));
    },
  };
}

const depth = (root) => (root === '.' ? 0 : root.split('/').length);
const within = (root, p) => root === '.' || p === root || p.startsWith(root + '/');

/** Runs detection across all adapters and resolves embedded hosts. */
export async function detectComponents(registry, ctx) {
  const raw = [];
  const warnings = [];
  for (const [id] of registry.technologies) {
    const r = await registry.invoke(id, 'detectProject', ctx);
    if (r.status === 'ok') raw.push(...(r.result ?? []).map((c) => ({ ...c, technology: id, domain: registry.technology(id).domain })));
    else if (r.status === 'error') warnings.push(r.reason);
  }
  const claims = raw.flatMap((c) => (c.claims ?? []).map((p) => ({ path: p, by: c })));
  const components = raw.map((c) => {
    const claim = claims.find((cl) => cl.by !== c && within(cl.path, c.root));
    return claim ? { ...c, role: 'embedded_host', host_of: `${claim.by.technology}:${claim.by.root}` } : c;
  });
  components.sort((a, b) => depth(b.root) - depth(a.root));
  return { components, warnings };
}

/** Finds the most specific component that owns a file (deepest root first). */
export function componentFor(registry, components, relPath) {
  for (const c of components) {
    if (!within(c.root, relPath)) continue;
    const tech = registry.technology(c.technology);
    if (!tech) continue;
    if (typeof tech.adapter.ownsFile !== 'function' || tech.adapter.ownsFile(relPath, c)) return c;
  }
  return null;
}

/** Apps and services, the mobile app first: in a project with both, it gives the project its name and pattern. */
export function primaryComponents(components) {
  return components.filter((c) => c.role !== 'embedded_host').sort((a, b) => Number(b.domain === 'mobile') - Number(a.domain === 'mobile'));
}

/** Git facts about the project (never fails: missing git is reported as null values). */
export function gitFacts(projectRoot) {
  if (!isGitAvailable()) return { available: false };
  const gitRoot = repoRoot(projectRoot);
  if (!gitRoot) return { available: true, repository: false };
  return {
    available: true,
    repository: true,
    root: toPosix(gitRoot),
    current_branch: currentBranch(gitRoot),
    default_branch: defaultBranch(gitRoot),
    remote: remoteUrl(gitRoot)?.replace(/\/\/[^@/]+@/, '//') ?? null,
    head: headSha(gitRoot),
  };
}
