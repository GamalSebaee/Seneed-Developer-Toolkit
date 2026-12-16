// APIs that a Node.js backend offers: NestJS controllers, and Express or Fastify routes with their mount paths.
// Bodies come from DTO classes, interfaces, zod schemas, or the fields a handler reads from req.body.
// Partial: routes registered in a loop, and answers built at run time, are reported as unresolved.
import path from 'node:path';
import { balanced, splitTopLevel } from '../../../../core/utilities/calls.mjs';
import { lineAt } from '../../../../core/utilities/source.mjs';
import { scanJs } from '../adapter/source.mjs';

const VERBS = { Get: 'GET', Post: 'POST', Put: 'PUT', Patch: 'PATCH', Delete: 'DELETE', Head: 'HEAD', Options: 'OPTIONS' };
const PRIMS = { string: 'string', number: 'number', boolean: 'boolean', bigint: 'integer', Date: 'string', Buffer: 'string' };
const unquote = (s) => String(s ?? '').trim().match(/^(['"`])([\s\S]*)\1$/)?.[2] ?? null;
const listOf = (t) => t.match(/^(.+)\[\]$/)?.[1]?.replace(/^\((.*)\)$/, '$1') ?? t.match(/^(?:Array|ReadonlyArray|Set)<(.+)>$/)?.[1] ?? null;

export function tsTypeToSchema(text, enums = {}) {
  let t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!t || t === 'any' || t === 'unknown') return { type: null };
  const union = splitTopLevel(t, '|').map((x) => x.trim()).filter(Boolean);
  const nullable = union.some((x) => x === 'null' || x === 'undefined');
  const rest = union.filter((x) => x !== 'null' && x !== 'undefined');
  if (rest.length > 1 && rest.every((x) => unquote(x) !== null)) return { type: 'string', enum: rest.map(unquote), nullable };
  if (rest.length > 1) return { type: 'object', nullable };
  t = rest[0] ?? t;
  const item = listOf(t);
  if (item) {
    if (item in PRIMS) return { type: 'array', items: PRIMS[item], nullable };
    return { type: 'array', items: null, ref: item, nullable };
  }
  if (t in PRIMS) return { type: PRIMS[t], ...(t === 'Date' ? { format: 'date-time' } : {}), nullable };
  if (enums[t]) return { type: 'string', enum: enums[t], nullable };
  if (/^(?:Record|Map|Partial|\{)/.test(t) || !/^[A-Z]\w*$/.test(t)) return { type: 'object', nullable };
  return { type: 'object', ref: t, nullable };
}

function collectEnums(files) {
  const out = {};
  for (const { code, strings } of files) {
    for (const m of code.matchAll(/\benum\s+(\w+)\s*\{/g)) {
      const { inner } = balanced(strings, m.index + m[0].length - 1);
      const values = splitTopLevel(inner).map((p) => p.match(/^\s*(\w+)\s*(?:=\s*([\s\S]+))?$/)).filter(Boolean).map((p) => unquote(p[2]) ?? (p[2] ? null : p[1])).filter(Boolean);
      if (values.length) out[m[1]] = values;
    }
    for (const m of strings.matchAll(/\btype\s+(\w+)\s*=\s*((?:\|?\s*(?:'[^'\n]*'|"[^"\n]*")\s*)+);/g)) out[m[1]] = [...m[2].matchAll(/'([^']*)'|"([^"]*)"/g)].map((x) => x[1] ?? x[2]);
  }
  return out;
}

/** Top-level statements of a class or interface body. */
function members(body) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i <= body.length; i++) {
    const c = body[i];
    if (c === '(' || c === '{' || c === '[') depth++;
    if (c === ')' || c === '}' || c === ']') depth--;
    const method = c === '}' && depth === 0;
    if (i === body.length || (depth === 0 && (c === ';' || method || (c === '\n' && /[\w\])>'"!?]\s*$/.test(body.slice(from, i)) && /^\s*(?:@|[\w'"]+\s*[?!]?\s*[:(]|(?:readonly|public|private|protected|static|get|set|async)\s|$)/.test(body.slice(i)) && !/@\w+(?:\([\s\S]*\))?\s*$/.test(body.slice(from, i)))))) {
      if (body.slice(from, i).trim()) out.push(body.slice(from, method ? i + 1 : i).trim());
      from = i + 1;
    }
  }
  return out;
}

export function extractNodeModels(files, enums = collectEnums(files)) {
  const models = {};
  const parents = [];
  for (const f of files) {
    for (const m of f.code.matchAll(/(?<![\w.])(?:(class)|(interface)|type)\s+([A-Z]\w*)(?:<[^>{]*>)?\s*([^{=;]*?)(=\s*)?\{/g)) {
      if (!m[1] && !m[2] && !m[5]) continue;
      const open = m.index + m[0].length - 1;
      const { inner } = balanced(f.strings, open);
      const fields = [];
      for (const s of members(inner)) {
        const decorators = [...s.matchAll(/@(\w+)/g)].map((d) => d[1]);
        const bare = s.replace(/@\w+(?:\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))?\s*/g, '').trim();
        const p = bare.match(/^(?:(?:public|readonly|declare)\s+)*(?:'([^']+)'|"([^"]+)"|(\w+))\s*([?!])?\s*:\s*([\s\S]+?)\s*(?:=\s*[\s\S]+)?$/);
        if (!p || /^(?:private|protected|static)\b/.test(bare) || decorators.includes('Exclude')) continue;
        const name = p[1] ?? p[2] ?? p[3];
        const schema = tsTypeToSchema(p[5], enums);
        const optional = p[4] === '?' || decorators.includes('IsOptional') || decorators.includes('ApiPropertyOptional');
        fields.push({ name, json_name: s.match(/@Expose\(\s*\{\s*name\s*:\s*['"]([^'"]+)['"]/)?.[1] ?? name, ...schema, nullable: Boolean(schema.nullable), required: !optional && !schema.nullable });
      }
      const header = m[4] ?? '';
      const base = header.match(/\bextends\s+(?:(PartialType|PickType|OmitType|IntersectionType)\s*\(\s*)?(\w+)/);
      if (base) parents.push({ name: m[3], how: base[1], base: base[2], names: [...f.strings.slice(m.index, open).matchAll(/['"](\w+)['"]/g)].map((x) => x[1]) });
      if (!fields.length && !base) continue;
      models[m[3]] ??= { name: m[3], fields, source: { file: f.path, line: lineAt(f.code, m.index) }, serialization: m[1] ? 'class' : 'type', unresolved: [] };
    }
    // const CreateOrder = z.object({ sku: z.string(), note: z.string().optional() })
    for (const m of f.code.matchAll(/\b(?:const|let)\s+(\w+)\s*(?::[^=]+)?=\s*z\s*\.\s*(?:strictObject|object)\s*\(/g)) {
      const { inner } = balanced(f.strings, m.index + m[0].length - 1);
      const body = inner.trim().replace(/^\{|\}$/g, '');
      const fields = splitTopLevel(body).map((p) => p.match(/^\s*['"]?(\w+)['"]?\s*:\s*([\s\S]+)$/)).filter(Boolean).map((p) => {
        const kind = p[2].match(/^z\s*\.\s*(?:coerce\s*\.\s*)?(\w+)/)?.[1];
        const type = { string: 'string', email: 'string', uuid: 'string', url: 'string', date: 'string', number: 'number', int: 'integer', boolean: 'boolean', array: 'array', object: 'object', record: 'object', enum: 'string' }[kind] ?? null;
        const values = kind === 'enum' ? [...p[2].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]) : null;
        return { name: p[1], json_name: p[1], type, ...(values ? { enum: values } : {}), nullable: /\.nullable\(|\.nullish\(/.test(p[2]), required: !/\.optional\(|\.nullish\(|\.default\(/.test(p[2]) };
      });
      if (fields.length) models[m[1]] = { name: m[1], fields, source: { file: f.path, line: lineAt(f.code, m.index) }, serialization: 'zod', unresolved: [] };
    }
  }
  // Inherited fields, and PartialType / PickType / OmitType of NestJS.
  for (let step = 0; step < 4; step++) {
    for (const p of parents) {
      const own = models[p.name];
      const base = models[p.base];
      if (!own || !base) continue;
      for (const f of base.fields) {
        if ((p.how === 'PickType' && !p.names.includes(f.name)) || (p.how === 'OmitType' && p.names.includes(f.name)) || own.fields.some((x) => x.name === f.name)) continue;
        own.fields.push(p.how === 'PartialType' ? { ...f, required: false } : f);
      }
    }
  }
  return models;
}

const joinPath = (...parts) => `/${parts.flatMap((p) => String(p ?? '').split('/')).filter(Boolean).join('/')}`.replace(/:(\w+)(?:\([^)]*\))?\??/g, '{$1}');

/** Unwraps Promise, Observable and arrays into a model name. */
function modelName(type) {
  let t = String(type ?? '').replace(/\s+/g, ' ').trim();
  for (let m; (m = t.match(/^(?:Promise|Observable|Readonly|Partial)<(.+)>$/)); ) t = m[1].trim();
  t = t.replace(/\s*\|\s*(?:null|undefined)/g, '');
  const item = listOf(t);
  const base = (item ?? t).trim();
  return /^[A-Z]\w*$/.test(base) && !(base in PRIMS) && !/^(?:Response|Request|Record|Object|StreamableFile)$/.test(base) ? (item ? `List<${base}>` : base) : null;
}

/**
 * files: [{ path, text, feature }]; returns the same shape as the client extractors with direction "exposed".
 */
export function extractNodeApi(files) {
  const src = files.map((f) => ({ ...f, ...scanJs(f.text) }));
  const enums = collectEnums(src);
  const models = extractNodeModels(src, enums);
  const endpoints = [];
  const notes = [];
  const everything = src.map((f) => f.strings).join('\n');
  const push = (e) => {
    const params = [...e.path.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: 'path', required: true, type: e.types?.[m[1]] ?? 'string' }));
    for (const q of e.query ?? []) if (!params.some((p) => p.name === q.name && p.in === 'query')) params.push({ name: q.name, in: 'query', required: q.required ?? null, type: q.type ?? null });
    const id = `${e.method}:${e.path}`;
    if (endpoints.some((x) => x.id === id)) return;
    endpoints.push({ id, feature: e.feature ?? null, method: e.method, path: e.path, base_url: null, summary: e.name, tags: e.feature ? [e.feature] : [], parameters: params, request_model: e.request ?? null, response_model: e.response ?? null, error_models: [], authentication: e.auth ?? null, pagination: null, source: e.source, related: { server: [`${e.source.file}#${e.name}`] }, confidence: e.unresolved?.some((u) => u.startsWith('path')) ? 'low' : e.unresolved?.length ? 'medium' : 'high', unresolved: e.unresolved ?? [], client: e.framework });
  };
  const fieldsModel = (name, keys, file, line) => {
    const label = `${name[0].toUpperCase()}${name.slice(1)}Body`;
    models[label] = { name: label, fields: keys.map((k) => ({ name: k, json_name: k, type: null, nullable: null, required: null })), source: { file, line }, serialization: 'fields read by the handler', unresolved: ['types and required fields are not declared'] };
    return label;
  };

  // ------------------------------------------------------------ NestJS
  const prefix = unquote(everything.match(/\.setGlobalPrefix\s*\(\s*(['"`][^'"`]*['"`])/)?.[1]) ?? '';
  const uriVersion = /\.enableVersioning\s*\((?![^)]*(?:HEADER|MEDIA_TYPE|CUSTOM))/.test(everything);
  const defaultVersion = everything.match(/defaultVersion\s*:\s*['"](\w+)['"]/)?.[1] ?? null;
  const globalGuard = /\bAPP_GUARD\b|\.useGlobalGuards\s*\(/.test(everything);
  for (const f of src) {
    for (const c of f.code.matchAll(/@Controller\s*\(/g)) {
      const open = c.index + c[0].length - 1;
      const { inner, end } = balanced(f.strings, open);
      const cls = f.code.slice(end).match(/\bclass\s+(\w+)[^{]*\{/);
      if (!cls) continue;
      const classAt = end + cls.index;
      const bodyOpen = classAt + cls[0].length - 1;
      const body = balanced(f.strings, bodyOpen);
      const base = unquote(inner) ?? unquote(inner.match(/\bpath\s*:\s*(['"`][^'"`]*['"`])/)?.[1]) ?? '';
      const header = f.strings.slice(Math.max(0, c.index - 300), classAt).split(/\}\s*\n/).pop();
      const version = header.match(/\bversion\s*:\s*['"](\w+)['"]|@Version\s*\(\s*['"](\w+)['"]/)?.slice(1).find(Boolean) ?? defaultVersion;
      const guarded = /@UseGuards\s*\(|@ApiBearerAuth\b/.test(header);
      const code = f.code.slice(bodyOpen + 1, body.end - 1);
      const text = f.strings.slice(bodyOpen + 1, body.end - 1);
      for (const m of code.matchAll(/@(Get|Post|Put|Patch|Delete|Head|Options)\s*\(/g)) {
        const arg = balanced(text, m.index + m[0].length - 1);
        // Other decorators may come before and after @Get: read all of them up to the method name.
        let at = arg.end;
        let around = text.slice(0, m.index).split(/[;}]\s*\n/).pop();
        for (let d; (d = text.slice(at).match(/^\s*@\w+\s*/)); ) {
          const start = at;
          at += d[0].length;
          if (text[at] === '(') at = balanced(text, at).end;
          around += text.slice(start, at);
        }
        const sig = text.slice(at).match(/^\s*(?:(?:public|private|protected|async)\s+)*(\w+)\s*\(/);
        if (!sig) continue;
        const params = balanced(text, at + sig[0].length - 1);
        const returns = text.slice(params.end).match(/^\s*:\s*([^{]+?)\s*\{/)?.[1] ?? null;
        const e = { method: VERBS[m[1]], name: `${cls[1]}.${sig[1]}`, feature: f.feature, source: { file: f.path, line: lineAt(f.code, bodyOpen + 1 + m.index) }, framework: 'nestjs', query: [], types: {}, unresolved: [], response: modelName(returns) };
        const paths = unquote(arg.inner) !== null || !arg.inner.trim() ? [unquote(arg.inner) ?? ''] : [...arg.inner.matchAll(/['"`]([^'"`]*)['"`]/g)].map((x) => x[1]);
        for (const p of splitTopLevel(params.inner)) {
          const pm = p.match(/@(Param|Query|Body|Headers)\s*\(\s*(?:['"]([^'"]+)['"])?[\s\S]*?\)\s*(?:readonly\s+)?(\w+)(\?)?\s*(?::\s*([\s\S]+?))?\s*(=[\s\S]+)?$/);
          if (!pm) continue;
          const schema = tsTypeToSchema(pm[5], enums);
          if (pm[1] === 'Param' && pm[2]) e.types[pm[2]] = schema.type ?? 'string';
          if (pm[1] === 'Query' && pm[2]) e.query.push({ name: pm[2], required: !pm[4] && !pm[6] && !/DefaultValuePipe|optional\s*:\s*true/.test(p) && !schema.nullable, type: schema.type });
          else if (pm[1] === 'Query') for (const q of models[pm[5]]?.fields ?? []) e.query.push({ name: q.json_name, required: q.required, type: q.type });
          if (pm[1] === 'Body' && pm[2]) (e.bodyFields ??= []).push({ name: pm[2], json_name: pm[2], ...schema, nullable: Boolean(schema.nullable), required: !pm[4] });
          else if (pm[1] === 'Body') {
            e.request = modelName(pm[5]);
            if (!e.request) e.unresolved.push('request body');
          }
        }
        if (e.bodyFields) {
          const label = `${sig[1][0].toUpperCase()}${sig[1].slice(1)}Body`;
          models[label] = { name: label, fields: e.bodyFields, source: e.source, serialization: 'parameters', unresolved: [] };
          e.request = label;
        }
        if (!e.response && returns !== 'void' && !/^Promise<void>$/.test(returns ?? '')) e.unresolved.push('response model');
        if ((guarded || globalGuard || /@UseGuards\s*\(/.test(around)) && !/@(?:Public|SkipAuth|AllowAnonymous)\b/.test(around + header)) e.auth = 'bearer';
        for (const p of paths) push({ ...e, path: joinPath(prefix, uriVersion && version ? `v${version}` : '', base, p) });
      }
    }
  }

  // ------------------------------------------------------------ Express and Fastify
  const byPath = new Map(src.map((f) => [f.path, f]));
  const resolve = (from, spec) => {
    if (!spec.startsWith('.')) return null;
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec)).replace(/\.(?:js|mjs|cjs)$/, '');
    return [base, ...['ts', 'js', 'mjs', 'cjs', 'mts'].flatMap((x) => [`${base}.${x}`, `${base}/index.${x}`])].find((p) => byPath.has(p)) ?? null;
  };
  const imports = new Map(src.map((f) => {
    const out = new Map();
    for (const m of f.strings.matchAll(/\bimport\s+(?:type\s+)?(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\}|\*\s+as\s+(\w+))?\s*from\s*['"]([^'"]+)['"]/g)) {
      const file = resolve(f.path, m[4]);
      if (!file) continue;
      for (const n of [m[1], m[3], ...(m[2] ?? '').split(',').map((x) => x.trim().split(/\s+as\s+/).pop())].filter(Boolean)) out.set(n, file);
    }
    for (const m of f.strings.matchAll(/\b(?:const|let|var)\s+(?:(\w+)|\{([^}]*)\})\s*=\s*require\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const file = resolve(f.path, m[3]);
      if (file) for (const n of [m[1], ...(m[2] ?? '').split(',').map((x) => x.trim().split(/\s*:\s*/).pop())].filter(Boolean)) out.set(n, file);
    }
    return [f.path, out];
  }));
  // Variables that hold a router: the usual names, and every name that is given one (const v1 = express.Router()).
  const routerNames = (f) => {
    const own = [...f.code.matchAll(/\b(?:const|let|var)\s+(\w+)\s*(?::[^=\n]+)?=\s*(?:await\s+)?(?:express\s*\(|fastify\s*\(|Fastify\s*\(|(?:express\s*\.\s*)?Router\s*\(|new\s+Router\s*\()/g)].map((m) => m[1]);
    return `(?:app|router|server|fastify|api|routes?|\\w+Router|\\w+Routes|\\w*App${own.map((n) => `|${n}`).join('')})`;
  };
  const mounts = []; // { file, router (variable in that file or null for all), prefix, parent, parentVar, guarded }
  for (const f of src) {
    if (!/\b(?:express|fastify|Router)\b/i.test(f.code)) continue;
    for (const m of f.code.matchAll(new RegExp(`(?<![\\w.])(${routerNames(f)})\\s*\\.\\s*(use|register)\\s*\\(`, 'g'))) {
      const args = splitTopLevel(balanced(f.strings, m.index + m[0].length - 1).inner);
      const at = m[2] === 'use' ? unquote(args[0]) : unquote(args[1]?.match(/\bprefix\s*:\s*(['"`][^'"`]*['"`])/)?.[1]) ?? '';
      const list = m[2] === 'use' ? (at === null ? args : args.slice(1)) : [args[0]];
      const guarded = list.some((a) => /auth|protect|jwt|passport|verifyToken/i.test(a) && !/Router|Routes/.test(a));
      for (const a of list) {
        const name = a.trim().match(/^(\w+)(?:\(\))?$/)?.[1] ?? null;
        const req = a.match(/require\s*\(\s*['"]([^'"]+)['"]\s*\)/)?.[1];
        const file = req ? resolve(f.path, req) : imports.get(f.path).get(name) ?? null;
        if (file) mounts.push({ file, router: null, prefix: at ?? '', parent: f.path, parentVar: m[1], guarded });
        else if (name && new RegExp(`\\b${name}\\s*=\\s*(?:express\\s*\\.\\s*)?Router\\s*\\(`).test(f.code)) mounts.push({ file: f.path, router: name, prefix: at ?? '', parent: f.path, parentVar: m[1], guarded });
      }
    }
  }
  /** Every full prefix under which a router is reachable, following mounts upwards. */
  const prefixes = (file, variable, seen = []) => {
    const key = `${file}#${variable}`;
    if (seen.includes(key) || seen.length > 8) return [];
    const up = mounts.filter((m) => m.file === file && (m.router === null ? !/^(?:app|server|fastify)$/.test(variable) || m.parent !== file : m.router === variable) && !(m.parent === file && m.parentVar === variable));
    if (!up.length) return [{ prefix: '', guarded: false }];
    return up.flatMap((m) => prefixes(m.parent, m.parentVar, [...seen, key]).map((p) => ({ prefix: `${p.prefix}/${m.prefix}`, guarded: p.guarded || m.guarded })));
  };
  const functionBody = (file, name) => {
    const [first, member] = name.split('.');
    const places = [file, imports.get(file)?.get(first)].filter(Boolean);
    for (const p of places) {
      const g = byPath.get(p);
      const m = g.code.match(new RegExp(`(?:function\\s+${member ?? first}\\s*\\(|\\b${member ?? first}\\s*(?::[^=\\n]+)?=\\s*(?:async\\s*)?(?:\\w+\\s*\\(\\s*(?:async\\s*)?)?\\(|(?:async\\s+)?\\b${member ?? first}\\s*\\([^)]*\\)\\s*(?::[^{]+)?\\{)`));
      if (!m) continue;
      const open = g.code.indexOf('{', m.index + m[0].length - 1);
      if (open >= 0) return balanced(g.strings, open).inner;
    }
    return null;
  };
  for (const f of src) {
    if (!/\b(?:express|fastify|Router)\b/i.test(f.code)) continue;
    const routes = [];
    for (const m of f.code.matchAll(new RegExp(`(?<![\\w.])(${routerNames(f)})\\s*\\.\\s*(get|post|put|patch|delete|head|options)\\s*(?:<[^()]*>)?\\s*\\(`, 'g'))) {
      const args = splitTopLevel(balanced(f.strings, m.index + m[0].length - 1).inner);
      if (args.length > 1) routes.push({ variable: m[1], verb: m[2], route: args[0], handlers: args.slice(1), index: m.index });
    }
    // router.route('/x').get(list).post(create)
    for (const m of f.code.matchAll(new RegExp(`(?<![\\w.])(${routerNames(f)})\\s*\\.\\s*route\\s*\\(`, 'g'))) {
      const call = balanced(f.strings, m.index + m[0].length - 1);
      let at = call.end;
      for (let v; (v = f.code.slice(at).match(/^\s*\.\s*(get|post|put|patch|delete)\s*\(/)); ) {
        const c = balanced(f.strings, at + v[0].length - 1);
        routes.push({ variable: m[1], verb: v[1], route: call.inner, handlers: splitTopLevel(c.inner), index: at });
        at = c.end;
      }
    }
    for (const r of routes) {
      const route = unquote(r.route);
      const line = lineAt(f.code, r.index);
      if (route === null || /\$\{/.test(route)) {
        if (/^['"`/]/.test(r.route.trim())) notes.push(`${f.path}:${line}: the route ${r.route.trim().slice(0, 60)} is built at run time and was not read.`);
        continue;
      }
      const handler = r.handlers.at(-1).trim();
      const reference = handler.match(/^(?:\w+\s*\(\s*)?([\w.]+)(?:\.bind\([^)]*\))?\s*\)?$/)?.[1] ?? null;
      const body = reference ? functionBody(f.path, reference) : handler;
      const name = reference ?? `${r.verb}${route.replace(/\W+(\w?)/g, (_, x) => x.toUpperCase())}`;
      const keys = new Set();
      const query = new Set();
      for (const m of (body ?? '').matchAll(/\b(?:req|request|ctx\.request)\s*\.\s*(body|query)\s*(?:\?\.|\.)\s*(\w+)/g)) (m[1] === 'body' ? keys : query).add(m[2]);
      for (const m of (body ?? '').matchAll(/\{([^{}]*)\}\s*(?::[^=]+)?=\s*(?:req|request)\s*\.\s*(body|query)\b/g)) for (const k of m[1].split(',').map((x) => x.trim().split(/\s*[:=]\s*/)[0]).filter((x) => /^\w+$/.test(x))) (m[2] === 'body' ? keys : query).add(k);
      const whole = `${r.handlers.join(' ')} ${body ?? ''}`;
      const schema = Object.keys(models).find((n) => models[n].serialization === 'zod' && new RegExp(`\\b${n}\\s*\\.\\s*(?:safeParse|parse)(?:Async)?\\s*\\(\\s*(?:req|request)\\s*\\.\\s*body|\\bvalidate\\w*\\s*\\([^)]*\\b${n}\\b`).test(whole)) ?? whole.match(/(?:req|request)\s*\.\s*body\s+as\s+([A-Z]\w*)/)?.[1] ?? null;
      const short = name.split('.').pop();
      const writes = ['post', 'put', 'patch'].includes(r.verb);
      const request = schema ?? (keys.size ? fieldsModel(short, [...keys], f.path, line) : null);
      const response = whole.match(/Response\s*<\s*([A-Z]\w*(?:\[\])?)\s*>/)?.[1] ?? null;
      const guarded = r.handlers.slice(0, -1).some((h) => /auth|protect|jwt|passport|verifyToken/i.test(h));
      for (const p of prefixes(f.path, r.variable)) {
        push({ method: r.verb.toUpperCase(), path: joinPath(p.prefix, route), name, feature: f.feature, source: { file: f.path, line }, framework: /fastify/i.test(f.code) ? 'fastify' : 'express', query: [...query].map((n) => ({ name: n })), request, response: modelName(response), auth: guarded || p.guarded ? 'bearer' : null, unresolved: [...(writes && !request ? ['request body'] : []), ...(response ? [] : ['response model'])] });
      }
    }
  }

  const used = new Set();
  const visit = (n) => {
    const b = n?.replace(/^List<(.+)>$/, '$1');
    if (!b || used.has(b) || !models[b]) return;
    used.add(b);
    for (const x of models[b].fields) visit(x.ref);
  };
  for (const e of endpoints) {
    for (const m of [e.request_model, e.response_model]) {
      visit(m);
      const b = m?.replace(/^List<(.+)>$/, '$1');
      if (b && !models[b]) e.unresolved.push(`model ${b} not found in source`);
    }
  }
  return { endpoints, models: Object.fromEntries([...used].map((k) => [k, models[k]])), base_urls: [], authentication: null, notes: [...new Set(notes)] };
}
