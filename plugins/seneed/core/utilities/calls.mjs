// Balanced-bracket helpers for extracting call arguments from comment-free
// source (strings kept). Shared by API extractors for Dart, Kotlin and Swift.

const OPEN = { '(': ')', '[': ']', '{': '}', '<': '>' };

/** Index just after the string literal starting at i (handles ', ", ''' and """; escapes). */
export function skipString(src, i) {
  const q = src[i];
  const triple = src.startsWith(q.repeat(3), i);
  const delim = triple ? q.repeat(3) : q;
  let j = i + delim.length;
  while (j < src.length) {
    if (src[j] === '\\') {
      j += 2;
      continue;
    }
    if (src.startsWith(delim, j)) return j + delim.length;
    if (!triple && src[j] === '\n') return j;
    j++;
  }
  return j;
}

/**
 * Given the index of an opening bracket, returns { inner, end } where inner is
 * the text between the brackets and end the index after the closing one.
 * `<` is only treated as a bracket when `angle` is true.
 */
export function balanced(src, open, { angle = false } = {}) {
  const stack = [OPEN[src[open]]];
  let j = open + 1;
  while (j < src.length && stack.length) {
    const c = src[j];
    if (c === "'" || c === '"') {
      j = skipString(src, j);
      continue;
    }
    if (c === '(' || c === '[' || c === '{' || (angle && c === '<')) stack.push(OPEN[c]);
    else if (c === stack.at(-1)) stack.pop();
    j++;
  }
  return { inner: src.slice(open + 1, j - 1), end: j };
}

/** Splits an argument list at top-level commas. */
export function splitTopLevel(text, sep = ',') {
  const out = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "'" || c === '"') {
      const e = skipString(text, i);
      cur += text.slice(i, e);
      i = e - 1;
      continue;
    }
    if ('([{'.includes(c)) depth++;
    if (')]}'.includes(c)) depth--;
    if (c === '<' && /[\w>]$/.test(cur.trimEnd()) === false) {
      /* comparison, ignore */
    }
    if (c === sep && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Splits arguments into { positional: [], named: { name: expr } } (Dart/Kotlin/Swift `name: value`). */
export function parseArgs(inner) {
  const positional = [];
  const named = {};
  for (const a of splitTopLevel(inner)) {
    const m = a.match(/^([A-Za-z_]\w*)\s*:(?!:)\s*([\s\S]*)$/);
    if (m && !/^['"]/.test(a)) named[m[1]] = m[2].trim();
    else if (a) positional.push(a);
  }
  return { positional, named };
}

export function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}
