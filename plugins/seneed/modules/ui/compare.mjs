// /seneed:ui compare: the colors, text styles, spacing and corners of a design against the code.
//
// The design comes from a file: design tokens (W3C format, also what `ui report` writes), a Figma variables export, or a
// simple list of names and values, which is what Figma's own tools return for a selection.
import { describeStyle, fromWebHex, nearlySame, rgba } from '../../core/utilities/ui.mjs';

const GROUPS = { color: 'colors', text_style: 'text_styles', spacing: 'spacing', radius: 'radius' };
const WEIGHTS = { thin: 100, extralight: 200, light: 300, regular: 400, normal: 400, medium: 500, semibold: 600, demibold: 600, bold: 700, extrabold: 800, black: 900 };

/** "Brand / Primary 500" and "AppColors.brandPrimary500" end in the same words. */
const words = (name) => String(name).replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const GENERIC = new Set('color colors colour app theme asset brand palette sys ref md style styles text typography font spacing space radius corner size dimen token tokens light dark mode'.split(' '));
const core = (name) => {
  const w = words(name);
  const kept = w.filter((x) => !GENERIC.has(x));
  return (kept.length ? kept : w.slice(-1)).join('');
};

const weight = (w) => {
  const s = String(w ?? '').toLowerCase().replace(/^fontweight\.?|[\s_-]/g, '').replace(/^w(?=\d)/, '');
  return /^\d+$/.test(s) ? Number(s) : WEIGHTS[s] ?? null;
};
const number = (v) => {
  const n = typeof v === 'object' && v ? Number(v.value) : Number(String(v ?? '').replace(/(?:px|pt|dp|sp)$/, ''));
  return Number.isFinite(n) ? n : null;
};
const color = (v) => {
  if (typeof v === 'object' && v && 'r' in v) return rgba(v.r * 255, v.g * 255, v.b * 255, v.a ?? 1);
  if (typeof v === 'object' && v?.components) return rgba(...v.components.map((x) => x * 255), v.alpha ?? 1);
  const m = String(v).match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+)(%?))?\s*\)$/i);
  if (m) return rgba(Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4]) / (m[5] ? 100 : 1));
  return /^#/.test(String(v).trim()) ? fromWebHex(String(v).trim()) : null;
};
const style = (v) => {
  // Figma returns a text: Font(family: "Inter", style: Bold, size: 22, weight: 700, lineHeight: 28)
  const o = typeof v === 'string' ? Object.fromEntries([...v.matchAll(/(\w+)\s*:\s*"?([^",)]+)"?/g)].map((m) => [m[1], m[2].trim()])) : v;
  const family = o.fontFamily ?? o.family;
  const out = { font: Array.isArray(family) ? family[0] : family, size: number(o.fontSize ?? o.size), weight: weight(o.fontWeight ?? o.weight ?? o.style) };
  return out.size === null && !out.font ? null : out;
};

function kindOf(name, type) {
  if (/^(?:dimension|number|float|spacing)$/i.test(type ?? '')) return /radius|corner|round/i.test(name) ? 'radius' : /spac|gap|padding|margin|inset/i.test(name) ? 'spacing' : null;
  return null;
}

/** [{ kind, name, value | details, theme }] from any of the supported formats. Throws when nothing is recognised. */
export function readDesign(doc) {
  const out = [];
  const add = (name, type, value, theme = null) => {
    const t = String(type ?? '').toLowerCase();
    const c = t && t !== 'color' ? null : color(value);
    if (c) return out.push({ kind: 'color', name, value: c, theme });
    if (t === 'typography' || (typeof value === 'string' && /^Font\(/.test(value)) || (typeof value === 'object' && value && ('fontSize' in value || 'fontFamily' in value))) {
      const details = style(value);
      return details && out.push({ kind: 'text_style', name, details, theme });
    }
    const n = number(value);
    const kind = n === null ? null : kindOf(name, t || 'number');
    return kind && out.push({ kind, name, value: n, theme });
  };

  // Figma REST API or plugin export: variables with a value for each mode, and links to other variables.
  const variables = doc.meta?.variables ?? doc.variables;
  if (variables && typeof variables === 'object') {
    const list = Array.isArray(variables) ? variables : Object.values(variables);
    const collections = doc.meta?.variableCollections ?? doc.variableCollections ?? {};
    const modes = new Map((Array.isArray(collections) ? collections : Object.values(collections)).flatMap((c) => (c.modes ?? []).map((m) => [m.modeId, m.name])));
    const byId = new Map(list.map((v) => [v.id, v]));
    const follow = (v, mode, depth = 0) => {
      const value = v?.valuesByMode?.[mode] ?? Object.values(v?.valuesByMode ?? {})[0];
      return value?.type === 'VARIABLE_ALIAS' && depth < 8 ? follow(byId.get(value.id), mode, depth + 1) : value;
    };
    for (const v of list) {
      for (const mode of Object.keys(v.valuesByMode ?? {})) {
        const label = modes.get(mode) ?? mode;
        add(v.name, v.resolvedType, follow(v, mode), /dark|night/i.test(label) ? 'dark' : null);
      }
    }
    return out;
  }

  // Design tokens: { color: { brand: { $type, $value } } }, with links such as "{color.blue.500}".
  const flat = [];
  const visit = (node, path, type) => {
    if (!node || typeof node !== 'object') return;
    const own = node.$type ?? node.type ?? type;
    const value = node.$value ?? (typeof node.type === 'string' ? node.value : undefined);
    if (value !== undefined) return void flat.push({ name: path.join('.'), type: own, value });
    for (const [k, v] of Object.entries(node)) if (!k.startsWith('$')) visit(v, [...path, k], own);
  };
  visit(doc, [], undefined);
  if (flat.length) {
    const byName = new Map(flat.map((t) => [t.name, t]));
    for (const t of flat) {
      let value = t.value;
      for (let i = 0; i < 8 && /^\{[^}]+\}$/.test(String(value)); i++) value = byName.get(String(value).slice(1, -1))?.value;
      add(t.name, t.type, value, /(^|[._-])dark([._-]|$)/i.test(t.name) ? 'dark' : null);
    }
    return out;
  }

  // { "Brand/Primary": "#1E88E5", "Title/Large": "Font(family: \"Inter\", size: 22, ...)" }
  for (const [name, value] of Object.entries(doc)) if (['string', 'number'].includes(typeof value)) add(name, null, value, /(^|[/._-])dark([/._-]|$)/i.test(name) ? 'dark' : null);
  return out;
}

const shown = (t) => (t.kind === 'text_style' ? describeStyle({ font: t.details.font, size: t.details.size ?? undefined, weight: t.details.weight }) : String(t.value));

function sameValue(kind, a, b) {
  if (kind !== 'text_style') return a.value === b.value;
  const [x, y] = [a.details ?? {}, b.details ?? {}];
  const font = (s) => String(s ?? '').toLowerCase().replace(/[\s_-]/g, '');
  return (number(x.size) === null || number(y.size) === null || number(x.size) === number(y.size)) && (weight(x.weight) ?? 400) === (weight(y.weight) ?? 400) && (!x.font || !y.font || font(x.font) === font(y.font));
}

/** app: one entry of the UI index. Compares by name first, then by value. */
export function compareDesign(design, app) {
  const results = [];
  for (const [kind, group] of Object.entries(GROUPS)) {
    const wanted = design.filter((d) => d.kind === kind);
    if (!wanted.length) continue;
    const code = app[group].named.map((t) => ({ ...t, kind, theme: t.theme === 'dark' ? 'dark' : null })).filter((t) => (kind === 'text_style' ? t.details : t.value !== null && t.value !== undefined));
    const taken = new Set();
    for (const d of wanted) {
      const theme = code.filter((c) => c.theme === d.theme);
      const named = theme.filter((c) => core(c.name) === core(d.name));
      const same = named.find((c) => sameValue(kind, d, c));
      const add = (status, c, message) => results.push({ status, kind, design: d.name, design_value: shown(d), theme: d.theme, code: c?.name ?? null, code_value: c ? shown({ ...c, kind }) : null, source: c?.source ?? null, message });
      if (same) {
        named.forEach((c) => taken.add(c));
        add('same', same, null);
        continue;
      }
      if (named.length) {
        named.forEach((c) => taken.add(c));
        add('different', named[0], `${named[0].name} is ${shown({ ...named[0], kind })} in the code and ${shown(d)} in the design.`);
        continue;
      }
      const equal = theme.find((c) => sameValue(kind, d, c));
      if (equal) {
        taken.add(equal);
        add('other_name', equal, `The design calls it "${d.name}", the code calls it ${equal.name}.`);
        continue;
      }
      const near = kind === 'color' ? theme.find((c) => /^#/.test(String(c.value)) && nearlySame(c.value, d.value)) : null;
      const literal = app[group].hard_coded.find((h) => (kind === 'text_style' ? sameValue(kind, d, h) : h.value === d.value));
      add('missing', near ?? null, literal ? `"${d.name}" (${shown(d)}) has no name in the code, but the value is written directly ${literal.uses} time(s), for example at ${literal.places[0]}.` : near ? `"${d.name}" (${shown(d)}) is not in the code. ${near.name} (${near.value}) is almost the same.` : `"${d.name}" (${shown(d)}) is not in the code.`);
    }
    for (const c of code) if (!taken.has(c) && !c.reference) results.push({ status: 'only_in_code', kind, design: null, design_value: null, theme: c.theme, code: c.name, code_value: shown({ ...c, kind }), source: c.source, message: `${c.name} (${shown({ ...c, kind })}) is not in the design.` });
  }
  const count = (s) => results.filter((r) => r.status === s).length;
  return { summary: { design_values: design.length, same: count('same'), different: count('different'), other_name: count('other_name'), missing: count('missing'), only_in_code: count('only_in_code') }, results };
}

export function compareText(res) {
  const s = res.summary;
  const label = { different: 'DIFFERENT', missing: 'MISSING', other_name: 'NAME', only_in_code: 'CODE ONLY' };
  return [
    `Design against ${res.app}: ${s.same} of ${s.design_values} value(s) match; ${s.different} different, ${s.missing} missing, ${s.other_name} with another name, ${s.only_in_code} only in the code`,
    ...Object.keys(label).flatMap((k) => res.results.filter((r) => r.status === k).map((r) => `  ${label[k].padEnd(10)} ${r.message}${r.source ? `  ${r.source}` : ''}${r.theme ? `  [${r.theme}]` : ''}`)),
    ...(res.notes ?? []).map((n) => `note: ${n}`),
  ].join('\n');
}
