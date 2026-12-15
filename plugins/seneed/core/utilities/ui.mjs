// Building blocks shared by the platform UI extractors (Flutter, Android, iOS).
// An extractor fills a UiFacts; modules/ui turns those facts into tokens, screens and
// problems the same way for every platform.

/**
 * tokens: named values        { kind, name, value, reference?, theme?, details?, file, line }
 * uses:   places using style  { kind, token | value, details?, owner, file, line }
 * types:  UI building blocks  { name, kind, screen: { confidence, evidence } | null, calls, opens, elements, texts, file, line }
 * routes: { route, name?, targets, file, line }
 * kind of tokens and uses: color | text_style | spacing | radius | elevation | shadow
 */
export class UiFacts {
  constructor(technology) {
    Object.assign(this, { technology, tokens: [], uses: [], types: [], routes: [], themes: [], fonts: [], icons: [], images: [], image_files: [], start: [], notes: [] });
  }

  token(kind, name, value, at, extra = {}) {
    if (!this.tokens.some((t) => t.kind === kind && t.name === name && t.theme === extra.theme && t.file === at.file && t.line === at.line)) this.tokens.push({ kind, name, value, ...extra, ...at });
  }

  use(kind, fields, owner, at) {
    this.uses.push({ kind, ...fields, owner: owner ?? null, ...at });
  }

  type(fields) {
    const t = { screen: null, calls: [], opens: [], elements: [], texts: [], ...fields };
    const same = this.types.find((x) => x.name === t.name);
    if (same) {
      this.note(`Two types are named ${t.name} (${same.file} and ${t.file}); their details may be mixed.`);
      return same;
    }
    this.types.push(t);
    return t;
  }

  font(family, source, at, extra = {}) {
    if (family) this.fonts.push({ family, source, files: [], weights: [], ...at, ...extra });
  }

  note(text) {
    if (!this.notes.includes(text)) this.notes.push(text);
  }
}

/** One source file. `code` has comments and string contents blanked; `raw` keeps the strings. Both have the same length. */
export class Source {
  constructor(rel, code, raw) {
    Object.assign(this, { rel, code, raw, breaks: [] });
    for (let i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) this.breaks.push(i);
  }

  at(index) {
    let lo = 0;
    let hi = this.breaks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.breaks[mid] < index) lo = mid + 1;
      else hi = mid;
    }
    return { file: this.rel, line: lo + 1 };
  }

  /** Range inside the bracket at `open`: { start, end } (end = index of the closing bracket). */
  span(open) {
    const close = { '(': ')', '[': ']', '{': '}' };
    const stack = [];
    for (let i = open; i < this.code.length; i++) {
      const c = this.code[i];
      if (close[c]) stack.push(close[c]);
      else if (c === stack.at(-1)) {
        stack.pop();
        if (!stack.length) return { start: open + 1, end: i };
      }
    }
    return { start: open + 1, end: this.code.length };
  }

  /** Arguments in a range: [{ name, start, end, text }]. `sep` is ':' (Dart, Swift) or '=' (Kotlin). */
  args({ start, end }, sep = ':') {
    const out = [];
    let depth = 0;
    let from = start;
    const push = (to) => {
      const text = this.code.slice(from, to);
      if (!text.trim()) return;
      const m = text.match(sep === '=' ? /^\s*([A-Za-z_]\w*)\s*=(?!=)\s*/ : /^\s*([A-Za-z_]\w*)\s*:(?!:)\s*/);
      const s = from + (m ? m[0].length : text.length - text.trimStart().length);
      out.push({ name: m?.[1] ?? null, start: s, end: to, text: this.raw.slice(s, to).trim() });
    };
    for (let i = start; i < end; i++) {
      const c = this.code[i];
      if (c === '(' || c === '[' || c === '{') depth++;
      else if (c === ')' || c === ']' || c === '}') depth--;
      else if (c === ',' && depth === 0) {
        push(i);
        from = i + 1;
      }
    }
    push(end);
    return out;
  }

  /** Named arguments only, by name. */
  named(range, sep) {
    return Object.fromEntries(this.args(range, sep).filter((a) => a.name).map((a) => [a.name, a]));
  }

  /** Calls fn(match, index, lastIndex) for every match of `re` in the code; lastIndex is the match's last character. */
  each(re, fn, { start = 0, end = this.code.length } = {}) {
    const g = new RegExp(re.source, `${re.flags.replace('g', '')}g`);
    g.lastIndex = start;
    let m;
    while ((m = g.exec(this.code)) !== null && m.index < end) fn(m, m.index, m.index + m[0].length - 1);
  }
}

// ---------------------------------------------------------------- colors
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();

/** CSS order: #RRGGBB, or #RRGGBBAA when not fully opaque. */
export function rgba(r, g, b, a = 1) {
  return `#${hex2(r)}${hex2(g)}${hex2(b)}${a >= 1 ? '' : hex2(a * 255)}`;
}

/** AARRGGBB digits, as written in Dart, Kotlin and Android XML. */
export function fromArgb(digits) {
  const d = digits.padStart(8, '0').toUpperCase();
  return `#${d.slice(2)}${d.startsWith('FF') ? '' : d.slice(0, 2)}`;
}

const doubled = (digits) => [...digits].map((c) => c + c).join('');

/** Android resource color: #RGB, #ARGB, #RRGGBB or #AARRGGBB. */
export function fromResourceHex(text) {
  const m = String(text).trim().match(/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (!m) return null;
  const d = m[1].length <= 4 ? doubled(m[1]) : m[1];
  return d.length === 6 ? `#${d.toUpperCase()}` : fromArgb(d);
}

/** Web-style hex used by Swift helpers: RGB, RRGGBB or RRGGBBAA. */
export function fromWebHex(text) {
  const m = String(text).trim().match(/^(?:#|0x)?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (!m) return null;
  const d = (m[1].length === 3 ? doubled(m[1]) : m[1]).toUpperCase();
  return `#${d.length === 8 && d.endsWith('FF') ? d.slice(0, 6) : d}`;
}

const channels = (h) => [1, 3, 5, 7].map((i) => (h.length > i ? parseInt(h.slice(i, i + 2), 16) : 255));

/** True for two different values that a person cannot tell apart. */
export function nearlySame(a, b) {
  if (a === b) return false;
  const [x, y] = [channels(a), channels(b)];
  return x[3] === y[3] && x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0) <= 8;
}

// ---------------------------------------------------------------- text
export const unquote = (s) => String(s ?? '').trim().match(/^(?:const\s+)?@?(['"]{3}|['"])([\s\S]*?)\1$/)?.[2] ?? null;

/** 16, 16.0, 16.dp, 16.sp, "16dp" -> 16; anything else -> null. */
export function numberOf(s) {
  const m = String(s ?? '').trim().match(/^(-?\d+(?:\.\d+)?)(?:\s*\.?\s*(?:sp|dp|dip|px|pt|f|F))?$/);
  return m ? Number(m[1]) : null;
}

/** Spacing, radius or elevation, judged by the names a developer gave the value. */
export function dimensionKind(name, owner = '') {
  if (/radius|corner|rounded/i.test(`${owner} ${name}`)) return 'radius';
  if (/elevation/i.test(name)) return 'elevation';
  if (/icon|font|text|image|width|height/i.test(name)) return null;
  return /spac|padding|margin|gap|inset|dimen|size/i.test(`${owner} ${name}`) ? 'spacing' : null;
}

export function describeStyle(d) {
  return [d.font, d.size !== undefined ? String(d.size) : null, d.weight, d.italic ? 'italic' : null].filter(Boolean).join(' ') || 'text style';
}

/** '/orders/$id', 'orders/{id}' and 'orders/\(id)' -> '/orders/:id', so links and route declarations compare equal. */
export function normalizeRoute(route) {
  return String(route)
    .replace(/\\\(([^)]*)\)|\$\{([^}]*)\}|\$(\w+)|\{([^}]*)\}/g, (_, a, b, c, d) => `:${(a ?? b ?? c ?? d).split('.').pop().replace(/\W/g, '') || 'value'}`)
    .replace(/\?.*$/, '');
}

export function sameRoute(link, declared) {
  const [a, b] = [link, declared].map((r) => normalizeRoute(r).replace(/^\/|\/$/g, '').split('/'));
  return a.length === b.length && a.every((s, i) => s === b[i] || b[i].startsWith(':'));
}

/** Names of the types constructed in a range: OrderTile(...), const OrderListPage() */
export function constructed(source, range) {
  const out = [];
  source.each(/(?<![\w.$@])(_?[A-Z]\w*)(?:\.\w+)?\s*(?:<[^<>()]*(?:<[^<>()]*>)?[^<>()]*>)?\s*\(/, (m) => !out.includes(m[1]) && out.push(m[1]), range);
  return out;
}

/** Adds to a list without repeating. */
export function addTo(list, value, max = Infinity) {
  if (value && !list.includes(value) && list.length < max) list.push(value);
}
