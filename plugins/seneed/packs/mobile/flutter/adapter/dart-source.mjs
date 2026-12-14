// Lightweight Dart source scanner. A real tokenizer pass removes comments
// (including nested block comments) and blanks string contents, so directive
// and declaration matching never sees code that is commented out or quoted.
// It is deliberately not a full parser: it extracts directives and top-level
// type declarations, which is what naming, role and layering rules need.

/**
 * Returns { code, noComments }:
 *  - noComments: comments replaced by spaces, strings kept (for directives)
 *  - code: comments and string contents replaced by spaces (for declarations)
 * Newlines are preserved in both so line numbers stay correct.
 */
export function scanDart(src) {
  const n = src.length;
  let noComments = '';
  let code = '';
  let i = 0;
  const blank = (s) => s.replace(/[^\n]/g, ' ');

  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];
    // line comment
    if (c === '/' && c2 === '/') {
      let j = i;
      while (j < n && src[j] !== '\n') j++;
      const s = blank(src.slice(i, j));
      noComments += s;
      code += s;
      i = j;
      continue;
    }
    // nested block comment
    if (c === '/' && c2 === '*') {
      let depth = 0;
      let j = i;
      while (j < n) {
        if (src[j] === '/' && src[j + 1] === '*') {
          depth++;
          j += 2;
        } else if (src[j] === '*' && src[j + 1] === '/') {
          depth--;
          j += 2;
          if (depth === 0) break;
        } else j++;
      }
      const s = blank(src.slice(i, j));
      noComments += s;
      code += s;
      i = j;
      continue;
    }
    // strings: r'..', '..', "..", '''..''', """.."""
    const isRaw = (c === 'r' || c === 'R') && (c2 === "'" || c2 === '"') && !/[\w$]/.test(src[i - 1] ?? '');
    if (c === "'" || c === '"' || isRaw) {
      const start = i;
      if (isRaw) i++;
      const q = src[i];
      const triple = src[i + 1] === q && src[i + 2] === q;
      const delim = triple ? q.repeat(3) : q;
      let j = i + delim.length;
      while (j < n) {
        if (!isRaw && src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src.startsWith(delim, j)) {
          j += delim.length;
          break;
        }
        if (!triple && src[j] === '\n') break; // unterminated single-line string
        if (!isRaw && src[j] === '$' && src[j + 1] === '{') {
          // skip interpolation with brace depth
          let depth = 1;
          j += 2;
          while (j < n && depth > 0) {
            if (src[j] === '{') depth++;
            else if (src[j] === '}') depth--;
            j++;
          }
          continue;
        }
        j++;
      }
      const lit = src.slice(start, j);
      noComments += lit;
      // keep quotes so the shape remains, blank contents
      code += lit.length >= 2 ? lit[0] + blank(lit.slice(1, -1)) + lit[lit.length - 1] : blank(lit);
      i = j;
      continue;
    }
    noComments += c;
    code += c;
    i++;
  }
  return { code, noComments };
}

const DIRECTIVE_RE = /^[ \t]*(import|export|part(?:[ \t]+of)?)[ \t]+(['"])([^'"\n]+)\2/gm;

/** Directives with line numbers: [{ kind: import|export|part|part of, uri, line }] */
export function parseDirectives(noComments) {
  const out = [];
  DIRECTIVE_RE.lastIndex = 0;
  let m;
  while ((m = DIRECTIVE_RE.exec(noComments)) !== null) {
    const line = noComments.slice(0, m.index).split('\n').length;
    out.push({ kind: m[1].replace(/\s+/g, ' '), uri: m[3], line });
  }
  return out;
}

const DECL_RE = /(^|[\s;}])((?:(?:abstract|sealed|base|final|interface|mixin)\s+)*)(class|mixin|enum|extension\s+type|extension|typedef)\s+([A-Za-z_$][\w$]*)/g;

function parseClause(header, keyword) {
  const re = new RegExp(`\\b${keyword}\\s+([\\s\\S]*?)(?=\\b(?:extends|with|implements|on)\\b|$)`);
  const m = header.match(re);
  if (!m) return [];
  // split on commas at depth 0 of <>
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of m[1]) {
    if (ch === '<') depth++;
    if (ch === '>') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts.filter(Boolean);
}

/** Top-level-ish type declarations: [{ name, kind, modifiers, line, extends, with, implements }] */
export function parseDeclarations(code) {
  const out = [];
  DECL_RE.lastIndex = 0;
  let m;
  while ((m = DECL_RE.exec(code)) !== null) {
    const kind = m[3].replace(/\s+/g, ' ');
    const name = m[4];
    if (kind === 'extension' && name === 'type') continue;
    const at = m.index + m[1].length;
    const line = code.slice(0, at).split('\n').length;
    const headerEnd = code.slice(at).search(/[{;=]/);
    const header = headerEnd >= 0 ? code.slice(at, at + headerEnd) : code.slice(at, at + 300);
    const afterName = header.slice(header.indexOf(name) + name.length).replace(/^<[^{]*?>/, '');
    const ext = parseClause(afterName, 'extends');
    out.push({
      name,
      kind,
      modifiers: m[2].trim() ? m[2].trim().split(/\s+/) : [],
      line,
      extends: ext[0] ?? null,
      with: parseClause(afterName, 'with'),
      implements: parseClause(afterName, 'implements'),
    });
  }
  return out;
}

const baseName = (t) => (t ?? '').replace(/<[\s\S]*$/, '').trim();

/**
 * Component role of a declaration. Roles are the keys used by
 * standards.naming.suffixes and standards.structure.placement.
 */
export function roleOf(decl) {
  const { name } = decl;
  if (name.startsWith('_')) return null;
  const ext = baseName(decl.extends);
  const impl = decl.implements.map(baseName);
  if (ext === 'Bloc') return 'bloc';
  if (ext === 'Cubit' || ext === 'HydratedCubit') return 'cubit';
  if (['StateNotifier', 'Notifier', 'AsyncNotifier', 'ChangeNotifier'].includes(ext)) return 'notifier';
  if (/(Screen|Page)$/.test(name) && /Widget$|^State$/.test(ext ?? '')) return 'screen';
  if (['StatelessWidget', 'StatefulWidget', 'ConsumerWidget', 'ConsumerStatefulWidget', 'HookWidget', 'HookConsumerWidget'].includes(ext)) {
    return /(Screen|Page)$/.test(name) ? 'screen' : 'widget';
  }
  if (/Event$/.test(name)) return 'event';
  if (/State$/.test(name) && ext !== 'State') return 'state';
  if (/(Repository|RepositoryImpl)$/.test(name) || impl.some((i) => /Repository$/.test(i))) return 'repository';
  if (/(DataSource|Datasource|DataSourceImpl)$/.test(name) || impl.some((i) => /DataSource$/.test(i))) return 'datasource';
  if (/(UseCase|Usecase)$/.test(name)) return 'usecase';
  if (/Model$/.test(name)) return 'model';
  if (/Entity$/.test(name)) return 'entity';
  if (/Service$/.test(name)) return 'service';
  return null;
}

/** File classification: declarations, roles and the file's primary role. */
export function classifyDart(content, relPath) {
  const { code } = scanDart(content);
  const declarations = parseDeclarations(code).map((d) => ({ ...d, role: roleOf(d) }));
  const file = relPath.slice(relPath.lastIndexOf('/') + 1).replace(/\.dart$/, '');
  const toSnake = (s) =>
    s
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
      .toLowerCase();
  const publicDecls = declarations.filter((d) => !d.name.startsWith('_'));
  const named = publicDecls.find((d) => toSnake(d.name) === file.toLowerCase() || d.name === file);
  const primary = (named?.role ? named : null) ?? publicDecls.find((d) => d.role) ?? null;
  return {
    declarations,
    roles: [...new Set(declarations.map((d) => d.role).filter(Boolean))],
    primary_role: primary?.role ?? null,
    primary_declaration: primary?.name ?? publicDecls[0]?.name ?? null,
  };
}
