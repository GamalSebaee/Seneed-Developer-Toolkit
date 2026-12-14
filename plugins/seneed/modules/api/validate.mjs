// Structural validators for OpenAPI 3.0.x, Swagger 2.0, Postman v2.x collections
// and environments, and the normalized API index. Errors name the location and
// what to fix. These checks cover the rules generators and importers rely on;
// they are not a full replacement for a dedicated OpenAPI linter.
import { validate as schemaValidate } from '../../core/validation/schemas.mjs';

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

function resolveRef(doc, ref) {
  if (!ref.startsWith('#/')) return undefined;
  return ref
    .slice(2)
    .split('/')
    .reduce((o, k) => (o == null ? undefined : o[k.replace(/~1/g, '/').replace(/~0/g, '~')]), doc);
}

function walkRefs(node, at, out) {
  if (Array.isArray(node)) node.forEach((n, i) => walkRefs(n, `${at}[${i}]`, out));
  else if (node && typeof node === 'object') {
    if (typeof node.$ref === 'string') out.push({ ref: node.$ref, at });
    for (const [k, v] of Object.entries(node)) if (k !== '$ref') walkRefs(v, `${at}.${k}`, out);
  }
}

export function validateOpenApi(doc) {
  const errors = [];
  const warnings = [];
  if (!doc || typeof doc !== 'object') return { valid: false, errors: ['Document is not an object.'], warnings };
  const v3 = typeof doc.openapi === 'string';
  if (!v3 && doc.swagger !== '2.0') errors.push('Missing "openapi: 3.x" (or "swagger: 2.0").');
  if (v3 && !/^3\.0\.\d+$|^3\.1\.\d+$/.test(doc.openapi)) errors.push(`Unsupported openapi version ${doc.openapi}.`);
  if (!doc.info?.title) errors.push('info.title is required.');
  if (doc.info?.version == null) errors.push('info.version is required.');
  if (!doc.paths || typeof doc.paths !== 'object') errors.push('paths is required.');
  const opIds = new Set();
  for (const [p, item] of Object.entries(doc.paths ?? {})) {
    if (!p.startsWith('/')) errors.push(`paths.${p}: path must start with "/".`);
    const tmpl = [...p.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
    for (const [method, op] of Object.entries(item ?? {})) {
      if (!METHODS.includes(method)) continue;
      const at = `paths.${p}.${method}`;
      if (!op.responses || !Object.keys(op.responses).length) errors.push(`${at}: responses must not be empty.`);
      if (op.operationId) {
        if (opIds.has(op.operationId)) errors.push(`${at}: duplicate operationId ${op.operationId}.`);
        opIds.add(op.operationId);
      }
      const params = [...(item.parameters ?? []), ...(op.parameters ?? [])].map((x) => (x.$ref ? resolveRef(doc, x.$ref) ?? {} : x));
      for (const t of tmpl) {
        const pp = params.find((x) => x.in === 'path' && x.name === t);
        if (!pp) errors.push(`${at}: path parameter {${t}} is not declared.`);
        else if (pp.required !== true) errors.push(`${at}: path parameter ${t} must be required.`);
      }
      for (const x of params) {
        if (x.in === 'path' && !tmpl.includes(x.name)) errors.push(`${at}: path parameter ${x.name} is not in the path template.`);
        if (!['path', 'query', 'header', 'cookie', 'body', 'formData'].includes(x.in)) errors.push(`${at}: parameter ${x.name} has invalid "in" ${x.in}.`);
      }
      for (const [code, r] of Object.entries(op.responses ?? {})) {
        if (!/^(default|[1-5]XX|[1-5]\d\d)$/.test(code)) errors.push(`${at}.responses: invalid status key ${code}.`);
        if (!r.$ref && typeof r.description !== 'string') errors.push(`${at}.responses.${code}: description is required.`);
      }
    }
  }
  const refs = [];
  walkRefs(doc, '', refs);
  for (const r of refs) {
    if (!r.ref.startsWith('#/')) warnings.push(`${r.at}: external reference ${r.ref} not checked.`);
    else if (resolveRef(doc, r.ref) === undefined) errors.push(`${r.at}: unresolved reference ${r.ref}.`);
  }
  return { valid: errors.length === 0, errors, warnings };
}

export function validatePostmanCollection(col) {
  const errors = [];
  if (!col?.info?.name) errors.push('info.name is required.');
  if (!/schema\.getpostman\.com\/json\/collection\/v2\.[01]\.0/.test(col?.info?.schema ?? '')) errors.push('info.schema must be the Postman collection v2.0/v2.1 schema URL.');
  if (!Array.isArray(col?.item)) errors.push('item must be an array.');
  const visit = (items, at) => {
    (items ?? []).forEach((it, i) => {
      const here = `${at}[${i}]${it?.name ? ` (${it.name})` : ''}`;
      if (!it?.name) errors.push(`${here}: name is required.`);
      if (Array.isArray(it?.item)) visit(it.item, `${here}.item`);
      else if (!it?.request) errors.push(`${here}: request is required.`);
      else {
        const r = it.request;
        if (typeof r !== 'string' && !r.url) errors.push(`${here}: request.url is required.`);
        if (typeof r !== 'string' && r.method && !/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|COPY|LINK|UNLINK|PURGE|LOCK|UNLOCK|PROPFIND|VIEW)$/.test(r.method)) errors.push(`${here}: invalid method ${r.method}.`);
      }
    });
  };
  visit(col?.item, 'item');
  const keys = (col?.variable ?? []).map((v) => v.key);
  const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
  if (dup.length) errors.push(`variable: duplicate keys ${[...new Set(dup)].join(', ')}.`);
  return { valid: errors.length === 0, errors, warnings: [] };
}

export function validatePostmanEnvironment(env) {
  const errors = [];
  if (!env?.name) errors.push('name is required.');
  if (!Array.isArray(env?.values)) errors.push('values must be an array.');
  for (const [i, v] of (env?.values ?? []).entries()) if (!v.key) errors.push(`values[${i}]: key is required.`);
  return { valid: errors.length === 0, errors, warnings: [] };
}

export function validateApiIndex(index) {
  const { valid, errors } = schemaValidate('apiIndex', index);
  const extra = [];
  const ids = new Set();
  for (const e of index?.endpoints ?? []) {
    if (ids.has(e.id)) extra.push(`endpoints: duplicate id ${e.id}`);
    ids.add(e.id);
    for (const m of [e.request_model, e.response_model]) {
      const b = m?.replace(/^List<(.+)>$/, '$1');
      if (b && !index.models?.[b] && !(e.unresolved ?? []).some((u) => u.includes(b))) extra.push(`${e.id}: model ${b} is not defined and not marked unresolved`);
    }
  }
  for (const [k, m] of Object.entries(index?.models ?? {})) for (const f of m.fields ?? []) if (f.ref && !index.models[f.ref]) extra.push(`models.${k}.${f.name}: references unknown model ${f.ref}`);
  return { valid: valid && !extra.length, errors: [...errors, ...extra], warnings: [] };
}

/** Detects the kind of an API document. */
export function detectKind(doc) {
  if (doc?.openapi) return 'openapi';
  if (doc?.swagger === '2.0') return 'swagger2';
  if (doc?.info?.schema?.includes('getpostman.com') || (doc?.info && Array.isArray(doc?.item))) return 'postman';
  if (Array.isArray(doc?.values) && (doc?._postman_variable_scope || doc?.name)) return 'postman_environment';
  if (doc?.schema_version === 1 && Array.isArray(doc?.endpoints)) return 'seneed_index';
  return null;
}
