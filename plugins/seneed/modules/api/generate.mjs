// Generators from the normalized API index: OpenAPI 3.0.3 and Postman v2.1.
// Nothing is invented: unknown status codes become a documented `default`
// response, unknown required-ness stays optional with a note, and every
// operation carries x-seneed provenance (source, confidence, unresolved).

const TYPE_OK = new Set(['string', 'integer', 'number', 'boolean', 'array', 'object']);

export function baseName(model) {
  return model ? model.replace(/^List<(.+)>$/, '$1') : null;
}
export const isList = (model) => /^List<.+>$/.test(model ?? '');

function fieldSchema(f) {
  let s;
  if (f.ref && f.type === 'array') s = { type: 'array', items: { $ref: `#/components/schemas/${f.ref}` } };
  else if (f.ref) s = { $ref: `#/components/schemas/${f.ref}` };
  else if (f.type === 'array') s = { type: 'array', items: f.items && TYPE_OK.has(f.items) ? { type: f.items } : {} };
  else if (f.type && TYPE_OK.has(f.type)) s = { type: f.type };
  else s = { description: 'Type could not be determined from the source.' };
  if (f.format) s.format = f.format;
  if (f.enum?.length) s.enum = f.enum;
  if (f.nullable) {
    if (s.$ref) s = { allOf: [s], nullable: true };
    else s.nullable = true;
  }
  if (f.name && f.json_name && f.name !== f.json_name) s['x-seneed-field'] = f.name;
  return s;
}

export function modelSchema(m) {
  const properties = {};
  const required = [];
  for (const f of m.fields) {
    const key = f.json_name ?? f.name;
    properties[key] = fieldSchema(f);
    if (f.required === true) required.push(key);
  }
  const s = { type: 'object', properties };
  if (required.length) s.required = required;
  if (m.source) s['x-seneed-source'] = `${m.source.file}:${m.source.line ?? ''}`;
  if (m.unresolved?.length) s['x-seneed-unresolved'] = m.unresolved;
  return s;
}

function refFor(model, models) {
  const b = baseName(model);
  if (!b) return null;
  const ref = models[b] ? { $ref: `#/components/schemas/${b}` } : { description: `Model ${b} was not found in the source.` };
  return isList(model) ? { type: 'array', items: ref } : ref;
}

function opId(e, used) {
  let id = (e.summary || `${e.method.toLowerCase()}${e.path.replace(/\{(\w+)\}/g, 'By_$1').replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c ? c.toUpperCase() : ''))}`).replace(/[^A-Za-z0-9_]/g, '');
  const base = id;
  let n = 2;
  while (used.has(id)) id = `${base}${n++}`;
  used.add(id);
  return id;
}

/** OpenAPI 3.0.3 document from a normalized index. */
export function toOpenApi(index, { title, version = '0.0.0', environments = [] } = {}) {
  const models = index.models ?? {};
  const used = new Set();
  const paths = {};
  const anyBearer = index.endpoints.some((e) => e.authentication === 'bearer');
  for (const e of index.endpoints) {
    const p = (paths[e.path] ??= {});
    const op = {
      operationId: opId(e, used),
      tags: e.tags?.length ? e.tags : e.feature ? [e.feature] : ['default'],
      summary: e.summary ?? undefined,
      parameters: [],
      responses: {},
    };
    const declared = new Set();
    for (const prm of e.parameters ?? []) {
      declared.add(`${prm.in}:${prm.name}`);
      const param = { name: prm.name, in: prm.in, required: prm.in === 'path' ? true : prm.required === true, schema: prm.type && TYPE_OK.has(prm.type) ? { type: prm.type } : { type: 'string' } };
      if (prm.in !== 'path' && prm.required == null) param.description = 'Whether this parameter is required is not determined.';
      op.parameters.push(param);
    }
    for (const m of e.path.matchAll(/\{(\w+)\}/g)) {
      if (!declared.has(`path:${m[1]}`)) op.parameters.push({ name: m[1], in: 'path', required: true, schema: { type: 'string' } });
    }
    if (!op.parameters.length) delete op.parameters;
    if (e.request_model) {
      op.requestBody = { required: true, content: { 'application/json': { schema: refFor(e.request_model, models) } } };
    }
    const resp = refFor(e.response_model, models);
    op.responses.default = resp
      ? { description: 'Response observed in client code. Status codes are not documented in the source.', content: { 'application/json': { schema: resp } } }
      : { description: e.response_model === null ? 'No response body is read by the client. Status codes are not documented in the source.' : 'Not determined from the source.' };
    for (const em of e.error_models ?? []) op.responses['4XX'] ??= { description: 'Error response', content: { 'application/json': { schema: refFor(em, models) } } };
    if (e.authentication === 'bearer') op.security = [{ bearerAuth: [] }];
    else if (anyBearer && e.authentication == null) op['x-seneed-authentication'] = 'unknown';
    op['x-seneed'] = { source: e.source ? `${e.source.file}:${e.source.line ?? ''}` : null, confidence: e.confidence, unresolved: e.unresolved ?? [], ...(e.pagination ? { pagination: e.pagination } : {}) };
    if (p[e.method.toLowerCase()]) op.operationId += '_dup';
    p[e.method.toLowerCase()] = op;
  }
  const servers = environments.length
    ? environments.map((env) => ({ url: env.base_url, description: `${env.name}${env.production ? ' (production)' : ''}` }))
    : (index.base_urls ?? []).map((b) => (b.value.startsWith('{') ? { url: b.value, description: `Set from ${b.name}`, variables: { [b.value.slice(1, -1)]: { default: 'http://localhost', description: `Value of ${b.name}; not known from source code.` } } } : { url: b.value, ...(b.environment ? { description: `${b.environment} (${b.name} in ${b.source?.file ?? "source"})` } : {}) }));
  const doc = {
    openapi: '3.0.3',
    info: {
      title: title ?? 'API',
      version,
      description: [
        index.authority === 'observed_client_usage'
          ? 'Generated by Seneed DevKit from API calls observed in client source code. This is **not** an authoritative backend contract: status codes, required fields and server behaviour may differ.'
          : 'Generated by Seneed DevKit from an imported contract.',
        index.metadata?.source_commit ? `Source commit: ${index.metadata.source_commit}.` : '',
      ].filter(Boolean).join('\n\n'),
    },
    servers: servers.length ? servers : [{ url: '/' }],
    tags: [...new Set(index.endpoints.flatMap((e) => (e.tags?.length ? e.tags : e.feature ? [e.feature] : ['default'])))].map((t) => ({ name: t })),
    paths,
    components: { schemas: Object.fromEntries(Object.entries(models).map(([k, m]) => [k, modelSchema(m)])) },
  };
  if (anyBearer) doc.components.securitySchemes = { bearerAuth: { type: 'http', scheme: 'bearer', description: 'Observed: the client sends an Authorization: Bearer header.' } };
  return doc;
}

function exampleFor(model, models, depth = 0) {
  const b = baseName(model);
  const m = models[b];
  if (!m || depth > 3) return isList(model) ? [] : {};
  const obj = {};
  for (const f of m.fields) {
    const key = f.json_name ?? f.name;
    if (f.ref) obj[key] = f.type === 'array' ? [exampleFor(f.ref, models, depth + 1)] : exampleFor(f.ref, models, depth + 1);
    else obj[key] = { string: f.format === 'date-time' ? '2026-01-01T00:00:00Z' : `<${key}>`, integer: 0, number: 0.5, boolean: false, array: [], object: {} }[f.type] ?? null;
  }
  return isList(model) ? [obj] : obj;
}

/** Postman v2.1 collection + environment (placeholders only: never real credentials). */
export function toPostman(index, { name = 'API', environments = [] } = {}) {
  const models = index.models ?? {};
  const folders = new Map();
  for (const e of index.endpoints) {
    const folder = e.tags?.[0] ?? e.feature ?? 'default';
    if (!folders.has(folder)) folders.set(folder, []);
    const segs = e.path.replace(/^\//, '').split('/').map((s) => s.replace(/^\{(\w+)\}$/, ':$1'));
    const query = (e.parameters ?? []).filter((p) => p.in === 'query').map((p) => ({ key: p.name, value: '', disabled: p.required !== true, description: p.required == null ? 'Required-ness unknown' : undefined }));
    const variable = (e.parameters ?? []).filter((p) => p.in === 'path').map((p) => ({ key: p.name, value: '', description: 'Path parameter' }));
    const headers = [{ key: 'Accept', value: 'application/json' }];
    if (e.request_model) headers.push({ key: 'Content-Type', value: 'application/json' });
    const req = {
      method: e.method,
      header: headers,
      url: { raw: `{{baseUrl}}${e.path.replace(/\{(\w+)\}/g, ':$1')}${query.length ? '?' + query.map((q) => `${q.key}=`).join('&') : ''}`, host: ['{{baseUrl}}'], path: segs, ...(query.length ? { query } : {}), ...(variable.length ? { variable } : {}) },
      description: [`Source: ${e.source ? `${e.source.file}:${e.source.line ?? ''}` : 'unknown'} · confidence ${e.confidence}`, e.unresolved?.length ? `Unresolved: ${e.unresolved.join('; ')}` : ''].filter(Boolean).join('\n'),
    };
    if (e.authentication === 'bearer') req.auth = { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] };
    if (e.request_model) req.body = { mode: 'raw', raw: JSON.stringify(exampleFor(e.request_model, models), null, 2), options: { raw: { language: 'json' } } };
    const item = { name: `${e.method} ${e.path}`, request: req, response: [] };
    if (e.response_model) {
      item.response.push({ name: 'Shape observed in client code (example values are placeholders)', originalRequest: req, status: 'Example', code: 200, header: [{ key: 'Content-Type', value: 'application/json' }], body: JSON.stringify(exampleFor(e.response_model, models), null, 2), _postman_previewlanguage: 'json' });
    }
    folders.get(folder).push(item);
  }
  const baseDefault = environments.find((x) => !x.production)?.base_url ?? '';
  const collection = {
    info: { name, description: index.authority === 'observed_client_usage' ? 'Generated by Seneed DevKit from client source code (observed usage, not an authoritative contract). Set {{baseUrl}} and {{token}} in an environment. Example values are placeholders.' : 'Generated by Seneed DevKit.', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
    item: [...folders.entries()].map(([n, items]) => ({ name: n, item: items })),
    variable: [{ key: 'baseUrl', value: baseDefault }],
  };
  const env = environments.find((x) => !x.production) ?? { name: 'development', base_url: '' };
  const environment = {
    name: `${name} - ${env.name}`,
    values: [
      { key: 'baseUrl', value: env.base_url ?? '', type: 'default', enabled: true },
      { key: 'token', value: '', type: 'secret', enabled: true },
    ],
    _postman_variable_scope: 'environment',
  };
  return { collection, environment };
}
