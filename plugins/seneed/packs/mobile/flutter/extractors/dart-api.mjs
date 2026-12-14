// Flutter/Dart API extraction: Dio, Retrofit and package:http clients, request
// and response models (manual fromJson/toJson and json_serializable), constants,
// base URLs and auth interceptors. Produces the normalized API index shape
// (schemas/api-index.schema.json). Missing information is never invented: it is
// recorded in `unresolved` with a lower confidence.
import { scanDart, parseDeclarations } from '../adapter/dart-source.mjs';
import { balanced, parseArgs, splitTopLevel, lineOf } from '../../../../core/utilities/calls.mjs';

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head'];
const DART_TYPES = { String: 'string', int: 'integer', double: 'number', num: 'number', bool: 'boolean', DateTime: 'string', dynamic: null, Object: null };

/** Strip `Future<...>`, `HttpResponse<...>`, `Response<...>` wrappers; returns { type, list }. */
function unwrapType(t) {
  let s = (t ?? '').replace(/\s+/g, '').replace(/\?$/, '');
  for (let i = 0; i < 4; i++) {
    const either = s.match(/^Either<[^,]+,(.+)>$/);
    const m = either ?? s.match(/^(?:Future|FutureOr|HttpResponse|Response)<(.+)>$/);
    if (!m) break;
    s = m[1];
  }
  const list = s.match(/^(?:List|Iterable)<(.+)>$/);
  if (list) return { type: list[1].replace(/\?$/, ''), list: true };
  return { type: s || null, list: false };
}

export function dartTypeToSchema(t) {
  if (!t) return { type: null };
  const raw = t.replace(/\s+/g, '');
  const nullable = raw.endsWith('?');
  const base = raw.replace(/\?$/, '');
  const list = base.match(/^(?:List|Iterable|Set)<(.+)>$/);
  if (list) {
    const inner = list[1].replace(/\?$/, '');
    return { type: 'array', items: DART_TYPES[inner] !== undefined ? DART_TYPES[inner] ?? 'object' : null, ref: DART_TYPES[inner] === undefined ? inner : null, nullable };
  }
  if (/^Map</.test(base) || base === 'Map') return { type: 'object', nullable };
  if (base in DART_TYPES) return { type: DART_TYPES[base] ?? 'object', format: base === 'DateTime' ? 'date-time' : null, nullable };
  return { type: 'object', ref: base, nullable };
}

/** Collects string constants: `static const X = '...'` (as Class.X) and top-level `const X = '...'`. */
export function collectConstants(files) {
  const raw = new Map();
  for (const { text } of files) {
    const { noComments } = scanDart(text);
    let currentClass = null;
    const classRe = /\bclass\s+(\w+)/g;
    const classes = [...noComments.matchAll(classRe)].map((m) => ({ name: m[1], index: m.index }));
    for (const m of noComments.matchAll(/(?:static\s+)?const\s+(?:String\s+)?(\w+)\s*=\s*((?:'[^'\n]*'|"[^"\n]*")(?:\s*\+\s*(?:'[^'\n]*'|"[^"\n]*"|[\w.]+))*)\s*;/g)) {
      currentClass = classes.filter((c) => c.index < m.index).at(-1)?.name ?? null;
      const isStatic = /static\s+const/.test(m[0]);
      raw.set(isStatic && currentClass ? `${currentClass}.${m[1]}` : m[1], { expr: m[2], cls: isStatic ? currentClass : null });
    }
  }
  const resolved = new Map();
  const resolve = (key, seen = new Set()) => {
    if (resolved.has(key)) return resolved.get(key);
    const r = raw.get(key);
    if (!r || seen.has(key)) return null;
    seen.add(key);
    const v = evalStringExpr(r.expr, (name) => resolve(raw.has(`${r.cls}.${name}`) ? `${r.cls}.${name}` : name, seen));
    resolved.set(key, v.unresolved.length ? null : v.value);
    return resolved.get(key);
  };
  for (const k of raw.keys()) resolve(k);
  return resolved;
}

/**
 * Evaluates a Dart string expression: literals with $x / ${a.b} interpolation, + concatenation,
 * constant identifiers. Unknown parts become {name} placeholders and are listed in `unresolved`.
 */
export function evalStringExpr(expr, lookup) {
  const unresolved = [];
  const params = [];
  let value = '';
  for (const part of splitTopLevel(expr.trim(), '+')) {
    const lit = part.match(/^r?(['"])([\s\S]*)\1$/);
    if (lit) {
      value += lit[2].replace(/\$\{([^}]+)\}|\$([A-Za-z_]\w*)/g, (_, a, b) => {
        const name = (a ?? b).trim();
        const c = lookup(name);
        if (c != null) return c;
        const p = name.split('.').pop().replace(/\W/g, '') || 'param';
        params.push({ name: p, expr: name });
        return `{${p}}`;
      });
      continue;
    }
    const c = lookup(part.trim());
    if (c != null) value += c;
    else {
      unresolved.push(part.trim());
      value += `{${part.trim().split('.').pop()}}`;
    }
  }
  return { value, params, unresolved };
}

/** Models from fromJson factories, toJson maps and json_serializable classes. */
export function extractModels(files) {
  const models = {};
  for (const { path, text } of files) {
    const { code, noComments } = scanDart(text);
    for (const d of parseDeclarations(code)) {
      if (d.kind !== 'class' || d.name.startsWith('_')) continue;
      const start = code.indexOf('{', code.indexOf(d.name, lineStart(code, d.line)));
      if (start < 0) continue;
      const { end } = balanced(code, start);
      const body = noComments.slice(start, end);
      const bodyCode = code.slice(start, end);
      const serializable = new RegExp(`@JsonSerializable\\(([^)]*)\\)\\s*class\\s+${d.name}\\b`).exec(noComments);
      const hasFromJson = new RegExp(`factory\\s+${d.name}\\.fromJson\\s*\\(`).test(body);
      const hasToJson = /\btoJson\s*\(\s*\)/.test(body);
      if (!serializable && !hasFromJson && !hasToJson) continue;
      const fields = new Map();
      const declared = new Map();
      for (const m of bodyCode.matchAll(/(?:^|\n)\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:final|late\s+final|late)?\s*([A-Z][\w<>?, ]*?|int\??|double\??|num\??|bool\??|String\??|dynamic)\s+(\w+)\s*(?:=[^;]*)?;/g)) {
        declared.set(m[2], m[1].trim());
      }
      if (serializable) {
        const snake = /FieldRename\.snake/.test(serializable[1]);
        for (const [name, type] of declared) {
          const before = body.slice(0, body.search(new RegExp(`\\b${name}\\s*[;=]`)));
          const key = before.match(/@JsonKey\(\s*name:\s*['"]([^'"]+)['"][^)]*\)\s*(?:final\s+)?[\w<>?, ]+\s*$/)?.[1];
          fields.set(name, { name, json_name: key ?? (snake ? name.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase()) : name), ...schemaOf(type), required: !type.endsWith('?') });
        }
      }
      if (hasFromJson) {
        const fj = body.slice(body.search(new RegExp(`factory\\s+${d.name}\\.fromJson`)));
        const fjEnd = fj.indexOf(';\n') > 0 ? fj.indexOf(';\n') : fj.length;
        const seg = fj.slice(0, fjEnd + 1);
        for (const m of seg.matchAll(/(\w+)\s*:\s*([^,\n]*?json\[\s*['"]([^'"]+)['"]\s*\][\s\S]*?)(?=,\s*\n|\n\s*\)|,\s*\w+\s*:|$)/g)) {
          const [, name, expr, key] = m;
          const cast = expr.match(/json\[\s*['"][^'"]+['"]\s*\]\s*as\s+([\w<>?, ]+?)(?:\)|\s*\?\?|\s*$|\s*\.|,)/)?.[1]?.trim();
          const nested = expr.match(/(\w+)\.fromJson\(/)?.[1];
          const isList = /as\s+List|\.map\(/.test(expr);
          const nullable = /\?\?|as\s+[\w<>]+\?/.test(expr) || cast?.endsWith('?');
          let schema = nested ? (isList ? { type: 'array', items: null, ref: nested } : { type: 'object', ref: nested }) : schemaOf(cast ?? declared.get(name) ?? null);
          if (!nested && /\.toDouble\(\)/.test(expr)) schema = { type: 'number' };
          if (!nested && /DateTime\.parse/.test(expr)) schema = { type: 'string', format: 'date-time' };
          fields.set(name, { name, json_name: key, ...schema, nullable: Boolean(nullable), required: !nullable });
        }
      }
      if (hasToJson && !serializable) {
        const tj = body.slice(body.search(/\btoJson\s*\(\s*\)/));
        const map = tj.match(/\{([\s\S]*?)\}\s*;?/);
        if (map) {
          for (const m of map[1].matchAll(/(if\s*\([^)]*\)\s*)?['"]([\w.-]+)['"]\s*:\s*([^,\n]+)/g)) {
            const [, cond, key, val] = m;
            const name = val.trim().match(/^(\w+)/)?.[1];
            if ([...fields.values()].some((f) => f.json_name === key)) continue;
            const type = declared.get(name);
            fields.set(name ?? key, { name: name ?? key, json_name: key, ...schemaOf(type), required: !cond && !(type ?? '').endsWith('?'), nullable: (type ?? '').endsWith('?') });
          }
        }
      }
      models[d.name] = {
        name: d.name,
        fields: [...fields.values()],
        source: { file: path, line: d.line },
        serialization: serializable ? 'json_serializable' : hasFromJson && hasToJson ? 'fromJson/toJson' : hasFromJson ? 'fromJson' : 'toJson',
        unresolved: [...fields.values()].filter((f) => f.type == null).map((f) => `type of ${f.name}`),
      };
    }
  }
  return models;
}

function schemaOf(t) {
  const s = dartTypeToSchema(t);
  const out = { type: s.type ?? null };
  if (s.items !== undefined) out.items = s.items;
  if (s.ref) out.ref = s.ref;
  if (s.format) out.format = s.format;
  if (s.nullable !== undefined) out.nullable = s.nullable;
  return out;
}

function lineStart(text, line) {
  let idx = 0;
  for (let i = 1; i < line; i++) idx = text.indexOf('\n', idx) + 1;
  return idx;
}

/** The method enclosing `index`: { name, returnType, params: { name: type } }. */
function enclosingMethod(code, index) {
  const before = code.slice(0, index);
  const re = /([\w<>?,\s]+?)\s+(\w+)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*(?:async\s*)?(?:\{|=>)/g;
  let last = null;
  let m;
  while ((m = re.exec(before)) !== null) last = m;
  if (!last) return null;
  const params = {};
  for (const p of splitTopLevel(last[3].replace(/[{}[\]]/g, ''))) {
    const pm = p.replace(/^(required|this\.)\s*/, '').match(/([\w<>?, ]+?)\s+(\w+)(?:\s*=.*)?$/);
    if (pm) params[pm[2]] = pm[1].trim();
  }
  return { name: last[2], returnType: last[1].trim().split(/\s+/).pop(), params, index: last.index };
}

function queryKeys(expr) {
  if (!expr || !expr.trim().startsWith('{')) return { keys: [], dynamic: Boolean(expr) };
  return {
    keys: [...expr.matchAll(/(if\s*\([^)]*\)\s*)?['"]([\w.\-[\]]+)['"]\s*:\s*([\w.]+)?/g)].map((m) => ({ name: m[2], conditional: Boolean(m[1]), value: m[3] ?? null })),
    dynamic: false,
  };
}

/**
 * Extracts endpoints from Dart files.
 * files: [{ path, text, feature }]; returns { endpoints, models, base_urls, authentication, notes }.
 */
export function extractDartApi(files) {
  const constants = collectConstants(files);
  const lookup = (name) => constants.get(name) ?? null;
  const models = extractModels(files);
  const endpoints = [];
  const baseUrls = [];
  const notes = [];
  let auth = null;

  for (const { path, text, feature } of files) {
    const { code, noComments } = scanDart(text);

    // Authentication: interceptors/headers adding a bearer token.
    const authM = noComments.match(/['"]Authorization['"]\s*\]?\s*[:=]\s*['"]Bearer\s/);
    if (authM && !auth) auth = { scheme: 'bearer', source: { file: path, line: lineOf(noComments, authM.index) } };

    // Base URLs.
    for (const m of noComments.matchAll(/baseUrl\s*[:=]\s*([^,;\n)]+(?:\([^)]*\))?)/g)) {
      const expr = m[1].trim();
      const env = expr.match(/String\.fromEnvironment\(\s*['"](\w+)['"]/);
      const val = env ? null : evalStringExpr(expr, lookup);
      if (env) baseUrls.push({ name: env[1], value: `{${env[1]}}`, environment: null, source: { file: path, line: lineOf(noComments, m.index) }, unresolved: [`compile-time value ${env[1]}`] });
      else if (val && !val.unresolved.length && /^https?:/.test(val.value)) baseUrls.push({ name: 'baseUrl', value: val.value, environment: null, source: { file: path, line: lineOf(noComments, m.index) } });
    }

    // Dio receivers declared in this file.
    const dioNames = new Set([...noComments.matchAll(/\bDio\??\s+(\w+)\s*[;=,)]/g)].map((m) => m[1]));
    for (const m of noComments.matchAll(/(\w+(?:\.\w+)?)\s*\.\s*(get|post|put|patch|delete|head|request)\s*(<[^(]*?>)?\s*\(/g)) {
      const receiver = m[1];
      const isDio = dioNames.has(receiver.split('.').pop()) || /dio$/i.test(receiver);
      const isHttp = !isDio && (/^(http|client|_client|httpClient)$/.test(receiver));
      if (!isDio && !isHttp) continue;
      const open = m.index + m[0].length - 1;
      const { inner } = balanced(noComments, open);
      const args = parseArgs(inner);
      let method = m[2].toUpperCase();
      if (method === 'REQUEST') {
        const mm = (args.named.options ?? '').match(/method:\s*['"](\w+)['"]/);
        if (!mm) {
          notes.push(`${path}:${lineOf(noComments, m.index)}: dio.request without a literal method; skipped.`);
          continue;
        }
        method = mm[1].toUpperCase();
      }
      let pathExpr = args.positional[0];
      if (!pathExpr) continue;
      if (isHttp) {
        const u = pathExpr.match(/Uri\.(?:parse|https?)\(([\s\S]*)\)$/);
        if (!u) continue;
        const uargs = parseArgs(u[1]);
        pathExpr = /Uri\.https?/.test(pathExpr) ? uargs.positional[1] ?? "''" : uargs.positional[0];
      }
      const line = lineOf(noComments, m.index);
      const ev = evalStringExpr(pathExpr, lookup);
      let p = ev.value;
      const unresolved = [...ev.unresolved.map((u) => `path expression ${u}`)];
      let base = null;
      const abs = p.match(/^(https?:\/\/[^/]+)(\/.*)?$/);
      if (abs) {
        base = abs[1];
        p = abs[2] ?? '/';
      } else if (/^\{\w+\}\//.test(p) && ev.params[0] && /base|url|host/i.test(ev.params[0].expr)) {
        unresolved.push(`base URL ${ev.params[0].expr}`);
        p = p.replace(/^\{\w+\}/, '');
        ev.params.shift();
      }
      if (!p.startsWith('/')) p = '/' + p;
      const params = ev.params.map((x) => ({ name: x.name, in: 'path', required: true, type: 'string' }));
      const q = queryKeys(args.named.queryParameters);
      const encl = enclosingMethod(code, m.index);
      for (const k of q.keys) {
        const declared = k.value && encl?.params[k.value];
        params.push({ name: k.name, in: 'query', required: k.conditional || declared?.endsWith('?') ? false : null, type: declared ? dartTypeToSchema(declared).type : null });
      }
      if (q.dynamic) unresolved.push('query parameters built dynamically');
      let requestModel = null;
      const data = args.named.data ?? (isHttp ? args.named.body : null);
      if (data) {
        const dm = data.match(/^(\w+)\.toJson\(\)/) ?? data.match(/^jsonEncode\((\w+)(?:\.toJson\(\))?\)/);
        if (dm) {
          requestModel = encl?.params[dm[1]] ? unwrapType(encl.params[dm[1]]).type : null;
          if (!requestModel) unresolved.push(`request body type of ${dm[1]}`);
        } else if (/^FormData/.test(data)) {
          requestModel = null;
          unresolved.push('multipart form body');
        } else if (/^\{/.test(data)) {
          const name = `${encl?.name ? encl.name[0].toUpperCase() + encl.name.slice(1) : method}Body`;
          models[name] = { name, fields: queryKeys(data).keys.map((k) => ({ name: k.name, json_name: k.name, type: null, required: !k.conditional })), source: { file: path, line }, serialization: 'inline map', unresolved: ['field types of inline body'] };
          requestModel = name;
        } else unresolved.push('request body');
      }
      // Response model: fromJson inside the enclosing method, then generic/return type.
      let responseModel = null;
      let responseList = false;
      if (encl) {
        const methodBody = noComments.slice(encl.index, noComments.indexOf('\n  }', m.index) > 0 ? noComments.indexOf('\n  }', m.index) : undefined);
        const fj = methodBody.match(/(\w+)\.fromJson\(/);
        const rt = unwrapType(encl.returnType);
        if (fj) {
          responseModel = fj[1];
          responseList = rt.list;
        } else if (rt.type && rt.type !== 'void' && !DART_TYPES[rt.type] && rt.type !== 'dynamic') {
          responseModel = rt.type;
          responseList = rt.list;
        }
        if (rt.type === 'void') responseModel = null;
      }
      const id = `${method}:${p}`;
      const existing = endpoints.find((e) => e.id === id);
      const src = { file: path, line };
      if (existing) {
        existing.related.call_sites.push(`${path}:${line}`);
        continue;
      }
      endpoints.push({
        id,
        feature: feature ?? null,
        method,
        path: p,
        base_url: base,
        summary: encl ? `${encl.name}` : null,
        tags: feature ? [feature] : [],
        parameters: params,
        request_model: requestModel,
        response_model: responseModel ? (responseList ? `List<${responseModel}>` : responseModel) : null,
        error_models: [],
        authentication: null,
        pagination: q.keys.some((k) => /^(page|offset|cursor|limit|per_page|page_size)$/.test(k.name)) ? { style: q.keys.find((k) => /cursor/.test(k.name)) ? 'cursor' : 'page', parameters: q.keys.filter((k) => /^(page|offset|cursor|limit|per_page|page_size)$/.test(k.name)).map((k) => k.name) } : null,
        source: src,
        related: { client: [`${path}${encl ? `#${encl.name}` : ''}`], call_sites: [`${path}:${line}`] },
        confidence: unresolved.length ? (unresolved.some((u) => u.startsWith('path')) ? 'low' : 'medium') : 'high',
        unresolved,
        client: isDio ? 'dio' : 'http',
      });
    }

    // Retrofit: @RestApi + @GET('/path') methods.
    if (/@RestApi\s*\(/.test(noComments)) {
      const rb = noComments.match(/@RestApi\(\s*baseUrl:\s*['"]([^'"]+)['"]/);
      if (rb) baseUrls.push({ name: 'retrofit', value: rb[1], environment: null, source: { file: path, line: lineOf(noComments, rb.index) } });
      for (const m of noComments.matchAll(/@(GET|POST|PUT|PATCH|DELETE|HEAD)\(\s*(['"][^'"]*['"]|[\w.]+)\s*\)\s*([\s\S]*?)\b(\w+)\s*\(([\s\S]*?)\)\s*;/g)) {
        const [, method, pathExpr, ret, name, paramsText] = m;
        const ev = evalStringExpr(pathExpr, lookup);
        const p = ('/' + ev.value.replace(/^\//, '')).replace(/\{(\w+)\}/g, '{$1}');
        const params = [];
        let requestModel = null;
        for (const pa of splitTopLevel(paramsText.replace(/^\s*\{|\}\s*$/g, ''))) {
          const am = pa.match(/@(Path|Query|Body|Header|Field|Part)\((?:\s*['"]([^'"]+)['"])?[^)]*\)\s*(?:required\s+)?([\w<>?, ]+?)\s+(\w+)\s*$/);
          if (!am) continue;
          const [, kind, key, type, pname] = am;
          if (kind === 'Body') requestModel = unwrapType(type).type;
          else if (kind === 'Path') params.push({ name: key ?? pname, in: 'path', required: true, type: dartTypeToSchema(type).type });
          else if (kind === 'Query') params.push({ name: key ?? pname, in: 'query', required: !type.trim().endsWith('?'), type: dartTypeToSchema(type).type });
          else if (kind === 'Header') params.push({ name: key ?? pname, in: 'header', required: !type.trim().endsWith('?'), type: 'string' });
        }
        const rt = unwrapType(ret.replace(/@\w+(\([^)]*\))?/g, '').trim());
        const line = lineOf(noComments, m.index);
        endpoints.push({
          id: `${method}:${p}`,
          feature: feature ?? null,
          method,
          path: p,
          base_url: null,
          summary: name,
          tags: feature ? [feature] : [],
          parameters: params,
          request_model: requestModel,
          response_model: rt.type && rt.type !== 'void' ? (rt.list ? `List<${rt.type}>` : rt.type) : null,
          error_models: [],
          authentication: params.some((x) => x.in === 'header' && /authorization/i.test(x.name)) ? 'bearer' : null,
          pagination: null,
          source: { file: path, line },
          related: { client: [`${path}#${name}`], call_sites: [`${path}:${line}`] },
          confidence: ev.unresolved.length ? 'low' : 'high',
          unresolved: ev.unresolved.map((u) => `path expression ${u}`),
          client: 'retrofit',
        });
      }
    }
  }

  if (auth) for (const e of endpoints) if (!e.authentication && e.client === 'dio') e.authentication = 'bearer';
  // Keep only models reachable from endpoints (plus nested refs).
  const used = new Set();
  const visit = (n) => {
    const base = n?.replace(/^List<(.+)>$/, '$1');
    if (!base || used.has(base) || !models[base]) return;
    used.add(base);
    for (const f of models[base].fields) visit(f.ref);
  };
  for (const e of endpoints) {
    visit(e.request_model);
    visit(e.response_model);
    for (const m of [e.request_model, e.response_model]) {
      const base = m?.replace(/^List<(.+)>$/, '$1');
      if (base && !models[base]) e.unresolved.push(`model ${base} not found in source`);
    }
  }
  const usedModels = Object.fromEntries([...used].map((k) => [k, models[k]]));
  return { endpoints, models: usedModels, base_urls: dedupeBase(baseUrls), authentication: auth, notes };
}

function dedupeBase(list) {
  const seen = new Set();
  return list.filter((b) => (seen.has(b.value) ? false : seen.add(b.value)));
}
