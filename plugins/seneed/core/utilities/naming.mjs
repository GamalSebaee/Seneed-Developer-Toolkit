// Identifier and file-name case conventions shared by every engineering pack.

export const CASE_STYLES = ['snake_case', 'PascalCase', 'camelCase', 'kebab-case', 'SCREAMING_SNAKE_CASE', 'lowercase'];

const patterns = {
  snake_case: /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/,
  PascalCase: /^[A-Z][a-zA-Z0-9]*$/,
  camelCase: /^[a-z][a-zA-Z0-9]*$/,
  'kebab-case': /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/,
  SCREAMING_SNAKE_CASE: /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/,
  lowercase: /^[a-z][a-z0-9]*$/,
};

export function matchesCase(name, style) {
  const re = patterns[style];
  if (!re) throw new Error(`Unknown naming style: ${style}`);
  return re.test(name);
}

/** Returns the most specific style a name satisfies, or "mixed". */
export function detectCase(name) {
  if (patterns.lowercase.test(name)) return 'lowercase';
  if (patterns.snake_case.test(name)) return 'snake_case';
  if (patterns['kebab-case'].test(name)) return 'kebab-case';
  if (patterns.SCREAMING_SNAKE_CASE.test(name)) return 'SCREAMING_SNAKE_CASE';
  if (patterns.PascalCase.test(name)) return 'PascalCase';
  if (patterns.camelCase.test(name)) return 'camelCase';
  return 'mixed';
}

/** A lowercase single word satisfies snake_case, kebab-case and camelCase alike. */
export function satisfiesCase(name, style) {
  if (style === 'snake_case' || style === 'kebab-case' || style === 'camelCase') {
    if (patterns.lowercase.test(name)) return true;
  }
  return matchesCase(name, style);
}

function words(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_\-.]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

export function toCase(name, style) {
  const w = words(name);
  switch (style) {
    case 'snake_case':
      return w.join('_');
    case 'kebab-case':
      return w.join('-');
    case 'SCREAMING_SNAKE_CASE':
      return w.join('_').toUpperCase();
    case 'PascalCase':
      return w.map((x) => x[0].toUpperCase() + x.slice(1)).join('');
    case 'camelCase':
      return w.map((x, i) => (i === 0 ? x : x[0].toUpperCase() + x.slice(1))).join('');
    case 'lowercase':
      return w.join('');
    default:
      throw new Error(`Unknown naming style: ${style}`);
  }
}

/** Splits "lib/a/customer_bloc.g.dart" into { dir, base: "customer_bloc", ext: ".g.dart", stem: "customer_bloc.g" }. */
export function splitFileName(relPath) {
  const idx = relPath.lastIndexOf('/');
  const dir = idx >= 0 ? relPath.slice(0, idx) : '';
  const file = idx >= 0 ? relPath.slice(idx + 1) : relPath;
  const dot = file.indexOf('.');
  const lastDot = file.lastIndexOf('.');
  return {
    dir,
    file,
    base: dot > 0 ? file.slice(0, dot) : file,
    stem: lastDot > 0 ? file.slice(0, lastDot) : file,
    ext: dot > 0 ? file.slice(dot) : '',
    lastExt: lastDot > 0 ? file.slice(lastDot) : '',
  };
}

/** Levenshtein distance, used for "did you mean" suggestions. */
export function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[m][n];
}

export function closest(input, candidates, maxDistance = 3) {
  let best = null;
  let bestD = Infinity;
  for (const c of candidates) {
    const d = c.startsWith(input) || input.startsWith(c) ? Math.min(1, editDistance(input, c)) : editDistance(input, c);
    if (d < bestD) {
      best = c;
      bestD = d;
    }
  }
  return bestD <= maxDistance ? best : null;
}
