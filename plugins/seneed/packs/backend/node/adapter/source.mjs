// JavaScript / TypeScript reading: comments, quoted text, template text and regular expressions are blanked so that
// matching never sees code that is commented out or quoted. Not a full parser.

const blank = (s) => s.replace(/[^\n]/g, ' ');

/** { code, strings }: without comments and text, and without comments only. Same length and lines as the source. */
export function scanJs(src) {
  let code = '';
  let strings = '';
  let i = 0;
  let last = ''; // last significant character, to tell a division from a regular expression
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const two = src.slice(i, i + 2);
    if (two === '//' || two === '/*') {
      const end = two === '//' ? src.indexOf('\n', i) : src.indexOf('*/', i + 2) + 2;
      const j = end < (two === '//' ? 0 : 2) ? n : end;
      const s = blank(src.slice(i, j));
      code += s;
      strings += s;
      i = j;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') j += 2;
        else if (src[j] === c) {
          j++;
          break;
        } else if (c !== '`' && src[j] === '\n') break;
        else if (c === '`' && src[j] === '$' && src[j + 1] === '{') {
          let depth = 1;
          j += 2;
          while (j < n && depth) {
            if (src[j] === '{') depth++;
            if (src[j] === '}') depth--;
            j++;
          }
        } else j++;
      }
      const s = src.slice(i, j);
      strings += s;
      code += s.length > 1 ? s[0] + blank(s.slice(1, -1)) + s.at(-1) : s;
      last = c;
      i = j;
      continue;
    }
    if (c === '/' && /[=(,:;!&|?{}[\n]|^$/.test(last)) {
      const m = src.slice(i).match(/^\/(?![*/])(?:[^\\/[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/);
      if (m) {
        code += `/${blank(m[0].slice(1, -1))}/`;
        strings += m[0];
        last = '/';
        i += m[0].length;
        continue;
      }
    }
    code += c;
    strings += c;
    if (!/\s/.test(c)) last = c;
    i++;
  }
  return { code, strings };
}
