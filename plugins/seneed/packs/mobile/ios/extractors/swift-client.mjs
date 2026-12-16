// Requests that go through the project's own API client, the usual style in modern Swift:
//   api.get("/orders", query: [...])                     a client with a method per HTTP verb
//   Endpoint(method: .post, path: "/orders", body: ...)  an endpoint value, often in a static factory
//   struct GetOrders: APIRequest { let path = "/orders"; typealias Response = [OrderDTO] }
// The client that finally calls URLSession is a transport; its callers are the endpoints.
import { lineAt } from '../../../../core/utilities/source.mjs';
import { balanced, parseArgs } from '../../../../core/utilities/calls.mjs';

export const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const CLIENT = /(?:api|client|http|network|networking|service|session|remote|provider|requester|fetcher|backend)$/i;
const ENDPOINT_TYPE = /(?:Endpoint|Request|Resource|Route|APICall|Target)$/;
const ENVELOPES = /^(?:Endpoint|Request|APIRequest|Resource|Route|Result|AnyPublisher)</;

const methodOf = (text) => {
  const m = String(text ?? '').trim().replace(/\.rawValue$/, '').match(/(?:^|\.|")(\w+)"?$/)?.[1]?.toUpperCase();
  return HTTP_METHODS.has(m) ? m : null;
};

/** "/orders/\(id)" or a constant that resolves to a path; null for anything else. */
function pathOf(expr, resolve) {
  const e = String(expr ?? '').trim();
  if (!e) return null;
  const url = resolve(e);
  const value = url.value;
  if (/^(?:https?:\/\/|\/)/.test(value) && !/^\/?\{\w+\}$/.test(value)) return url;
  // "orders/\(id)" without a leading slash: only a literal, and only one that looks like a path.
  return /^"[\w-]+(?:\/[^"\s]*)?"$/.test(e) ? url : null;
}

/** The first generic argument: Endpoint<[OrderDTO]> -> [OrderDTO] */
function opened(type) {
  const t = (type ?? '').trim().replace(/^some\s+|^any\s+/, '').replace(/\?$/, '');
  return ENVELOPES.test(t) ? t.slice(t.indexOf('<') + 1, t.lastIndexOf('>')).split(/,(?![^<]*>)/)[0].trim() : null;
}

const queryOf = (args, fn) => {
  const text = args.query ?? args.queryItems ?? args.queryParameters ?? args.params ?? null;
  if (!text) return [];
  const pairs = [...text.matchAll(/"([\w.[\]-]+)"\s*:\s*([^,\]\n]+)/g), ...text.matchAll(/URLQueryItem\(\s*name:\s*"([^"]+)"\s*,\s*value:\s*([^\n]*)/g), ...text.matchAll(/\(\s*"([^"]+)"\s*,\s*([^()\n]*(?:\([^()]*\))?)/g)];
  return pairs.map((p) => ({ name: p[1], from: p[2].match(/\b[a-z]\w*\b/g)?.find((w) => fn?.params[w]) ?? null })).filter((p, i, all) => all.findIndex((x) => x.name === p.name) === i);
};

const bodyOf = (args, fn) => {
  const expr = args.body ?? args.payload ?? args.json ?? args.encodable ?? args.bodyParameters ?? null;
  if (!expr || /^nil$/.test(expr)) return { type: null, unresolved: [] };
  const made = expr.match(/^(?:\.json\(\s*)?([A-Z]\w*)\s*\(/)?.[1];
  const name = expr.match(/^(?:\.json\(\s*)?([a-z]\w*)\b/)?.[1];
  const type = made ?? (name ? fn?.params[name] ?? null : null);
  return { type, unresolved: type ? [] : ['request body'] };
};

/**
 * Returns [{ method, url, query, body, response, fn, name, index, unresolved, client }] for one file.
 * helpers: { functions, blocks, resolve(expr, locals), depthZero }
 */
export function clientCalls(code, { functions, blocks, resolve, depthZero }) {
  const out = [];
  const taken = [];
  const free = (i) => !taken.some((t) => i >= t.start && i < t.end);
  const fnAt = (i) => functions.filter((f) => i > f.bodyOpen && i < f.bodyEnd).sort((a, b) => b.bodyOpen - a.bodyOpen)[0] ?? null;
  const assigned = (i) => code.slice(Math.max(0, i - 200), i).match(/\blet\s+\w+\s*:\s*([^=\n]+?)\s*=\s*(?:(?:try|await)[?!]?\s+)*[\w.]*$/)?.[1] ?? null;
  const castAfter = (i) => code.slice(i, i + 80).match(/^\s*as\s+(\[?[\w.<>]+\]?)/)?.[1] ?? null;

  // struct GetOrders: APIRequest { ... }
  for (const t of blocks(code, '(?:final\\s+)?(?:struct|class)')) {
    if (t.conforms.some((c) => /^(?:View|App|Codable|Decodable)$/.test(c))) continue;
    const top = depthZero(t.body);
    const prop = t.body.match(/\b(?:let|var)\s+(?:path|endpoint|urlPath)\s*(?::\s*String\s*)?(?:=\s*([^\n;]+)|\{\s*(?:return\s+)?([^\n}]+))/);
    if (!prop || !top.slice(prop.index).match(/^(?:let|var)\s/) || !(t.conforms.some((c) => ENDPOINT_TYPE.test(c) || /Request|Endpoint|API/.test(c)) || /\bvar\s+method\b|\blet\s+method\b/.test(top))) continue;
    const url = pathOf(prop[1] ?? prop[2], resolve);
    if (!url) continue;
    const method = t.body.match(/\b(?:let|var)\s+(?:method|httpMethod)\s*(?::\s*[\w.]+\s*)?(?:=\s*|\{\s*(?:return\s+)?)([.\w"]+)/)?.[1];
    const body = top.match(/\b(?:let|var)\s+(?:body|payload|parameters)\s*:\s*([A-Z]\w*)/)?.[1] ?? t.body.match(/typealias\s+(?:Body|RequestBody)\s*=\s*([^\n;]+)/)?.[1] ?? null;
    const fields = Object.fromEntries([...top.matchAll(/\b(?:let|var)\s+(\w+)\s*:\s*([^=\n{]+)/g)].map((m) => [m[1], m[2].trim()]));
    out.push({ method: methodOf(method) ?? 'GET', url, query: queryOf({ query: t.body.match(/\b(?:query|queryItems|parameters)\b[^=\n{]*[={]([\s\S]*?)(?:\n\s*\}|\n\s*\]|$)/)?.[0] ?? null }, { params: fields }), body: body && !/^(?:String|Data|Encodable|Parameters)$/.test(body) ? body : null, response: t.body.match(/typealias\s+(?:Response|Output|ResponseType|ReturnType|Model)\s*=\s*([^\n;]+)/)?.[1].trim() ?? null, fn: { name: t.name, params: fields }, name: t.name, index: t.index, unresolved: [], client: 'endpoint type' });
    taken.push({ start: t.open, end: t.end });
  }

  // Endpoint(method: .post, path: "/orders/\(id)/cancel")
  for (const m of code.matchAll(/(?<![\w.])(?:([A-Z]\w*)\s*(<[^()\n]*>)?|(\.init))\s*\(/g)) {
    if (!free(m.index) || (m[1] && !ENDPOINT_TYPE.test(m[1])) || m[1] === 'URLRequest') continue;
    const open = m.index + m[0].length - 1;
    const call = balanced(code, open);
    const args = parseArgs(call.inner);
    const fn = fnAt(m.index);
    const url = pathOf(args.named.path ?? args.named.url ?? args.named.endpoint ?? (m[1] ? args.positional[0] : null), resolve);
    if (!url || (m[3] && !args.named.method && !args.named.httpMethod)) continue;
    const around = blocks(code, '(?:extension)').find((b) => m.index > b.open && m.index < b.end);
    const header = around ? code.slice(around.index, around.open) : '';
    const variable = code.slice(Math.max(0, m.index - 200), m.index).match(/\b(?:let|var)\s+(\w+)\s*(?::\s*([^={\n]+?))?\s*(?:=|\{)\s*(?:return\s+)?$/);
    const response = opened(`${m[1] ?? ''}${m[2] ?? ''}`) ?? opened(fn?.returns) ?? opened(variable?.[2]) ?? header.match(/where\s+(?:Response|Output|Value|T|Model)\s*==\s*([^\s{,]+)/)?.[1] ?? null;
    const body = bodyOf(args.named, fn);
    out.push({ method: methodOf(args.named.method ?? args.named.httpMethod) ?? 'GET', url, query: queryOf(args.named, fn), body: body.type, response, fn, name: fn?.name ?? variable?.[1] ?? m[1], index: m.index, unresolved: [...body.unresolved, ...(response ? [] : ['response model'])], client: 'endpoint value' });
    taken.push({ start: open, end: call.end });
  }

  // api.get("/orders", query: [...]) and api.request("/orders", method: .post, body: order)
  for (const m of code.matchAll(/\b(\w+)(?:\(\))?\s*\.\s*(get|post|put|patch|delete|head|request|send|fetch|load|perform|execute|call)\s*(?:<([^()\n]+)>)?\s*\(/g)) {
    if (!free(m.index) || !CLIENT.test(m[1]) || m[1] === 'AF') continue;
    const call = balanced(code, m.index + m[0].length - 1);
    const args = parseArgs(call.inner);
    const fn = fnAt(m.index);
    const verb = methodOf(m[2]);
    const explicit = args.named.method ?? args.named.httpMethod;
    const url = pathOf(args.positional[0] ?? args.named.path ?? args.named.endpoint ?? args.named.url, resolve);
    // send("hello") is not a request: without an HTTP verb the path must look like one.
    if (!url || (!verb && !explicit && !/^"\//.test(args.positional[0] ?? args.named.path ?? ''))) continue;
    const named = args.named.as ?? args.named.type ?? args.named.of ?? args.named.response ?? args.named.responseType ?? args.named.decoding ?? null;
    const response = named?.match(/^(.+)\.self$/)?.[1] ?? m[3] ?? castAfter(call.end) ?? assigned(m.index) ?? fn?.returns ?? null;
    const body = bodyOf(args.named, fn);
    out.push({ method: verb ?? methodOf(explicit) ?? 'GET', url, query: queryOf(args.named, fn), body: body.type, response, fn, name: fn?.name ?? m[2], index: m.index, unresolved: body.unresolved, client: 'api client' });
    taken.push({ start: m.index, end: call.end });
  }
  return out;
}
