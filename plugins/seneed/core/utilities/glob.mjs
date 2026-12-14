// Minimal, dependency-free glob matching for ignore lists and source selectors.
// Supports: `**` (any number of path segments), `*` (within a segment), `?`,
// and `{a,b}` alternatives. Paths are POSIX project-relative.

const cache = new Map();

export function globToRegExp(glob) {
  if (cache.has(glob)) return cache.get(glob);
  let re = '';
  let i = 0;
  let inGroup = false;
  while (i < glob.length) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        // `**/` matches zero or more directories; trailing `**` matches everything.
        if (glob[i + 2] === '/') {
          re += '(?:[^/]*(?:/|$))*';
          i += 3;
          continue;
        }
        re += '.*';
        i += 2;
        continue;
      }
      re += '[^/]*';
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '{') {
      inGroup = true;
      re += '(?:';
    } else if (c === '}' && inGroup) {
      inGroup = false;
      re += ')';
    } else if (c === ',' && inGroup) {
      re += '|';
    } else if ('.+^$()[]|\\'.includes(c)) {
      re += '\\' + c;
    } else {
      re += c;
    }
    i += 1;
  }
  const compiled = new RegExp(`^${re}$`);
  cache.set(glob, compiled);
  return compiled;
}

export function matchGlob(glob, relPath) {
  return globToRegExp(glob).test(relPath);
}

export function matchAny(globs, relPath) {
  if (!globs || globs.length === 0) return false;
  return globs.some((g) => matchGlob(g, relPath));
}
