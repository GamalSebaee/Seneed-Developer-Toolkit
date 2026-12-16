// Kotlin / Java API extraction for Android: Retrofit interfaces (Kotlin and
// Java), Gson / Moshi / kotlinx.serialization data classes, Java POJOs and
// enums. Ktor and OkHttp calls come from kotlin-http.mjs. Partial by design: URLs built by
// helper classes are reported, not modelled.
import { stripCLike, lineAt } from '../../../../core/utilities/source.mjs';
import { balanced, splitTopLevel } from '../../../../core/utilities/calls.mjs';
import { extractHttpCalls } from './kotlin-http.mjs';

const PRIMS = {
  String: 'string', CharSequence: 'string', Char: 'string', char: 'string',
  Int: 'integer', Long: 'integer', Short: 'integer', Byte: 'integer', int: 'integer', long: 'integer', short: 'integer', byte: 'integer', Integer: 'integer', BigInteger: 'integer',
  Double: 'number', Float: 'number', double: 'number', float: 'number', BigDecimal: 'number', Number: 'number',
  Boolean: 'boolean', boolean: 'boolean',
  Any: null, Object: null, JsonElement: null, JsonObject: 'object',
};
const DATES = new Set(['Instant', 'Date', 'LocalDateTime', 'OffsetDateTime', 'ZonedDateTime', 'LocalDate']);
const WRAPPERS = /^(?:Response|HttpResponse|Call|ApolloResponse|Single|Maybe|Observable|Flowable|Flow|Deferred|Result|LiveData|retrofit2\.Response|retrofit2\.Call)<(.+)>$/;
const LIST = /^(?:List|ImmutableList|PersistentList|MutableList|ArrayList|Set|MutableSet|Collection|Iterable|Array|java\.util\.List)<(.+)>$/;
const NO_BODY = new Set(['Unit', 'Void', 'void', 'ResponseBody', 'HttpResponse', 'ByteArray', 'Completable', 'okhttp3.ResponseBody', 'Nothing']);
const PAGE_PARAM = /^(page|offset|cursor|limit|per_page|page_size|pageSize|perPage)$/;

const clean = (t) => (t ?? '').replace(/\s+/g, '').replace(/^(?:in|out)/, '');

/** Strips Retrofit/Rx/coroutine wrappers; returns { type, list }. */
export function unwrapKotlinType(t) {
  let s = clean(t).replace(/\?$/, '');
  for (let i = 0; i < 4; i++) {
    const m = s.match(WRAPPERS);
    if (!m) break;
    s = splitGenerics(m[1])[0].replace(/\?$/, '');
  }
  const arr = s.match(/^(\w+)\[\]$/);
  if (arr) return { type: arr[1], list: true };
  const l = s.match(LIST);
  if (l) return { type: l[1].replace(/\?$/, ''), list: true };
  return { type: s || null, list: false };
}

export function kotlinTypeToSchema(t, enums = {}) {
  const raw = clean(t);
  if (!raw) return { type: null };
  const nullable = raw.endsWith('?');
  const base = raw.replace(/\?$/, '').replace(/^(?:kotlin|java\.lang|java\.util)\./, '');
  const arr = base.match(/^(\w+)\[\]$/);
  const list = arr ? [null, arr[1]] : base.match(LIST);
  if (list) {
    const inner = list[1].replace(/\?$/, '');
    if (inner in PRIMS) return { type: 'array', items: PRIMS[inner] ?? 'object', nullable };
    if (DATES.has(inner)) return { type: 'array', items: 'string', nullable };
    return { type: 'array', items: null, ref: inner, nullable };
  }
  if (/^(?:Map|MutableMap|HashMap|LinkedHashMap)</.test(base)) return { type: 'object', nullable };
  if (base in PRIMS) return { type: PRIMS[base] ?? 'object', nullable };
  if (DATES.has(base)) return { type: 'string', format: base === 'LocalDate' ? 'date' : 'date-time', nullable };
  if (base === 'UUID') return { type: 'string', format: 'uuid', nullable };
  if (enums[base]) return { type: 'string', enum: enums[base], nullable };
  return { type: 'object', ref: base, nullable };
}

/** `const val X = "..."` (Kotlin, also as Owner.X) and `static final String X = "..."` (Java). */
function collectConstants(files) {
  const raw = new Map();
  for (const { code } of files) {
    const owners = [...code.matchAll(/\b(?:object|class|interface)\s+(\w+)[^{]*\{/g)].map((m) => ({ name: m[1], at: m.index }));
    const ownerAt = (i) => owners.filter((o) => o.at < i).at(-1)?.name ?? null;
    for (const m of code.matchAll(/\bconst\s+val\s+(\w+)\s*(?::\s*String\s*)?=\s*([^\n;]+)/g)) {
      raw.set(m[1], m[2].trim());
      const o = ownerAt(m.index);
      if (o) raw.set(`${o}.${m[1]}`, m[2].trim());
    }
    for (const m of code.matchAll(/\bstatic\s+final\s+String\s+(\w+)\s*=\s*([^;]+);/g)) {
      raw.set(m[1], m[2].trim());
      const o = ownerAt(m.index);
      if (o) raw.set(`${o}.${m[1]}`, m[2].trim());
    }
  }
  const resolved = new Map();
  const evalName = (name, depth = 0) => {
    if (resolved.has(name)) return resolved.get(name);
    const expr = raw.get(name);
    if (expr == null || depth > 8) return null;
    const v = evalKotlinString(expr, (n) => evalName(n, depth + 1));
    resolved.set(name, v.unresolved.length ? null : v.value);
    return resolved.get(name);
  };
  for (const k of raw.keys()) evalName(k);
  return resolved;
}

/** Evaluates `"a" + CONST + "$X/${Y}"`. Unknown pieces become `{name}` and are reported. */
export function evalKotlinString(expr, lookup) {
  let value = '';
  const unresolved = [];
  const params = [];
  for (const part of splitTopLevel(expr.trim(), '+')) {
    const p = part.trim();
    const lit = p.match(/^"([\s\S]*)"$/);
    if (lit) {
      value += lit[1].replace(/\$\{([\w.]+)\}|\$(\w+)/g, (_, a, b) => {
        const n = a ?? b;
        const v = lookup(n);
        if (v != null) return v;
        params.push({ name: n.split('.').pop(), expr: n });
        return `{${n.split('.').pop()}}`;
      });
      continue;
    }
    const v = /^[\w.]+$/.test(p) ? lookup(p) : null;
    if (v != null) value += v;
    else {
      const name = (p.match(/(\w+)\W*$/)?.[1] ?? 'value');
      unresolved.push(p);
      params.push({ name, expr: p });
      value += `{${name}}`;
    }
  }
  return { value, unresolved, params };
}

/** Enum classes: `enum class Status { @SerializedName("pending") PENDING, ... }` and Java enums. */
function collectEnums(files) {
  const enums = {};
  for (const { code } of files) {
    for (const m of code.matchAll(/\benum\s+(?:class\s+)?(\w+)[^{]*\{/g)) {
      const { inner } = balanced(code, m.index + m[0].length - 1);
      const head = inner.split(';')[0];
      const values = [];
      for (const part of splitTopLevel(head)) {
        const named = part.match(/@(?:SerializedName|SerialName|Json)\(\s*(?:name\s*=\s*|value\s*=\s*)?"([^"]+)"/)?.[1];
        const id = part.replace(/@[\w.:]+(\([^)]*\))?/g, '').trim().match(/^([A-Za-z_]\w*)/)?.[1];
        if (id) values.push(named ?? id);
      }
      if (values.length) enums[m[1]] = values;
    }
  }
  return enums;
}

const jsonNameOf = (annotations) => annotations.match(/@(?:field:|param:|get:)?(?:SerializedName|SerialName|Json)\(\s*(?:name\s*=\s*|value\s*=\s*)?"([^"]+)"/)?.[1] ?? null;

/** Data classes (constructor properties) and Java POJOs (fields). */
export function extractKotlinModels(files, enums = collectEnums(files)) {
  const models = {};
  for (const { path, code } of files) {
    for (const m of code.matchAll(/((?:@[\w.]+(?:\([^)]*\))?\s*)*)(?:(?:public|internal|private|final|open)\s+)*(data\s+)?class\s+(\w+)\s*(?:<([^>]*)>)?\s*\(/g)) {
      if (!m[2] && !/@(?:Serializable|JsonClass)\b/.test(m[1])) continue;
      const name = m[3];
      const generics = (m[4] ?? '').split(',').map((g) => g.trim().replace(/^(?:out|in)\s+/, '').split(':')[0].trim()).filter(Boolean);
      const { inner } = balanced(code, m.index + m[0].length - 1);
      const fields = [];
      for (const p of splitTopLevel(inner)) {
        const pm = p.match(/^([\s\S]*?)\b(?:val|var)\s+(\w+)\s*:\s*([^=]+?)\s*(=\s*[\s\S]+)?$/);
        if (!pm) continue;
        const [, ann, fname, type, def] = pm;
        const schema = kotlinTypeToSchema(type, enums);
        fields.push({ name: fname, json_name: jsonNameOf(ann) ?? fname, ...(generics.length ? { kotlin_type: type } : {}), ...schema, nullable: Boolean(schema.nullable), required: !schema.nullable && !def });
      }
      const serialization = /@Serializable\b/.test(m[1]) ? 'kotlinx.serialization' : /@JsonClass\b/.test(m[1]) || /@Json\(/.test(inner) ? 'moshi' : /@SerializedName\(/.test(inner) ? 'gson' : 'data class';
      models[name] = { name, fields, source: { file: path, line: lineAt(code, m.index + m[1].length) }, serialization, ...(generics.length ? { generics } : {}), unresolved: fields.filter((f) => f.type == null).map((f) => `type of ${f.name}`) };
    }
    if (!path.endsWith('.java')) continue;
    for (const m of code.matchAll(/\bclass\s+(\w+)[^{]*\{/g)) {
      if (models[m[1]]) continue;
      const { inner } = balanced(code, m.index + m[0].length - 1);
      const fields = [];
      for (const f of inner.matchAll(/((?:@[\w.]+(?:\([^)]*\))?\s*)*)(?:private|public|protected)\s+(?!static)(?:final\s+)?([\w<>, .[\]?]+?)\s+(\w+)\s*(?:=[^;]*)?;/g)) {
        const schema = kotlinTypeToSchema(f[2], enums);
        fields.push({ name: f[3], json_name: jsonNameOf(f[1]) ?? f[3], ...schema, nullable: null, required: null });
      }
      if (fields.length) models[m[1]] = { name: m[1], fields, source: { file: path, line: lineAt(code, m.index) }, serialization: /@SerializedName/.test(inner) ? 'gson' : 'java fields', unresolved: ['required-ness and nullability are not declared in Java'] };
    }
  }
  return models;
}

/**
 * The model a request or response type stands for. `ApiResponse<OrderDto>` becomes its own model
 * (ApiResponseOfOrderDto) with the type filled in; an unknown wrapper such as NetworkResult<OrderDto> is opened.
 */
function modelNamer(models, enums) {
  const name = (type) => {
    const u = unwrapKotlinType(type);
    if (!u.type || NO_BODY.has(u.type) || u.type in PRIMS || DATES.has(u.type) || /^(?:Map|MutableMap|HashMap)</.test(u.type)) return null;
    const g = u.type.match(/^([\w.]+)<(.+)>$/);
    if (!g) return u.list ? `List<${u.type}>` : u.type;
    const template = models[g[1]];
    const args = splitGenerics(g[2]);
    if (!template?.generics) return name(args[0]);
    const label = `${g[1]}Of${args.map((a) => a.replace(/\?/g, '').replace(LIST, '$1List').replace(/\W/g, '')).join('')}`;
    if (!models[label]) {
      const made = { ...template, name: label };
      delete made.generics;
      models[label] = made;
      made.fields = template.fields.map(({ kotlin_type: type, ...f }) => {
        const filled = template.generics.reduce((t, p, i) => t.replace(new RegExp(`\\b${p}\\b`, 'g'), args[i] ?? 'Any'), clean(type));
        const { ref, items, format, enum: values, ...rest } = f;
        const nullable = f.nullable || filled.endsWith('?');
        // Nested generics (Page<OrderDto> inside ApiResponse) get their own model too.
        const inner = name(filled);
        const schema = kotlinTypeToSchema(filled, enums);
        if (schema.ref && inner) schema.ref = inner.replace(/^List<(.+)>$/, '$1');
        return { ...rest, ...schema, nullable };
      });
    }
    return u.list ? `List<${label}>` : label;
  };
  return name;
}

/** Splits `A<B, C>, D` at the commas outside angle brackets. */
function splitGenerics(text) {
  const out = [''];
  let depth = 0;
  for (const c of text) {
    if (c === '<') depth++;
    if (c === '>') depth--;
    if (c === ',' && depth === 0) out.push('');
    else out[out.length - 1] += c;
  }
  return out;
}

const HTTP_ANN = /@(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s*\(\s*(?:value\s*=\s*)?([^)]*?)\s*\)|@HTTP\s*\(([^)]*)\)/g;

function parseParam(p) {
  const annos = [...p.matchAll(/@(Path|Query|QueryMap|QueryName|Body|Header|HeaderMap|Field|FieldMap|Part|PartMap|Url|Tag)\b(?:\(\s*(?:value\s*=\s*)?(?:"([^"]*)")?[^)]*\))?/g)];
  if (!annos.length) return null;
  const rest = p.replace(/@[\w.]+(?:\([^)]*\))?/g, '').replace(/\bfinal\b/g, '').trim();
  const kt = rest.match(/^(\w+)\s*:\s*(.+?)(?:\s*=.*)?$/);
  const jv = !kt && rest.match(/^(.+?)\s+(\w+)$/);
  return { kind: annos[0][1], key: annos[0][2] ?? null, name: kt?.[1] ?? jv?.[2] ?? null, type: kt?.[2] ?? jv?.[1] ?? null, java: !kt };
}

/**
 * files: [{ path, text, feature }] (Kotlin, Java and Gradle files);
 * returns { endpoints, models, base_urls, authentication, notes }.
 */
export function extractKotlinApi(files, { gradle = [] } = {}) {
  const src = files.map((f) => ({ ...f, code: stripCLike(f.text, { keepStrings: true }) }));
  const constants = collectConstants(src);
  const lookup = (n) => constants.get(n) ?? null;
  const enums = collectEnums(src);
  const models = extractKotlinModels(src, enums);
  const modelOf = modelNamer(models, enums);
  const endpoints = [];
  const baseUrls = [];
  const notes = [];
  let auth = null;

  for (const { path, code, feature } of src) {
    const authM = code.match(/"Authorization"\s*,\s*"Bearer\s|"Authorization:\s*Bearer\s/);
    if (authM && !auth) auth = { scheme: 'bearer', source: { file: path, line: lineAt(code, authM.index) } };
    for (const m of code.matchAll(/\.baseUrl\(\s*([^)]+?)\s*\)/g)) {
      const expr = m[1];
      const bc = expr.match(/BuildConfig\.(\w+)/);
      if (bc) baseUrls.push({ name: bc[1], value: `{${bc[1]}}`, environment: null, source: { file: path, line: lineAt(code, m.index) }, unresolved: [`build config value ${bc[1]}`] });
      else {
        const v = evalKotlinString(expr, lookup);
        if (!v.unresolved.length && /^https?:/.test(v.value)) baseUrls.push({ name: 'baseUrl', value: v.value, environment: null, source: { file: path, line: lineAt(code, m.index) } });
      }
    }
    if (!/@(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|HTTP)\s*\(/.test(code)) continue;

    const owner = (i) => [...code.slice(0, i).matchAll(/\binterface\s+(\w+)/g)].at(-1)?.[1] ?? null;
    HTTP_ANN.lastIndex = 0;
    let m;
    while ((m = HTTP_ANN.exec(code)) !== null) {
      let method = m[1];
      let pathExpr = m[2];
      let hasBodyFlag = false;
      if (m[3] != null) {
        method = m[3].match(/method\s*=\s*"(\w+)"/)?.[1];
        pathExpr = m[3].match(/path\s*=\s*([^,)]+)/)?.[1]?.trim() ?? '""';
        hasBodyFlag = /hasBody\s*=\s*true/.test(m[3]);
        if (!method) continue;
      }
      const after = code.slice(m.index + m[0].length);
      const next = after.search(/@(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|HTTP)\s*\(/);
      const scope = next >= 0 ? after.slice(0, next) : after;
      const kt = scope.match(/\bfun\s+(\w+)\s*\(/);
      const jv = !kt && scope.match(/(?:^|\s)([\w<>?,\s.[\]]+?)\s+(\w+)\s*\(/);
      const sig = kt ?? jv;
      if (!sig) continue;
      const openAt = m.index + m[0].length + sig.index + sig[0].length - 1;
      const { inner, end } = balanced(code, openAt);
      const fname = kt ? kt[1] : jv[2];
      const retType = kt ? (code.slice(end).match(/^\s*:\s*([^\n{}=;]+)/)?.[1] ?? 'Unit') : jv[1].replace(/@[\w.]+(\([^)]*\))?/g, '').trim().split(/\s+/).pop();
      const between = scope.slice(0, sig.index);
      const formEncoded = /@FormUrlEncoded/.test(between) || /@FormUrlEncoded/.test(code.slice(Math.max(0, m.index - 200), m.index));
      const multipart = /@Multipart/.test(between) || /@Multipart/.test(code.slice(Math.max(0, m.index - 200), m.index));

      const ev = evalKotlinString(pathExpr || '""', lookup);
      const unresolved = ev.unresolved.map((u) => `path expression ${u}`);
      let p = ev.value;
      let base = null;
      const abs = p.match(/^(https?:\/\/[^/]+)(\/.*)?$/);
      if (abs) [base, p] = [abs[1], abs[2] ?? '/'];
      p = '/' + p.replace(/^\//, '').split('?')[0];
      const params = [];
      let requestModel = null;
      const formFields = [];
      let endpointAuth = null;
      for (const raw of splitTopLevel(inner)) {
        const pa = parseParam(raw);
        if (!pa) continue;
        const schema = kotlinTypeToSchema(pa.type, enums);
        const optional = pa.java ? null : clean(pa.type).endsWith('?');
        switch (pa.kind) {
          case 'Path':
            params.push({ name: pa.key ?? pa.name, in: 'path', required: true, type: schema.type === 'object' ? 'string' : schema.type });
            break;
          case 'Query':
          case 'QueryName':
            params.push({ name: pa.key ?? pa.name, in: 'query', required: optional == null ? null : !optional, type: schema.type === 'object' && !schema.enum ? 'string' : schema.type });
            break;
          case 'QueryMap':
            unresolved.push('query parameters passed as a map');
            break;
          case 'Header':
            if (/^authorization$/i.test(pa.key ?? '')) endpointAuth = 'bearer';
            else params.push({ name: pa.key ?? pa.name, in: 'header', required: optional == null ? null : !optional, type: 'string' });
            break;
          case 'HeaderMap':
            unresolved.push('headers passed as a map');
            break;
          case 'Body': {
            const u = unwrapKotlinType(pa.type);
            requestModel = modelOf(pa.type);
            if (u.type === 'RequestBody') {
              requestModel = null;
              unresolved.push('raw RequestBody');
            }
            break;
          }
          case 'Field':
            formFields.push({ name: pa.key ?? pa.name, json_name: pa.key ?? pa.name, ...schema, nullable: Boolean(optional), required: optional == null ? null : !optional });
            break;
          case 'FieldMap':
          case 'PartMap':
          case 'Part':
            unresolved.push(pa.kind.startsWith('Part') ? 'multipart body' : 'form fields passed as a map');
            break;
          case 'Url':
            unresolved.push('URL supplied at call time (@Url)');
            break;
        }
      }
      if (formFields.length) {
        const name = `${fname[0].toUpperCase()}${fname.slice(1)}Form`;
        models[name] = { name, fields: formFields, source: { file: path, line: lineAt(code, m.index) }, serialization: 'form-urlencoded', unresolved: [] };
        requestModel = name;
      }
      if (hasBodyFlag && !requestModel) unresolved.push('request body');
      const responseModel = modelOf(retType);
      const line = lineAt(code, m.index);
      const iface = owner(m.index);
      const id = `${method}:${p}`;
      const existing = endpoints.find((e) => e.id === id);
      if (existing) {
        existing.related.call_sites.push(`${path}:${line}`);
        continue;
      }
      const pageParams = params.filter((x) => x.in === 'query' && PAGE_PARAM.test(x.name));
      endpoints.push({
        id,
        feature: feature ?? null,
        method,
        path: p,
        base_url: base,
        summary: fname,
        tags: feature ? [feature] : [],
        parameters: params,
        request_model: requestModel,
        response_model: responseModel,
        request_content_type: formEncoded ? 'application/x-www-form-urlencoded' : multipart ? 'multipart/form-data' : undefined,
        error_models: [],
        authentication: endpointAuth,
        pagination: pageParams.length ? { style: pageParams.some((x) => x.name === 'cursor') ? 'cursor' : 'page', parameters: pageParams.map((x) => x.name) } : null,
        source: { file: path, line },
        related: { client: [`${path}${iface ? `#${iface}.${fname}` : `#${fname}`}`], call_sites: [`${path}:${line}`] },
        confidence: unresolved.some((u) => u.startsWith('path') || u.startsWith('URL')) ? 'low' : unresolved.length ? 'medium' : 'high',
        unresolved,
        client: 'retrofit',
      });
    }
  }

  const http = extractHttpCalls(src, { lookup, evaluate: evalKotlinString });
  notes.push(...http.notes);
  baseUrls.push(...http.bases);
  auth ??= http.auth;
  for (const c of http.calls) {
    const abs = c.url.value.match(/^(https?:\/\/[^/]+)(\/.*)?$/);
    const [pathOnly, qs] = (abs ? abs[2] ?? '/' : c.url.value).split('?');
    const p = `/${pathOnly.replace(/^\/+/, '')}`;
    const params = [];
    const typeOf = (from) => (from ? kotlinTypeToSchema(c.fn.params[from].type, enums) : { type: null });
    const query = (name, schema, required) => params.some((x) => x.name === name && x.in === 'query') || params.push({ name, in: 'query', required, type: schema.type === 'object' ? 'string' : schema.type });
    for (const f of c.fields) if (!p.includes(`{${f.name}}`)) query(f.name, kotlinTypeToSchema(f.type, enums), !f.optional);
    for (const kv of (qs ?? '').split('&').filter(Boolean)) {
      const [name, value] = kv.split('=');
      const from = value?.match(/^\{(\w+)\}$/)?.[1];
      query(name, typeOf(c.fn.params[from] ? from : null), c.fn.params[from] ? !c.fn.params[from].optional : null);
    }
    for (const q of c.query) query(q.name, typeOf(q.from), q.from ? !c.fn.params[q.from].optional : null);
    for (const name of [...p.matchAll(/\{(\w+)\}/g)].map((x) => x[1])) params.push({ name, in: 'path', required: true, type: c.fn.params[name] ? typeOf(name).type ?? 'string' : 'string' });
    const requestModel = c.body ? modelOf(c.body) : null;
    const unresolved = [...c.url.unresolved.filter((u) => !/^\w+$/.test(u)).map((u) => `path expression ${u}`), ...(c.hasBody && !requestModel ? ['request body'] : []), ...c.unresolved];
    const id = `${c.method}:${p}`;
    const existing = endpoints.find((e) => e.id === id);
    if (existing) {
      existing.related.call_sites.push(`${c.file}:${c.line}`);
      continue;
    }
    const pageParams = params.filter((x) => x.in === 'query' && PAGE_PARAM.test(x.name));
    endpoints.push({
      id,
      feature: c.feature ?? null,
      method: c.method,
      path: p,
      base_url: abs?.[1] ?? null,
      summary: c.fn.name,
      tags: c.feature ? [c.feature] : [],
      parameters: params,
      request_model: requestModel,
      response_model: c.response ? modelOf(c.response) : null,
      error_models: [],
      authentication: c.auth ?? null,
      pagination: pageParams.length ? { style: pageParams.some((x) => x.name === 'cursor') ? 'cursor' : 'page', parameters: pageParams.map((x) => x.name) } : null,
      source: { file: c.file, line: c.line },
      related: { client: [`${c.file}#${c.fn.name}`], call_sites: [`${c.file}:${c.line}`] },
      confidence: unresolved.some((u) => u.startsWith('path')) ? 'low' : unresolved.length ? 'medium' : 'high',
      unresolved,
      client: c.client,
    });
  }

  // Base URLs declared per build type / flavor: buildConfigField("String", "API_BASE_URL", "\"https://...\"").
  for (const { path, text } of gradle) {
    for (const m of text.matchAll(/buildConfigField\s*\(?\s*"String"\s*,\s*"(\w+)"\s*,\s*"\\"(https?:\/\/[^"\\]+)\\""/g)) {
      const before = text.slice(0, m.index);
      const env = [...before.matchAll(/(?:getByName|create|register)\(\s*"(\w+)"\s*\)|\b(debug|release|staging|dev|prod|production|qa)\s*\{/g)].at(-1);
      baseUrls.push({ name: m[1], value: m[2], environment: env ? env[1] ?? env[2] : null, source: { file: path, line: lineAt(text, m.index) } });
    }
  }

  for (const e of endpoints) {
    for (const x of e.parameters) if (x.in === 'path' && !e.path.includes(`{${x.name}}`)) e.unresolved.push(`path parameter ${x.name} not in path`);
    for (const name of [...e.path.matchAll(/\{(\w+)\}/g)].map((x) => x[1])) if (!e.parameters.some((x) => x.in === 'path' && x.name === name)) e.parameters.push({ name, in: 'path', required: true, type: 'string' });
    if (!e.authentication && auth) e.authentication = 'bearer';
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
    if (e.request_content_type === undefined) delete e.request_content_type;
  }
  // A BuildConfig placeholder is redundant once Gradle supplies the real values.
  const concrete = new Set(baseUrls.filter((b) => !b.unresolved).map((b) => b.name));
  const kept = baseUrls.filter((b) => !(b.unresolved && concrete.has(b.name)));
  const seen = new Set();
  return {
    endpoints,
    models: Object.fromEntries([...used].map((k) => [k, { ...models[k], fields: models[k].fields.map(({ kotlin_type: _, ...f }) => f), generics: undefined }])),
    base_urls: kept.filter((b) => (seen.has(b.value + b.environment) ? false : seen.add(b.value + b.environment))),
    authentication: auth,
    notes: [...new Set(notes)],
  };
}
