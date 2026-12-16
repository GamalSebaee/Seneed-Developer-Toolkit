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

/** Annotations / attributes written directly before a declaration: `@Reducer\npublic ` -> "@Reducer". */
export function annotationsBefore(code, index) {
  const head = code.slice(Math.max(0, index - 400), index);
  return head.match(/(?:@[\w.:]+(?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))?\s*)+$/)?.[0].trim() ?? '';
}

/**
 * The rest of a type declaration after its name, up to its body: generics, constructor parameters and
 * supertypes, even over several lines. Returns { header, supertypes: ["ViewModel", ...] }.
 */
export function typeHeader(code, from, { language }) {
  let depth = 0;
  let i = from;
  for (; i < code.length && i < from + 4000; i++) {
    const c = code[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (depth === 0 && (c === '{' || c === '}' || c === ';' || c === '=')) {
      if (c === '=' && code[i + 1] === '=') i++; // `where Self == Color`
      else break;
    } else if (depth === 0 && c === '\n') {
      const next = code.slice(i).match(/^\s*(\S+)/)?.[1] ?? '';
      const before = code.slice(from, i).trimEnd();
      // A declaration continues on the next line only when one side says so.
      if (!/^(?:[:,({]|where\b|constructor\b|@Inject\b|extends\b|implements\b|internal\b|private\b)/.test(next) && !/[:,&]$/.test(before)) break;
    }
  }
  const header = code.slice(from, i);
  // Blank bracket contents so `constructor(a: B)` does not look like a supertype list.
  let flat = '';
  depth = 0;
  for (const c of header) {
    if (c === '(' || c === '<' || c === '[') depth++;
    if (depth === 0) flat += c === '\n' ? ' ' : c;
    if ((c === ')' || c === '>' || c === ']') && depth > 0) depth--;
  }
  const list = language === 'java' ? [...flat.matchAll(/\b(?:extends|implements)\s+([\w.,\s]+?)(?=\b(?:extends|implements|permits)\b|$)/g)].map((m) => m[1]).join(',') : flat.match(/:\s*([\s\S]*)$/)?.[1].replace(/\bwhere\b[\s\S]*$/, '') ?? '';
  const supertypes = list.split(/[,&]/).map((s) => s.trim().replace(/^@\w+\s+|^(?:any|nonisolated)\s+/g, '').split(/[\s(]/)[0].split('.').pop()).filter((s) => /^\w+$/.test(s));
  return { header, supertypes };
}
