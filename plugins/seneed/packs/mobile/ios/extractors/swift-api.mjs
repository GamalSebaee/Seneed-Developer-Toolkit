// Swift API extraction for iOS: URLSession and Alamofire calls inside
// functions, endpoint enums (including Moya TargetType), and Codable models
// (CodingKeys, convertFromSnakeCase, String enums, generic envelopes). Calls through the
// project's own API client come from swift-client.mjs. Partial by design: URLs
// assembled across several functions or types are reported as unresolved.
import { stripCLike, lineAt } from '../../../../core/utilities/source.mjs';
import { balanced, splitTopLevel, parseArgs } from '../../../../core/utilities/calls.mjs';
import { clientCalls, HTTP_METHODS } from './swift-client.mjs';

const PRIMS = { String: 'string', Character: 'string', Substring: 'string', Int: 'integer', Int8: 'integer', Int16: 'integer', Int32: 'integer', Int64: 'integer', UInt: 'integer', UInt8: 'integer', UInt16: 'integer', UInt32: 'integer', UInt64: 'integer', Double: 'number', Float: 'number', CGFloat: 'number', Decimal: 'number', Bool: 'boolean' };
const FORMATS = { Date: ['string', 'date-time'], URL: ['string', 'uri'], UUID: ['string', 'uuid'], Data: ['string', 'byte'] };
const PAGE_PARAM = /^(page|offset|cursor|limit|per_page|page_size|pageSize|perPage)$/;
const BASEISH = /base|url|host|server|root|endpoint/i;

const snake = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();

export function swiftTypeToSchema(t, enums = {}) {
  let raw = (t ?? '').replace(/\s+/g, '');
  if (!raw) return { type: null };
  const opt = raw.match(/^Optional<(.+)>$/);
  if (opt) raw = `${opt[1]}?`;
  const nullable = /[?!]$/.test(raw);
  const base = raw.replace(/[?!]$/, '');
  const arr = base.match(/^\[([^:\]]+)\]$/) ?? base.match(/^(?:Array|Set)<(.+)>$/);
  if (arr) {
    const inner = arr[1].replace(/[?!]$/, '');
    if (inner in PRIMS) return { type: 'array', items: PRIMS[inner], nullable };
    if (FORMATS[inner]) return { type: 'array', items: FORMATS[inner][0], nullable };
    return { type: 'array', items: null, ref: inner, nullable };
  }
  if (/^\[.+:.+\]$/.test(base) || /^Dictionary</.test(base)) return { type: 'object', nullable };
  if (base in PRIMS) return { type: PRIMS[base], nullable };
  if (FORMATS[base]) return { type: FORMATS[base][0], format: FORMATS[base][1], nullable };
  if (enums[base]) return { type: 'string', enum: enums[base], nullable };
  return { type: 'object', ref: base, nullable };
}

/** Splits `A<B, C>, D` at the commas outside angle brackets. */
function splitGenerics(text) {
  const out = [''];
  let depth = 0;
  for (const ch of text) {
    if (ch === '<' || ch === '[') depth++;
    if (ch === '>' || ch === ']') depth--;
    if (ch === ',' && depth === 0) out.push('');
    else out[out.length - 1] += ch;
  }
  return out;
}

/** Unwraps `[T] / `Array<T>` / `Result<T, E>`; returns { type, list }. */
function unwrap(t) {
  let s = (t ?? '').replace(/\s+/g, '').replace(/[?!]$/, '').replace(/\.self$/, '');
  for (let r; (r = s.match(/^(?:Result|AnyPublisher|DataResponse|AsyncThrowingStream|Single|Observable)<(.+)>$/)); ) s = splitGenerics(r[1])[0];
  const arr = s.match(/^\[([^:\]]+)\]$/) ?? s.match(/^Array<(.+)>$/);
  if (arr) return { type: arr[1], list: true };
  return { type: s || null, list: false };
}

/** Blanks everything inside nested braces so only depth-0 declarations remain. */
function depthZero(body) {
  let out = '';
  let depth = 0;
  for (const c of body) {
    if (c === '{') {
      out += depth === 0 ? '{' : ' ';
      depth++;
    } else if (c === '}') {
      depth--;
      out += depth === 0 ? '}' : ' ';
    } else out += depth > 0 && c !== '\n' ? ' ' : c;
  }
  return out;
}

function typeBlocks(code, kinds = '(?:final\\s+)?(?:struct|class|enum|actor)') {
  const out = [];
  const re = new RegExp(`\\b${kinds}\\s+(\\w+)\\s*(?:<([^>{]*)>)?\\s*(?::\\s*([^{]+?))?\\s*(?:\\bwhere\\b[^{]*)?\\{`, 'g');
  let m;
  while ((m = re.exec(code)) !== null) {
    const open = m.index + m[0].length - 1;
    const { inner, end } = balanced(code, open);
    out.push({ name: m[1], generics: (m[2] ?? '').split(',').map((g) => g.split(':')[0].trim()).filter(Boolean), conforms: (m[3] ?? '').split(',').map((s) => s.trim().replace(/^(?:nonisolated|@\w+)\s+/, '')), body: inner, index: m.index, open, end, kind: m[0].match(/struct|class|enum|actor|extension/)?.[0] ?? null });
  }
  return out;
}

function parseCases(text) {
  // `case a, b = "x"` lines -> [{ name, raw }]
  const out = [];
  for (const m of text.matchAll(/\bcase\s+([^\n;{}]+)/g)) {
    for (const part of splitTopLevel(m[1])) {
      const cm = part.match(/^(\w+)\s*(?:=\s*"([^"]*)")?/);
      if (cm && !part.includes('(')) out.push({ name: cm[1], raw: cm[2] ?? null });
    }
  }
  return out;
}

function collectEnums(files) {
  const enums = {};
  for (const { code } of files) {
    for (const t of typeBlocks(code, 'enum')) {
      if (!t.conforms.includes('String') || t.name === 'CodingKeys') continue;
      const vals = parseCases(depthZero(t.body)).map((c) => c.raw ?? c.name);
      if (vals.length) enums[t.name] = vals;
    }
  }
  return enums;
}

export function extractSwiftModels(files, enums = collectEnums(files)) {
  const snakeCase = files.some((f) => /\.convertFromSnakeCase\b/.test(f.code));
  const models = {};
  const codable = (t) => t.conforms.some((c) => /^(Codable|Decodable|Encodable)$/.test(c));
  const extended = new Set(files.flatMap((f) => typeBlocks(f.code, 'extension').filter(codable).map((t) => t.name)));
  for (const { path, code } of files) {
    for (const t of typeBlocks(code, '(?:final\\s+)?(?:struct|class)')) {
      if (!codable(t) && !extended.has(t.name)) continue;
      const keysBlock = typeBlocks(t.body, 'enum').find((e) => e.name === 'CodingKeys');
      const keys = keysBlock ? Object.fromEntries(parseCases(depthZero(keysBlock.body)).map((c) => [c.name, c.raw ?? c.name])) : null;
      const top = depthZero(t.body);
      const fields = [];
      for (const m of top.matchAll(/(?:^|[\n;])[ \t]*(?:@\w+(?:\([^)]*\))?\s*)*(?:(?:public|private|internal|fileprivate|open)(?:\(set\))?\s+)*(let|var)\s+(\w+)\s*:\s*([^=\n{;]+?)\s*(=[^\n;]*)?[ \t]*(?=[\n;]|$)/g)) {
        const [, kw, name, type, def] = m;
        if (keys && !(name in keys)) continue; // excluded from coding
        if (kw === 'let' && def) continue; // constant with a default is never decoded
        const schema = swiftTypeToSchema(type, enums);
        fields.push({ name, json_name: keys ? keys[name] : snakeCase ? snake(name) : name, ...(t.generics.length ? { swift_type: type } : {}), ...schema, nullable: Boolean(schema.nullable), required: !schema.nullable });
      }
      models[t.name] = {
        name: t.name,
        fields,
        source: { file: path, line: lineAt(code, t.index) },
        serialization: `Codable${keys ? ' (CodingKeys)' : snakeCase ? ' (convertFromSnakeCase)' : ''}`,
        ...(t.generics.length ? { generics: t.generics } : {}),
        unresolved: fields.filter((f) => f.type == null).map((f) => `type of ${f.name}`),
      };
    }
  }
  return models;
}

/** `static let x = "..."`, `let x = "..."`, `static let baseURL = URL(string: "...")!` as Owner.x and x. */
function collectConstants(files) {
  const raw = new Map();
  for (const { code } of files) {
    const owners = typeBlocks(code);
    for (const m of code.matchAll(/\b(?:static\s+)?let\s+(\w+)\s*(?::\s*\w+\s*)?=\s*([^\n;]+)/g)) {
      const owner = owners.filter((o) => o.open < m.index && o.end > m.index).at(-1)?.name;
      const expr = m[2].trim().replace(/!$/, '');
      if (!/^"|^URL\(string:|^\w+(\.\w+)*$|^"[^"]*"\s*\+/.test(expr)) continue;
      if (!owner || /\bstatic\b/.test(m[0])) raw.set(m[1], expr);
      if (owner) raw.set(`${owner}.${m[1]}`, expr);
    }
  }
  const resolved = new Map();
  const get = (n, depth = 0) => {
    if (resolved.has(n)) return resolved.get(n);
    const e = raw.get(n);
    if (e == null || depth > 8) return null;
    const inner = e.match(/^URL\(string:\s*([\s\S]+)\)$/)?.[1] ?? e;
    const v = evalSwiftString(inner, (x) => get(x, depth + 1));
    resolved.set(n, v.unresolved.length || v.params.length ? null : v.value);
    return resolved.get(n);
  };
  for (const k of raw.keys()) get(k);
  return resolved;
}

/** Evaluates `"a/\(id)" + CONST`. Interpolations become `{name}`. */
export function evalSwiftString(expr, lookup) {
  let value = '';
  const unresolved = [];
  const params = [];
  for (const part of splitTopLevel(expr.trim(), '+')) {
    const p = part.trim();
    const lit = p.match(/^"([\s\S]*)"$/);
    if (lit) {
      value += lit[1].replace(/\\\(([^)]*(?:\([^)]*\))?[^)]*)\)/g, (_, e) => {
        const ex = e.trim();
        const v = /^[\w.]+$/.test(ex) ? lookup(ex) : null;
        if (v != null) return v;
        const name = ex.match(/(\w+)\W*$/)?.[1] ?? 'value';
        params.push({ name, expr: ex });
        return `{${name}}`;
      });
      continue;
    }
    const v = /^[\w.]+$/.test(p) ? lookup(p) : null;
    if (v != null) value += v;
    else {
      const name = p.match(/(\w+)\W*$/)?.[1] ?? 'value';
      unresolved.push(p);
      params.push({ name, expr: p });
      value += `{${name}}`;
    }
  }
  return { value, unresolved, params };
}

/** Resolves URL(string:), appendingPathComponent / appending(path:) chains and constants. */
function resolveUrl(expr, lookup, locals = {}) {
  let e = expr.trim().replace(/!$/, '').replace(/^try\s+/, '');
  if (locals[e] && locals[e] !== expr) return resolveUrl(locals[e], lookup, { ...locals, [e]: null });
  const us = e.match(/^URL\(\s*string:\s*([\s\S]+)\)$/);
  if (us) return resolveUrl(us[1], lookup, locals);
  const ap = e.match(/^([\s\S]+)\.(?:appendingPathComponent|appending)\(\s*(?:path:|component:)?\s*([\s\S]+)\)$/);
  if (ap) {
    const left = resolveUrl(ap[1], lookup, locals);
    const right = evalSwiftString(ap[2], lookup);
    return { value: `${left.value.replace(/\/$/, '')}/${right.value.replace(/^\//, '')}`, unresolved: [...left.unresolved, ...right.unresolved.filter((u) => !/^\w+$/.test(u))], params: [...left.params, ...right.params], base: left.base };
  }
  const v = evalSwiftString(e, lookup);
  // A leading interpolation / identifier that looks like a base URL is the server, not a path parameter.
  const lead = v.params[0];
  if (lead && v.value.startsWith(`{${lead.name}}`) && BASEISH.test(lead.expr)) {
    return { value: v.value.slice(lead.name.length + 2), unresolved: v.unresolved.filter((u) => u !== lead.expr), params: v.params.slice(1), base: lead.expr };
  }
  return { ...v, base: null };
}

function splitPath(value) {
  const abs = value.match(/^(https?:\/\/[^/]+)(\/.*)?$/);
  const p = abs ? abs[2] ?? '/' : value;
  const [pathOnly, qs] = p.split('?');
  return { base: abs ? abs[1] : null, path: '/' + pathOnly.replace(/^\/+/, ''), query: qs ? qs.split('&').map((kv) => kv.split('=')[0]).filter(Boolean) : [] };
}

/** The named argument `label` of the first `callee(` call in text, read with bracket balancing. */
function callArg(text, callee, label) {
  const m = text.match(new RegExp(`${callee}\\s*\\(`));
  if (!m) return null;
  const { inner } = balanced(text, m.index + m[0].length - 1);
  return parseArgs(inner).named[label]?.trim() ?? null;
}

function funcs(code) {
  const out = [];
  for (const m of code.matchAll(/\bfunc\s+(\w+)\s*(?:<[^>]*>)?\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const { inner, end } = balanced(code, open);
    const sigTail = code.slice(end, end + 200).match(/^([^{]*)\{/);
    if (!sigTail) continue;
    const bodyOpen = end + sigTail[0].length - 1;
    const { inner: body, end: bodyEnd } = balanced(code, bodyOpen);
    const params = {};
    for (const p of splitTopLevel(inner)) {
      const pm = p.match(/^(?:\w+\s+)?(\w+)\s*:\s*(?:inout\s+)?([^=]+?)(?:\s*=.*)?$/);
      if (pm) params[pm[1]] = pm[2].trim();
    }
    out.push({ name: m[1], params, returns: sigTail[1].match(/->\s*([^{]+?)\s*$/)?.[1]?.trim() ?? null, body, index: m.index, bodyOpen, bodyEnd });
  }
  return out;
}

/** `.post`, `"POST"`, `HTTPMethod.post.rawValue` -> POST; a value chosen at run time -> null. */
const METHOD = (s) => {
  const m = (s ?? '').trim().replace(/\.rawValue$/, '').match(/(\w+)"?$/)?.[1]?.toUpperCase();
  return HTTP_METHODS.has(m) ? m : null;
};

/**
 * A function whose URL comes from its own parameter (`send(_ endpoint: Endpoint)`) or from a property of its
 * type is a transport: it can call any endpoint, so it is none itself.
 */
function isTransport(url, fn) {
  const path = splitPath(url.value).path;
  return /^\/(?:\{\w+\}\/?)+$/.test(path) && (url.params ?? []).length > 0 && url.params.every((p) => /\.(?:path|url|endpoint|route|fullPath)\b|^(?:path|endpoint|url|route|request|resource)$/i.test(p.expr) && (fn.params[p.expr.split('.')[0]] || /^(?:path|endpoint|url|route)$/i.test(p.name)));
}

export function extractSwiftApi(files) {
  const src = files.map((f) => ({ ...f, code: stripCLike(f.text, { charLiterals: false, keepStrings: true }) }));
  const constants = collectConstants(src);
  const lookup = (n) => constants.get(n) ?? null;
  const enums = collectEnums(src);
  const models = extractSwiftModels(src, enums);
  const endpoints = [];
  const baseUrls = [];
  const notes = [];
  let auth = null;

  const add = (e) => {
    const existing = endpoints.find((x) => x.id === e.id);
    if (existing) {
      existing.related.call_sites.push(...e.related.call_sites);
      return;
    }
    endpoints.push(e);
  };
  const build = ({ method, url, path: file, line, feature, fname, request, response, extraUnresolved = [], client }) => {
    const sp = splitPath(url.value);
    const params = [...sp.path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: 'path', required: true, type: 'string' }));
    for (const q of sp.query) params.push({ name: q.replace(/[{}]/g, ''), in: 'query', required: null, type: null });
    const unresolved = [...url.unresolved.filter((u) => !BASEISH.test(u) || /\(/.test(u)).map((u) => `path expression ${u}`), ...extraUnresolved];
    const page = params.filter((x) => x.in === 'query' && PAGE_PARAM.test(x.name));
    return {
      id: `${method}:${sp.path}`,
      feature: feature ?? null,
      method,
      path: sp.path,
      base_url: sp.base,
      summary: fname,
      tags: feature ? [feature] : [],
      parameters: params,
      request_model: request,
      response_model: response,
      error_models: [],
      authentication: null,
      pagination: page.length ? { style: page.some((x) => x.name === 'cursor') ? 'cursor' : 'page', parameters: page.map((x) => x.name) } : null,
      source: { file, line },
      related: { client: [`${file}#${fname}`], call_sites: [`${file}:${line}`] },
      confidence: unresolved.some((u) => u.startsWith('path')) ? 'low' : unresolved.length ? 'medium' : 'high',
      unresolved,
      client,
    };
  };
  const modelOf = (type) => {
    const u = unwrap(type);
    // Generic parameters (T) belong to a client, not to the API.
    if (!u.type || u.type in PRIMS || FORMATS[u.type] || /^(?:Void|\(.*\)|HTTPURLResponse|URLResponse|Empty|EmptyResponse|Self|[A-Z]|some.*|any.*|\[.*)$/.test(u.type)) return null;
    const g = u.type.match(/^([\w.]+)<(.+)>$/);
    if (!g) return u.list ? `List<${u.type}>` : u.type;
    const template = models[g[1]];
    const args = splitGenerics(g[2]);
    if (!template?.generics) return modelOf(args[0]);
    // APIResponse<[OrderDTO]> is its own model, with the type filled in.
    const label = `${g[1]}Of${args.map((a) => a.replace(/^\[([^:\]]+)\]$/, '$1List').replace(/\W/g, '')).join('')}`;
    if (!models[label]) {
      const { generics, ...rest } = template;
      models[label] = { ...rest, name: label };
      models[label].fields = template.fields.map(({ swift_type: type, ref, items, format, enum: values, ...f }) => {
        const filled = generics.reduce((t, p, i) => t.replace(new RegExp(`\\b${p}\\b`, 'g'), args[i] ?? 'String'), type.replace(/\s+/g, ''));
        const schema = swiftTypeToSchema(filled, enums);
        const inner = modelOf(filled);
        if (schema.ref && inner) schema.ref = inner.replace(/^List<(.+)>$/, '$1');
        return { ...f, ...schema, nullable: Boolean(f.nullable || schema.nullable) };
      });
    }
    return u.list ? `List<${label}>` : label;
  };

  for (const { path, code, feature } of src) {
    const am = code.match(/forHTTPHeaderField:\s*"Authorization"|"Authorization"\s*:\s*"Bearer|\.authorization\(\s*bearerToken:|"Authorization"\s*\]\s*=\s*"Bearer/);
    if (am && !auth && /Bearer|bearerToken/.test(code.slice(Math.max(0, am.index - 200), am.index + 200))) auth = { scheme: 'bearer', source: { file: path, line: lineAt(code, am.index) } };
    for (const m of code.matchAll(/forInfoDictionaryKey:\s*"(\w+)"/g)) if (BASEISH.test(m[1])) baseUrls.push({ name: m[1], value: `{${m[1]}}`, environment: null, source: { file: path, line: lineAt(code, m.index) }, unresolved: [`Info.plist value ${m[1]}`] });
    for (const [k, v] of constants) if (BASEISH.test(k.split('.').pop()) && /^https?:\/\/[^/]+(?:\/|$)/.test(v) && code.includes(k.split('.').pop())) baseUrls.push({ name: k, value: v.replace(/\/$/, ''), environment: null, source: { file: path, line: null } });

    // (1) Functions calling URLSession or Alamofire.
    for (const f of funcs(code)) {
      const line = lineAt(code, f.index);
      const locals = Object.fromEntries([...f.body.matchAll(/\b(?:let|var)\s+(\w+)\s*(?::\s*\w+\s*)?=\s*([^\n]+)/g)].map((m) => [m[1], m[2].trim()]));
      const bodyType = (name) => (f.params[name] ? f.params[name] : null);
      // Alamofire
      for (const m of f.body.matchAll(/\b(?:AF|\w*[sS]ession)\s*\.\s*(?:request|upload)\s*\(/g)) {
        const { inner, end } = balanced(f.body, m.index + m[0].length - 1);
        const args = parseArgs(inner);
        if (!args.positional[0]) continue;
        const url = resolveUrl(args.positional[0], lookup, locals);
        if (isTransport(url, f)) continue;
        const chosen = args.named.method ? METHOD(args.named.method) : 'GET';
        const method = chosen ?? 'GET';
        const tail = f.body.slice(end, end + 400);
        const dec = tail.match(/(?:responseDecodable\(\s*of:|serializingDecodable\()\s*([^,)]+?)\.self/);
        const extra = chosen ? [] : ['HTTP method chosen at run time'];
        let request = null;
        const query = [];
        if (args.named.parameters) {
          const pn = args.named.parameters.trim();
          if (/^\w+$/.test(pn) && bodyType(pn)) request = modelOf(bodyType(pn));
          else if (/^\[/.test(pn)) {
            const keys = [...pn.matchAll(/"([\w.-]+)"\s*:/g)].map((k) => k[1]);
            const name = `${f.name[0].toUpperCase()}${f.name.slice(1)}Body`;
            models[name] = { name, fields: keys.map((k) => ({ name: k, json_name: k, type: null, required: null })), source: { file: path, line }, serialization: 'inline dictionary', unresolved: ['field types of inline body'] };
            request = name;
          } else extra.push('request body');
          if (method === 'GET' && request) {
            // GET parameters are encoded as query items.
            for (const fld of models[request.replace(/^List<(.+)>$/, '$1')]?.fields ?? []) query.push(fld.json_name);
            if (models[request]?.serialization === 'inline dictionary') delete models[request];
            request = null;
          }
        }
        const ep = build({ method, url, path, line: lineAt(code, f.bodyOpen + 1 + m.index), feature, fname: f.name, request, response: dec ? modelOf(dec[1]) : modelOf(f.returns), extraUnresolved: extra, client: 'alamofire' });
        for (const q of query) if (!ep.parameters.some((x) => x.name === q)) ep.parameters.push({ name: q, in: 'query', required: null, type: f.params[q] ? swiftTypeToSchema(f.params[q]).type : null });
        add(ep);
      }
      // URLSession
      if (/\bURLSession\b|\.data\(\s*(?:for|from):|\.dataTask\(\s*with:|\.upload\(\s*for:/.test(f.body) && !/\bAF\s*\./.test(f.body)) {
        const urlExpr = callArg(f.body, 'URLRequest', 'url') ?? callArg(f.body, '\\.data', 'from') ?? callArg(f.body, '\\.dataTask', 'with');
        if (!urlExpr || /^request$|^req$|^urlRequest$/.test(urlExpr.trim())) {
          const reqVar = f.body.match(/\.data(?:Task)?\(\s*(?:for|with):\s*(\w+)/)?.[1];
          if (!reqVar || !locals[reqVar]) {
            if (/\.data\(|dataTask/.test(f.body)) notes.push(`${path}:${line}: ${f.name}() sends a request whose URL is built elsewhere; not extracted.`);
            continue;
          }
        }
        const expr = urlExpr && !/^(request|req|urlRequest)$/.test(urlExpr) ? urlExpr : callArg(Object.values(locals).find((v) => /^URLRequest\(/.test(v)) ?? '', 'URLRequest', 'url');
        if (!expr) continue;
        const url = resolveUrl(expr, lookup, locals);
        if (isTransport(url, f)) continue;
        const chosen = METHOD(f.body.match(/\.httpMethod\s*=\s*([\w."]+)/)?.[1] ?? 'GET');
        const method = chosen ?? 'GET';
        const enc = f.body.match(/\.encode\(\s*(\w+)\s*\)/);
        const dec = f.body.match(/\.decode\(\s*([^,]+?)\.self\s*,\s*from:/);
        const extra = chosen ? [] : ['HTTP method chosen at run time'];
        let request = null;
        if (enc) {
          request = bodyType(enc[1]) ? modelOf(bodyType(enc[1])) : null;
          if (!request) extra.push(`request body type of ${enc[1]}`);
        } else if (/httpBody\s*=/.test(f.body)) extra.push('request body');
        const qi = [...f.body.matchAll(/URLQueryItem\(\s*name:\s*"([\w.-]+)"\s*(?:,\s*value:\s*([^\n]+))?/g)].map((q) => ({ name: q[1], from: (q[2] ?? '').match(/\b\w+\b/g)?.find((w) => f.params[w]) ?? null }));
        const ep = build({ method, url, path, line, feature, fname: f.name, request, response: dec ? modelOf(dec[1]) : modelOf(f.returns), extraUnresolved: extra, client: 'urlsession' });
        for (const q of qi) if (!ep.parameters.some((x) => x.name === q.name)) ep.parameters.push({ name: q.name, in: 'query', required: q.from ? !/[?!]$/.test(f.params[q.from]) : null, type: q.from ? swiftTypeToSchema(f.params[q.from]).type : null });
        add(ep);
      }
    }

    // (3) The project's own API client: api.get("/orders"), Endpoint(method:path:), struct GetOrders: APIRequest.
    for (const c of clientCalls(code, { functions: funcs(code), blocks: typeBlocks, depthZero, resolve: (e) => resolveUrl(e, lookup) })) {
      const ep = build({ method: c.method, url: c.url, path, line: lineAt(code, c.index), feature, fname: c.name, request: c.body ? modelOf(c.body) : null, response: c.response ? modelOf(c.response) : null, extraUnresolved: c.unresolved, client: c.client });
      const typeOf = (name) => (c.fn?.params[name] ? swiftTypeToSchema(c.fn.params[name]) : null);
      for (const q of c.query) if (!ep.parameters.some((x) => x.name === q.name)) ep.parameters.push({ name: q.name, in: 'query', required: q.from ? !typeOf(q.from).nullable : null, type: q.from ? typeOf(q.from).type : null });
      for (const x of ep.parameters) if (x.in === 'path' && /^(?:integer|number|boolean)$/.test(typeOf(x.name)?.type ?? '')) x.type = typeOf(x.name).type;
      add(ep);
    }

    // (2) Endpoint enums / Moya TargetType: `var path: String { switch self { case .x: return "..." } }`.
    for (const t of typeBlocks(code, '(?:enum|extension)')) {
      const pathVar = t.body.match(/\bvar\s+path\s*:\s*String\s*\{/);
      if (!pathVar) continue;
      const cases = switchCases(balanced(t.body, pathVar.index + pathVar[0].length - 1).inner);
      const methodVar = t.body.match(/\bvar\s+method\s*:\s*[\w.]+\s*\{/);
      const methods = methodVar ? switchCases(balanced(t.body, methodVar.index + methodVar[0].length - 1).inner) : [];
      const baseVar = t.body.match(/\bvar\s+baseURL\s*:\s*URL\s*\{\s*(?:return\s+)?([^\n}]+)/);
      if (baseVar) {
        const b = resolveUrl(baseVar[1], lookup);
        if (/^https?:/.test(b.value)) baseUrls.push({ name: `${t.name}.baseURL`, value: b.value.replace(/\/$/, ''), environment: null, source: { file: path, line: lineAt(code, t.open + 1 + baseVar.index) } });
      }
      const moya = t.conforms.includes('TargetType');
      // case create(NewOrder): the value carried by a POST, PUT or PATCH case is its body when it is a model.
      const declared = src.flatMap((x) => typeBlocks(x.code, 'enum')).find((e) => e.name === t.name)?.body ?? t.body;
      const payload = (label) => {
        const m = depthZero(declared).match(new RegExp(`\\bcase\\s+(?:[^\\n]*,\\s*)?${label}\\s*\\(([^)]*)\\)`));
        return m?.[1].split(',').map((x) => modelOf(x.split(':').pop().trim())).find((x) => x && models[x.replace(/^List<(.+)>$/, '$1')]) ?? null;
      };
      for (const c of cases) {
        for (const label of c.labels) {
          const ev = resolveUrl(c.value, lookup);
          const mc = methods.find((x) => x.labels.includes(label)) ?? methods.find((x) => x.labels.includes('default'));
          const method = mc ? METHOD(mc.value) ?? 'GET' : 'GET';
          if (label === 'default') continue;
          add(build({ method, url: ev, path, line: lineAt(code, t.open + 1 + pathVar.index), feature, fname: `${t.name}.${label}`, request: /^(?:POST|PUT|PATCH)$/.test(method) ? payload(label) : null, response: null, extraUnresolved: ['the response model is not linked to endpoint enum cases'], client: moya ? 'moya' : 'endpoint enum' }));
        }
      }
    }
  }

  for (const e of endpoints) {
    if (!e.authentication && auth) e.authentication = 'bearer';
    const page = e.parameters.filter((x) => x.in === 'query' && PAGE_PARAM.test(x.name));
    e.pagination = page.length ? { style: page.some((x) => x.name === 'cursor') ? 'cursor' : 'page', parameters: page.map((x) => x.name) } : null;
  }
  const used = new Set();
  const visit = (n) => {
    const b = n?.replace(/^List<(.+)>$/, '$1');
    if (!b || used.has(b) || !models[b]) return;
    used.add(b);
    for (const f of models[b].fields) visit(f.ref);
  };
  for (const e of endpoints) {
    visit(e.request_model);
    visit(e.response_model);
    for (const mm of [e.request_model, e.response_model]) {
      const b = mm?.replace(/^List<(.+)>$/, '$1');
      if (b && !models[b]) e.unresolved.push(`model ${b} not found in source`);
    }
  }
  const seen = new Set();
  return { endpoints, models: Object.fromEntries([...used].map((k) => [k, { ...models[k], fields: models[k].fields.map(({ swift_type: _, ...f }) => f), generics: undefined }])), base_urls: baseUrls.filter((b) => (seen.has(b.value) ? false : seen.add(b.value))), authentication: auth, notes: [...new Set(notes)] };
}

/** Parses `switch self { case .a, .b(let id): return "x" ... default: return .get }` into [{ labels, value }]. */
function switchCases(text) {
  const out = [];
  const body = text.match(/switch\s+self\s*\{([\s\S]*)\}\s*$/)?.[1];
  if (!body) {
    const single = text.match(/^\s*(?:return\s+)?([\s\S]+?)\s*$/)?.[1];
    return single ? [{ labels: ['default'], value: single }] : [];
  }
  for (const seg of body.split(/\n\s*(?=case\s|default\s*:)/)) {
    const s = seg.trim();
    const isDefault = /^default\s*:/.test(s);
    if (!isDefault && !s.startsWith('case')) continue;
    // The label ends at the first ':' outside parentheses (`case .update(id: let id):`).
    let depth = 0;
    let colon = -1;
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '"') {
        i = s.indexOf('"', i + 1);
        if (i < 0) break;
        continue;
      }
      if (s[i] === '(') depth++;
      else if (s[i] === ')') depth--;
      else if (s[i] === ':' && depth === 0) {
        colon = i;
        break;
      }
    }
    if (colon < 0) continue;
    const labels = isDefault ? ['default'] : splitTopLevel(s.slice(4, colon)).map((l) => l.trim().match(/^\.(\w+)/)?.[1]).filter(Boolean);
    const value = s.slice(colon + 1).trim().replace(/^return\s+/, '').split('\n')[0].trim();
    if (value) out.push({ labels, value });
  }
  return out;
}
