// Importers: OpenAPI 3.x, Swagger 2.0 and Postman v2.x into the normalized API index.
// Postman scripts are never executed (they are counted and dropped); credentials and
// secret-looking values are never copied; example payloads are treated as examples,
// so fields inferred from them have unknown required-ness.

const JSON_TYPES = new Set(['string', 'integer', 'number', 'boolean', 'array', 'object']);

const normPath = (p) => ('/' + String(p).replace(/^\/+/, '')).replace(/\/+$/, '') || '/';

function refName(ref) {
  return ref ? decodeURIComponent(ref.split('/').pop()) : null;
}

function resolve(doc, ref) {
  return ref
    .replace(/^#\//, '')
    .split('/')
    .reduce((o, k) => (o == null ? undefined : o[k]), doc);
}

/** Converts a JSON schema (OpenAPI flavour) into model fields, registering nested inline objects. */
function schemaToModel(name, schema, doc, models, source, depth = 0) {
  if (models[name] || depth > 6) return name;
  const s = schema?.$ref ? resolve(doc, schema.$ref) ?? {} : schema ?? {};
  const merged = { properties: {}, required: [] };
  for (const part of [s, ...(s.allOf ?? [])]) {
    const p = part.$ref ? resolve(doc, part.$ref) ?? {} : part;
    Object.assign(merged.properties, p.properties ?? {});
    merged.required.push(...(p.required ?? []));
  }
  models[name] = { name, fields: [], source, unresolved: [] };
  for (const [key, raw] of Object.entries(merged.properties)) {
    const prop = raw ?? {};
    const f = { name: key, json_name: key, required: merged.required.includes(key), nullable: Boolean(prop.nullable || (Array.isArray(prop.type) && prop.type.includes('null'))) };
    const t = Array.isArray(prop.type) ? prop.type.find((x) => x !== 'null') : prop.type;
    if (prop.$ref) Object.assign(f, { type: 'object', ref: refModel(prop.$ref, doc, models, source, depth) });
    else if (prop.allOf?.length === 1 && prop.allOf[0].$ref) Object.assign(f, { type: 'object', ref: refModel(prop.allOf[0].$ref, doc, models, source, depth) });
    else if (t === 'array') {
      const it = prop.items ?? {};
      if (it.$ref) Object.assign(f, { type: 'array', ref: refModel(it.$ref, doc, models, source, depth) });
      else if (it.type === 'object' || it.properties) Object.assign(f, { type: 'array', ref: schemaToModel(`${name}_${key}_item`, it, doc, models, source, depth + 1) });
      else f.type = 'array', (f.items = JSON_TYPES.has(it.type) ? it.type : null);
    } else if (t === 'object' && prop.properties) Object.assign(f, { type: 'object', ref: schemaToModel(`${name}_${key}`, prop, doc, models, source, depth + 1) });
    else f.type = JSON_TYPES.has(t) ? t : null;
    if (prop.format) f.format = prop.format;
    if (prop.enum) f.enum = prop.enum;
    models[name].fields.push(f);
  }
  return name;
}

function refModel(ref, doc, models, source, depth) {
  const n = refName(ref);
  schemaToModel(n, { $ref: ref }, doc, models, source, depth + 1);
  return n;
}

function bodyModel(schema, fallbackName, doc, models, source) {
  if (!schema) return null;
  if (schema.$ref) return refModel(schema.$ref, doc, models, source, 0);
  if (schema.type === 'array') {
    const it = schema.items ?? {};
    const inner = it.$ref ? refModel(it.$ref, doc, models, source, 0) : it.properties ? schemaToModel(`${fallbackName}Item`, it, doc, models, source) : null;
    return inner ? `List<${inner}>` : null;
  }
  if (schema.properties || schema.allOf) return schemaToModel(fallbackName, schema, doc, models, source);
  return null;
}

const cap = (s) => s.replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : '')).replace(/^./, (c) => c.toUpperCase());

export function fromOpenApi(doc, { file = null } = {}) {
  const v2 = doc.swagger === '2.0';
  const models = {};
  const endpoints = [];
  const notes = [];
  const source = file ? { file, line: null } : null;
  const globalSec = doc.security ?? [];
  const schemes = v2 ? doc.securityDefinitions ?? {} : doc.components?.securitySchemes ?? {};
  const authOf = (sec) => {
    for (const req of sec ?? []) {
      for (const k of Object.keys(req)) {
        const s = schemes[k];
        if (!s) continue;
        if ((s.type === 'http' && s.scheme?.toLowerCase() === 'bearer') || s.type === 'oauth2' || s.type === 'openIdConnect') return 'bearer';
        if (s.type === 'apiKey') return `apiKey:${s.in}:${s.name}`;
        if (s.type === 'basic' || (s.type === 'http' && s.scheme === 'basic')) return 'basic';
      }
    }
    return null;
  };
  for (const [p, item] of Object.entries(doc.paths ?? {})) {
    for (const [method, op] of Object.entries(item ?? {})) {
      if (!['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(method)) continue;
      const params = [...(item.parameters ?? []), ...(op.parameters ?? [])].map((x) => (x.$ref ? resolve(doc, x.$ref) ?? {} : x));
      const name = op.operationId ?? cap(`${method} ${p}`);
      let requestModel = null;
      const parameters = [];
      for (const x of params) {
        if (x.in === 'body') requestModel = bodyModel(x.schema, `${cap(name)}Request`, doc, models, source);
        else if (x.in === 'formData') notes.push(`${method.toUpperCase()} ${p}: form-data parameter ${x.name} imported as unresolved body.`);
        else parameters.push({ name: x.name, in: x.in, required: x.in === 'path' ? true : Boolean(x.required), type: (x.schema?.type ?? x.type) || null });
      }
      if (!v2 && op.requestBody) {
        const rb = op.requestBody.$ref ? resolve(doc, op.requestBody.$ref) : op.requestBody;
        const json = rb?.content?.['application/json'] ?? Object.values(rb?.content ?? {})[0];
        requestModel = bodyModel(json?.schema, `${cap(name)}Request`, doc, models, source);
      }
      let responseModel = null;
      const errorModels = [];
      const statuses = [];
      for (const [code, r0] of Object.entries(op.responses ?? {})) {
        const r = r0.$ref ? resolve(doc, r0.$ref) ?? {} : r0;
        statuses.push(code);
        const schema = v2 ? r.schema : (r.content?.['application/json'] ?? Object.values(r.content ?? {})[0])?.schema;
        if (/^2/.test(code) && !responseModel) responseModel = bodyModel(schema, `${cap(name)}Response`, doc, models, source);
        else if (/^[45]/.test(code)) {
          const em = bodyModel(schema, `${cap(name)}Error${code}`, doc, models, source);
          if (em && !errorModels.includes(em)) errorModels.push(em);
        }
      }
      // No 2xx documented: the "default" response describes success (Seneed's own client-derived specs do this).
      if (!responseModel && op.responses?.default) {
        const r = op.responses.default.$ref ? resolve(doc, op.responses.default.$ref) ?? {} : op.responses.default;
        responseModel = bodyModel(v2 ? r.schema : (r.content?.['application/json'] ?? Object.values(r.content ?? {})[0])?.schema, `${cap(name)}Response`, doc, models, source);
      }
      endpoints.push({
        id: `${method.toUpperCase()}:${normPath((v2 ? doc.basePath ?? '' : '') + p)}`,
        feature: op.tags?.[0] ?? null,
        method: method.toUpperCase(),
        path: normPath((v2 && doc.basePath && doc.basePath !== '/' ? doc.basePath : '') + p),
        base_url: null,
        summary: op.summary ?? op.operationId ?? null,
        tags: op.tags ?? [],
        parameters,
        request_model: requestModel,
        response_model: responseModel,
        error_models: errorModels,
        authentication: authOf(op.security ?? globalSec),
        pagination: paginationFrom(parameters),
        source,
        related: { status_codes: statuses },
        confidence: 'high',
        unresolved: [],
      });
    }
  }
  const baseUrls = v2 ? (doc.host ? [{ name: 'host', value: `${(doc.schemes ?? ['https'])[0]}://${doc.host}${doc.basePath ?? ''}` }] : []) : (doc.servers ?? []).map((s) => ({ name: s.description ?? 'server', value: s.url }));
  return { source: v2 ? 'swagger2' : 'openapi', endpoints, models, base_urls: baseUrls, notes, title: doc.info?.title, version: doc.info?.version };
}

const PAGE_PARAM = /^(page|offset|cursor|limit|per_page|page_size)$/;

/** Pagination guessed from query parameter names (same rule for every importer, so imports compare cleanly). */
function paginationFrom(parameters) {
  const p = parameters.filter((x) => x.in === 'query' && PAGE_PARAM.test(x.name));
  return p.length ? { style: p.some((x) => x.name === 'cursor') ? 'cursor' : 'page', parameters: p.map((x) => x.name) } : null;
}

function inferFromExample(name, value, models, source, depth = 0) {
  if (Array.isArray(value)) {
    const first = value.find((v) => v != null);
    if (first && typeof first === 'object') return `List<${inferFromExample(`${name}Item`, first, models, source, depth + 1)}>`;
    return null;
  }
  if (!value || typeof value !== 'object' || depth > 5) return null;
  models[name] = {
    name,
    fields: Object.entries(value).map(([k, v]) => {
      const f = { name: k, json_name: k, required: null, nullable: v === null ? true : null };
      if (v === null) f.type = null;
      else if (Array.isArray(v)) {
        const first = v.find((x) => x != null);
        if (first && typeof first === 'object') Object.assign(f, { type: 'array', ref: inferFromExample(`${name}_${k}_item`, first, models, source, depth + 1) });
        else Object.assign(f, { type: 'array', items: first == null ? null : Number.isInteger(first) ? 'integer' : typeof first });
      } else if (typeof v === 'object') Object.assign(f, { type: 'object', ref: inferFromExample(`${name}_${k}`, v, models, source, depth + 1) });
      else f.type = typeof v === 'number' ? (Number.isInteger(v) ? 'integer' : 'number') : typeof v;
      return f;
    }),
    source,
    unresolved: ['inferred from an example payload: required-ness and nullability unknown'],
  };
  return name;
}

function postmanPath(url) {
  if (!url) return { path: null, query: [] };
  if (typeof url === 'string') url = { raw: url };
  let segs = url.path;
  if (!segs) {
    const raw = (url.raw ?? '').replace(/^\{\{[^}]+\}\}/, '').replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    segs = raw.split('/').filter(Boolean);
  }
  const p = '/' + segs.map((s) => (typeof s === 'string' ? s : s.value ?? '')).map((s) => s.replace(/^:(\w+)$/, '{$1}').replace(/^\{\{(\w+)\}\}$/, '{$1}')).filter(Boolean).join('/');
  const query = (url.query ?? []).map((q) => ({ name: q.key, in: 'query', required: q.disabled ? false : null, type: null }));
  return { path: p, query };
}

export function fromPostman(col, { file = null } = {}) {
  const models = {};
  const endpoints = [];
  let scripts = 0;
  const notes = [];
  const source = file ? { file, line: null } : null;
  const visit = (items, folder, inheritedAuth) => {
    for (const it of items ?? []) {
      scripts += (it.event ?? []).filter((e) => e.script).length;
      const auth = it.auth ?? inheritedAuth;
      if (Array.isArray(it.item)) {
        visit(it.item, it.name, auth);
        continue;
      }
      const r = typeof it.request === 'string' ? { url: it.request, method: 'GET' } : it.request ?? {};
      const reqAuth = r.auth ?? auth;
      const { path, query } = postmanPath(r.url);
      if (!path) {
        notes.push(`Request "${it.name}" has no URL; skipped.`);
        continue;
      }
      const method = (r.method ?? 'GET').toUpperCase();
      const base = cap(`${method} ${path}`.replace(/\{\w+\}/g, 'by'));
      let requestModel = null;
      if (r.body?.mode === 'raw' && r.body.raw) {
        try {
          requestModel = inferFromExample(`${base}Request`, JSON.parse(r.body.raw.replace(/\{\{[^}]+\}\}/g, '"var"')), models, source);
        } catch {
          notes.push(`${method} ${path}: request body is not JSON; not modelled.`);
        }
      }
      let responseModel = null;
      for (const ex of it.response ?? []) {
        if (responseModel || (ex.code && ex.code >= 300)) continue;
        try {
          responseModel = inferFromExample(`${base}Response`, JSON.parse(ex.body ?? ''), models, source);
        } catch {
          /* non-JSON example */
        }
      }
      const params = [...path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: 'path', required: true, type: null }));
      for (const h of r.header ?? []) if (!/^(authorization|content-type|accept)$/i.test(h.key)) params.push({ name: h.key, in: 'header', required: h.disabled ? false : null, type: 'string' });
      const id = `${method}:${path}`;
      if (endpoints.some((e) => e.id === id)) continue;
      endpoints.push({
        id,
        feature: folder ?? null,
        method,
        path,
        base_url: null,
        summary: it.name ?? null,
        tags: folder ? [folder] : [],
        parameters: [...params, ...query],
        request_model: requestModel,
        response_model: responseModel,
        error_models: [],
        authentication: reqAuth?.type === 'bearer' || reqAuth?.type === 'oauth2' ? 'bearer' : reqAuth?.type === 'apikey' ? 'apiKey' : reqAuth?.type === 'basic' ? 'basic' : (r.header ?? []).some((h) => /^authorization$/i.test(h.key)) ? 'bearer' : null,
        pagination: paginationFrom([...params, ...query]),
        source,
        related: {},
        confidence: responseModel || requestModel ? 'medium' : 'medium',
        unresolved: responseModel ? ['response model inferred from an example'] : ['response model unknown (no JSON example)'],
      });
    }
  };
  visit(col.item, null, col.auth);
  if (scripts) notes.push(`${scripts} pre-request/test script(s) were ignored and not executed.`);
  const baseVar = (col.variable ?? []).find((v) => /base.?url|host/i.test(v.key));
  return { source: 'postman', endpoints, models, base_urls: baseVar ? [{ name: baseVar.key, value: `{${baseVar.key}}` }] : [], notes, title: col.info?.name, version: null };
}

/** Environment files: keep variable names only; values are dropped (they may be secrets). */
export function fromPostmanEnvironment(env) {
  return {
    name: env.name ?? 'environment',
    variables: (env.values ?? []).map((v) => ({ key: v.key, type: v.type ?? 'default', has_value: Boolean(v.value), secret: v.type === 'secret' || /token|secret|password|key|auth/i.test(v.key) })),
    base_url: (() => {
      const b = (env.values ?? []).find((v) => /^base.?url$/i.test(v.key));
      return b && /^https?:\/\//.test(b.value ?? '') ? b.value : null;
    })(),
  };
}
