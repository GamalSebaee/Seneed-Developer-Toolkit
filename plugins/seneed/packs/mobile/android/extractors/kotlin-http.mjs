// Requests written in code instead of Retrofit interfaces: Ktor (`client.get("orders") { ... }`, type-safe
// @Resource classes) and OkHttp (`Request.Builder().url(...).post(...)`). Kotlin, and OkHttp in Java.
import { lineAt } from '../../../../core/utilities/source.mjs';
import { balanced, splitTopLevel } from '../../../../core/utilities/calls.mjs';

const VERBS = 'get|post|put|patch|delete|head|options';
const BASEISH = /base|url|host|server|root|endpoint/i;

/** Splits Kotlin call arguments into { positional: [], named: {} } (`name = value`). */
function kotlinArgs(inner) {
  const positional = [];
  const named = {};
  for (const a of splitTopLevel(inner)) {
    const m = a.match(/^([A-Za-z_]\w*)\s*=(?!=)\s*([\s\S]*)$/);
    if (m) named[m[1]] = m[2].trim();
    else if (a) positional.push(a);
  }
  return { positional, named };
}

/** Functions with their parameters, return type and body (block or expression). */
function functions(code) {
  const out = [];
  for (const m of code.matchAll(/\bfun\s+(?:<[^>]*>\s*)?(?:[\w<>?, .]+\.)?(\w+)\s*\(/g)) {
    const { inner, end } = balanced(code, m.index + m[0].length - 1);
    const tail = code.slice(end).match(/^\s*(?::\s*([^={\n]+?(?:<[^={]*>)?\??))?\s*([{=])/);
    if (!tail) continue;
    const at = end + tail[0].length;
    let stop;
    if (tail[2] === '{') stop = balanced(code, at - 1).end;
    else {
      // An expression body ends where the next member starts.
      const next = code.slice(at).search(/\n\s*(?:@\w|\}|(?:(?:public|private|internal|protected|override|suspend|inline|open|abstract|companion|const|lateinit|data|sealed|enum)\s+)*(?:fun|val|var|class|object|interface)\b)/);
      stop = next < 0 ? code.length : at + next;
    }
    const params = {};
    for (const p of splitTopLevel(inner)) {
      const pm = p.replace(/@[\w.]+(?:\([^)]*\))?/g, '').trim().match(/^(?:vararg\s+)?(\w+)\s*:\s*([^=]+?)\s*(?:=[\s\S]*)?$/);
      if (pm) params[pm[1]] = { type: pm[2].trim(), optional: /\?$/.test(pm[2].trim()) };
    }
    out.push({ name: m[1], params, returns: tail[1]?.trim() ?? null, start: at, end: stop, body: code.slice(at, stop) });
  }
  // Java methods, only used for OkHttp.
  for (const m of code.matchAll(/(?:public|private|protected)\s+(?:static\s+)?([\w<>?,.[\] ]+?)\s+(\w+)\s*\(([^)]*)\)\s*(?:throws\s+[\w., ]+)?\{/g)) {
    const open = m.index + m[0].length - 1;
    const { inner, end } = balanced(code, open);
    const params = Object.fromEntries(splitTopLevel(m[3]).map((p) => p.trim().match(/^(?:@\w+\s+)*(?:final\s+)?(.+?)\s+(\w+)$/)).filter(Boolean).map((p) => [p[2], { type: p[1], optional: false }]));
    out.push({ name: m[2], params, returns: m[1], start: open + 1, end, body: inner });
  }
  return out;
}

/** @Resource("/orders") class Orders { @Resource("{id}") class Details(val id: String, val parent: Orders) } */
function resources(src) {
  const out = new Map();
  for (const { code } of src) {
    const found = [];
    for (const m of code.matchAll(/@Resource\s*\(\s*"([^"]*)"\s*\)\s*(?:@\w+\s*)*(?:(?:data|internal|public)\s+)*(?:class|object)\s+(\w+)/g)) {
      const after = m.index + m[0].length;
      const open = code.slice(after).match(/^\s*\(/);
      const ctor = open ? balanced(code, after + open[0].length - 1) : { inner: '', end: after };
      const body = code.slice(ctor.end).match(/^[^\n{@]*\{/);
      const end = body ? balanced(code, ctor.end + body[0].length - 1).end : ctor.end;
      const fields = splitTopLevel(ctor.inner).map((p) => p.match(/\bval\s+(\w+)\s*:\s*([^=]+?)\s*(=[\s\S]*)?$/)).filter(Boolean).map((p) => ({ name: p[1], type: p[2], optional: Boolean(p[3]) || /\?$/.test(p[2]) }));
      const outer = found.filter((r) => r.start < m.index && r.end > m.index).at(-1);
      const parent = fields.find((f) => f.name === 'parent');
      const r = { path: m[1], start: m.index, end, outer, parent, fields: fields.filter((f) => f.name !== 'parent'), full: outer ? `${outer.full}.${m[2]}` : m[2] };
      found.push(r);
      out.set(r.full, r);
    }
  }
  const resolve = (name, depth = 0) => {
    const r = out.get(name) ?? [...out.values()].find((x) => x.full.endsWith(`.${name}`));
    if (!r || depth > 8) return null;
    const up = r.parent || r.outer ? resolve(r.outer?.full ?? r.parent.type.replace(/\W.*$/, ''), depth + 1) : null;
    const path = `${up ? `${up.path.replace(/\/$/, '')}/` : ''}${r.path.replace(/^\//, '')}`;
    return { path, fields: [...(up?.fields ?? []), ...r.fields] };
  };
  return resolve;
}

/** `"$baseUrl/orders/$id"`: a leading value that names a server is the base URL, not a path parameter. */
function dropBase(ev) {
  const lead = ev.params[0];
  if (lead && ev.value.startsWith(`{${lead.name}}`) && BASEISH.test(lead.expr)) return { ...ev, value: ev.value.slice(lead.name.length + 2) || '/', unresolved: ev.unresolved.filter((u) => u !== lead.expr) };
  return ev;
}

/** The type of an expression used as a body: a parameter, a constructed object or a local value. */
function bodyType(expr, fn) {
  const e = expr.trim();
  if (fn.params[e]) return fn.params[e].type;
  const made = e.match(/^([A-Z]\w*)\s*\(/)?.[1];
  if (made) return made;
  const local = /^\w+$/.test(e) && fn.body.match(new RegExp(`\\bval\\s+${e}\\s*(?::\\s*([\\w<>?., ]+?))?\\s*=\\s*([A-Z]\\w*)?`));
  if (local) return local[1] ?? local[2] ?? null;
  const encoded = e.match(/encodeToString\s*\(\s*(?:[\w.]+\.serializer\(\)\s*,\s*)?(\w+)\s*\)|\.toJson\s*\(\s*(\w+)\s*\)/);
  return encoded ? bodyType(encoded[1] ?? encoded[2], fn) : null;
}

/**
 * Returns { calls, notes, auth }. A call: { method, url: { value, unresolved }, query: [{ name, from }], fields, body, hasBody,
 * response, fn, file, line, client, feature }.
 */
export function extractHttpCalls(src, { lookup, evaluate }) {
  const calls = [];
  const notes = [];
  const bases = [];
  let auth = null;
  const resource = resources(src);

  for (const { path, code, feature } of src) {
    const ktor = /\bio\.ktor\b|\bHttpClient\b/.test(code);
    const okhttp = /\bRequest\.Builder\s*\(\s*\)/.test(code);
    if (!ktor && !okhttp) continue;
    const at = (i) => ({ file: path, line: lineAt(code, i) });

    if (ktor) {
      const bearer = code.match(/install\s*\(\s*Auth\s*\)[\s\S]{0,80}?\bbearer\s*\{|\bbearerAuth\s*\(|HttpHeaders\.Authorization\s*,\s*"Bearer\b/);
      if (bearer && !auth) auth = { scheme: 'bearer', source: at(bearer.index) };
      for (const m of code.matchAll(/\b(?:defaultRequest|install\s*\(\s*DefaultRequest\s*\))\s*\{/g)) {
        const { inner } = balanced(code, m.index + m[0].length - 1);
        const url = inner.match(/\burl\s*\(\s*([^()]+)\)/)?.[1];
        const host = inner.match(/\bhost\s*=\s*([^\n;]+)/)?.[1];
        const ev = url || host ? evaluate((url ?? host).trim(), lookup) : null;
        if (!ev) continue;
        const value = host && !url ? `https://${ev.value}` : ev.value;
        if (!ev.unresolved.length && !ev.params.length && /^https?:/.test(value)) bases.push({ name: 'defaultRequest', value: value.replace(/\/$/, ''), environment: null, source: at(m.index) });
        else bases.push({ name: 'defaultRequest', value: `{${ev.params[0]?.name ?? 'baseUrl'}}`, environment: null, source: at(m.index), unresolved: [`base URL expression ${(url ?? host).trim()}`] });
      }
    }

    const fns = functions(code);
    const fnAt = (i) => fns.filter((f) => i >= f.start && i < f.end).sort((a, b) => b.start - a.start)[0] ?? null;
    const clients = new Set([...code.matchAll(/\b(\w+)\s*:\s*HttpClient\b/g), ...code.matchAll(/\bval\s+(\w+)\s*=\s*HttpClient\b/g)].map((m) => m[1]));

    if (ktor) {
      for (const m of code.matchAll(new RegExp(`(?<![\\w.])(?:this\\.)?(\\w+)\\s*\\.\\s*(${VERBS}|request|prepare(?:Get|Post|Put|Patch|Delete|Request))\\s*(?:<[^()]*?>)?\\s*([({])`, 'g'))) {
        if (!clients.has(m[1]) && !/^(?:http|ktor|api)?Client$/i.test(m[1])) continue;
        const fn = fnAt(m.index);
        if (!fn) continue;
        const open = m.index + m[0].length - 1;
        let args = { positional: [], named: {} };
        let end = open;
        let block = '';
        if (m[3] === '(') {
          const c = balanced(code, open);
          args = kotlinArgs(c.inner);
          end = c.end;
          const brace = code.slice(end).match(/^\s*\{/);
          if (brace) {
            const b = balanced(code, end + brace[0].length - 1);
            block = b.inner;
            end = b.end;
          }
        } else {
          const b = balanced(code, open);
          block = b.inner;
          end = b.end;
        }
        let method = m[2].replace(/^prepare/, '').toUpperCase();
        if (method === 'REQUEST') method = (block.match(/\bmethod\s*=\s*HttpMethod\.(\w+)/)?.[1] ?? 'GET').toUpperCase();

        const unresolved = [];
        let fields = [];
        let url = null;
        const first = args.named.urlString ?? args.named.url ?? args.positional[0] ?? block.match(/\burl\s*\(\s*((?:[^()]|\([^()]*\))+)\)/)?.[1] ?? null;
        const typed = first?.match(/^([A-Z][\w.]*)\s*(?:\(|$)/)?.[1];
        const res = typed ? resource(typed) : null;
        if (res) {
          url = { value: res.path, unresolved: [], params: [] };
          fields = res.fields;
        } else if (first) url = dropBase(evaluate(first, lookup));
        const segments = [...block.matchAll(/(?<![\w.])(?:appendPathSegments|path)\s*\(/g)].flatMap((s) => splitTopLevel(balanced(block, s.index + s[0].length - 1).inner)).map((s) => s.replace(/\.toString\(\)$/, ''));
        if (segments.length) {
          const parts = segments.map((s) => evaluate(s, lookup));
          // In a path call a plain variable is a path parameter, not an unknown expression.
          url = { value: [url?.value.replace(/\/$/, ''), ...parts.map((p) => p.value)].filter(Boolean).join('/'), unresolved: [...(url?.unresolved ?? []), ...parts.flatMap((p) => p.unresolved.filter((u) => !/^\w+$/.test(u)))], params: [] };
        }
        if (!url) {
          notes.push(`${path}:${lineAt(code, m.index)}: ${fn.name}() sends a request whose URL is built elsewhere; not extracted.`);
          continue;
        }
        // A helper that passes its own path on is a transport, not an endpoint.
        if (/^\/?\{\w+\}$/.test(url.value) && (url.unresolved.length || url.params.length) && Object.keys(fn.params).includes(url.value.replace(/\W/g, ''))) {
          notes.push(`${path}:${lineAt(code, m.index)}: ${fn.name}() receives its URL as a parameter; its callers are not followed.`);
          continue;
        }
        const query = [...block.matchAll(/\b(?:parameter\s*\(|parameters\.append\s*\(|encodedParameters\.append\s*\()\s*("[^"]+"|[\w.]+)\s*,\s*([^\n]*?)\)\s*(?=[\n;}]|$)/g)].map((q) => ({ name: evaluate(q[1], lookup).value, from: q[2].match(/\b[a-z]\w*\b/g)?.find((w) => fn.params[w]) ?? null }));
        const set = block.match(/\bsetBody\s*(?:<[^>]*>)?\s*\(/);
        const bodyExpr = set ? balanced(block, set.index + set[0].length - 1).inner : null;
        const tail = code.slice(end, end + 300);
        const assigned = code.slice(Math.max(0, m.index - 160), m.index).match(/\bval\s+(\w+)\s*(?::\s*([^=\n]+?))?\s*=\s*$/);
        let response = tail.match(/^\s*(?:\??\.\s*\w+\s*(?:\([^()]*\))?\s*(?:\{[^{}]*\})?\s*)*?\??\.\s*body\s*<([^()]+)>\s*\(/)?.[1] ?? null;
        if (!response && /^\s*\??\.\s*body\s*\(\s*\)/.test(tail)) response = assigned?.[2] ?? fn.returns;
        if (!response && assigned) {
          const later = fn.body.match(new RegExp(`(?:val\\s+\\w+\\s*:\\s*([^=\\n]+?)\\s*=\\s*)?\\b${assigned[1]}\\s*\\.\\s*body\\s*(?:<([^()]+)>)?\\s*\\(`));
          if (later) response = later[2] ?? later[1] ?? fn.returns;
        }
        if (/\.(?:submitFormWithBinaryData|submitForm)\b|MultiPartFormDataContent|FormDataContent/.test(block)) unresolved.push('form body');
        calls.push({ method, url, query, fields, body: bodyExpr ? bodyType(bodyExpr, fn) : null, hasBody: Boolean(bodyExpr), response, fn, unresolved, client: 'ktor', feature, ...at(m.index) });
      }
    }

    if (okhttp) {
      for (const m of code.matchAll(/\bRequest\.Builder\s*\(\s*\)/g)) {
        const fn = fnAt(m.index);
        if (!fn) continue;
        const built = code.slice(m.index, fn.end).search(/\.build\s*\(\s*\)(?!\s*\))/);
        const chain = code.slice(m.index, built < 0 ? fn.end : m.index + built);
        const argOf = (text, name) => {
          const c = text.match(new RegExp(`\\.${name}\\s*\\(`));
          return c ? balanced(text, c.index + c[0].length - 1).inner.trim() : null;
        };
        let expr = argOf(chain, 'url');
        if (!expr) continue;
        const query = [];
        const extra = [];
        // val url = base.toHttpUrl().newBuilder().addPathSegment("orders").addQueryParameter("page", page).build()
        const local = /^\w+$/.test(expr) ? fn.body.match(new RegExp(`\\b(?:val|var|String|HttpUrl)\\s+${expr}\\s*(?::\\s*\\w+\\s*)?=\\s*`)) : null;
        if (local) {
          const rest = fn.body.slice(local.index + local[0].length);
          expr = rest.slice(0, rest.search(/\n(?!\s*[.?])|;|$/)).trim();
        }
        if (/\.toHttpUrl(?:OrNull)?\s*\(|HttpUrl\.(?:parse|get)\s*\(/.test(expr)) {
          for (const s of expr.matchAll(/\.addPathSegments?\s*\(([^()]*)\)/g)) extra.push(evaluate(s[1], lookup));
          for (const q of expr.matchAll(/\.addQueryParameter\s*\(\s*"([^"]+)"\s*,\s*([^\n]*)/g)) query.push({ name: q[1], from: q[2].match(/\b[a-z]\w*\b/g)?.find((w) => fn.params[w]) ?? null });
          expr = expr.match(/HttpUrl\.(?:parse|get)\s*\(([^()]*)\)/)?.[1] ?? expr.split(/\??\.toHttpUrl/)[0];
        }
        let url = dropBase(evaluate(expr, lookup));
        if (extra.length) url = { value: [url.value.replace(/\/$/, ''), ...extra.map((e) => e.value)].join('/'), unresolved: [...url.unresolved, ...extra.flatMap((e) => e.unresolved.filter((u) => !/^\w+$/.test(u)))], params: [] };
        if (/^\/?\{\w+\}$/.test(url.value)) {
          notes.push(`${path}:${lineAt(code, m.index)}: ${fn.name}() sends a request whose URL is built elsewhere; not extracted.`);
          continue;
        }
        const verb = chain.match(/\.(get|post|put|patch|delete|head)\s*\(/)?.[1] ?? chain.match(/\.method\s*\(\s*"(\w+)"/)?.[1] ?? 'get';
        const sent = argOf(chain, verb.toLowerCase()) ?? argOf(chain, 'method')?.split(',')[1]?.trim() ?? '';
        const hasBody = /^(?:post|put|patch)$/i.test(verb) && !/EMPTY|^ByteArray\(0\)/.test(sent);
        const response = fn.body.match(/decodeFromString\s*<([^()]+?)>\s*\(/)?.[1] ?? fn.body.match(/\.fromJson\s*\([\s\S]*?,\s*(\w+)(?:::class|\.class)/)?.[1] ?? fn.body.match(/\.adapter\s*(?:<([^()]+?)>\s*\(|\(\s*(\w+)(?:::class|\.class))/)?.slice(1).find(Boolean) ?? null;
        const localBody = /^\w+$/.test(sent) ? fn.body.match(new RegExp(`\\b${sent}\\s*=\\s*([^\\n;]+)`))?.[1] ?? sent : sent;
        const type = bodyType(localBody, fn);
        const bearer = /"Authorization"\s*,\s*"Bearer\b/.test(chain);
        calls.push({ method: verb.toUpperCase(), url, query, fields: [], body: type && !/RequestBody|^String$/.test(type) ? type : null, hasBody, response, fn, unresolved: response || !fn.returns || /^(?:Unit|void)$/.test(fn.returns) ? [] : ['response model'], client: 'okhttp', auth: bearer ? 'bearer' : null, feature, ...at(m.index) });
      }
    }
  }
  return { calls, notes, bases, auth };
}
