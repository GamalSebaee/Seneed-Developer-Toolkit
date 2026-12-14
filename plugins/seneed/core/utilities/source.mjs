// Comment/string stripping for C-family languages (Kotlin, Java, Swift,
// Objective-C). Produces `code` with comments and string contents blanked and
// newlines preserved, so declaration/import matching ignores commented-out or
// quoted text and line numbers stay exact. Block comments may nest (Kotlin, Swift).

/** keepStrings: blank comments only, leaving string literals intact (API extractors read literal paths). */
export function stripCLike(src, { nestedComments = true, tripleQuotes = true, charLiterals = true, keepStrings = false } = {}) {
  const n = src.length;
  let code = '';
  let i = 0;
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];
    if (c === '/' && c2 === '/') {
      let j = i;
      while (j < n && src[j] !== '\n') j++;
      code += blank(src.slice(i, j));
      i = j;
      continue;
    }
    if (c === '/' && c2 === '*') {
      let depth = 0;
      let j = i;
      while (j < n) {
        if (src[j] === '/' && src[j + 1] === '*') {
          depth = nestedComments ? depth + 1 : 1;
          j += 2;
        } else if (src[j] === '*' && src[j + 1] === '/') {
          depth--;
          j += 2;
          if (depth <= 0) break;
        } else j++;
      }
      code += blank(src.slice(i, j));
      i = j;
      continue;
    }
    if (c === '"') {
      const triple = tripleQuotes && src.startsWith('"""', i);
      const delim = triple ? '"""' : '"';
      let j = i + delim.length;
      while (j < n) {
        if (!triple && src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src.startsWith(delim, j)) {
          j += delim.length;
          break;
        }
        if (!triple && src[j] === '\n') break;
        j++;
      }
      const lit = src.slice(i, j);
      code += keepStrings ? lit : lit[0] + blank(lit.slice(1, -1)) + (lit.length > 1 ? lit[lit.length - 1] : '');
      i = j;
      continue;
    }
    if (charLiterals && c === "'") {
      const m = src.slice(i, i + 8).match(/^'(?:\\.[^']*|[^'\\\n])'/);
      if (m) {
        code += keepStrings ? m[0] : "'" + blank(m[0].slice(1, -1)) + "'";
        i += m[0].length;
        continue;
      }
    }
    code += c;
    i++;
  }
  return code;
}

export function lineAt(text, index) {
  return text.slice(0, index).split('\n').length;
}
