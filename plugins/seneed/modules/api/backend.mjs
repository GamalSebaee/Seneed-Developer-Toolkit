// Compares what the app calls with what its backend offers, both read from source code.
//
// problem = the call fails or a value the app needs is not there; warning = it may fail, or cannot be told from the code.
import { flatten } from './diff.mjs';
import { nowIso } from '../../core/utilities/toolkit.mjs';

const key = (p) => p.replace(/\{[^}]+\}/g, '{}').replace(/\/+$/, '').toLowerCase() || '/';
const at = (e) => (e?.source ? `${e.source.file}${e.source.line ? `:${e.source.line}` : ''}` : null);
const urlPath = (u) => String(u ?? '').match(/^https?:\/\/[^/]+(\/[^?#]*)?/)?.[1]?.replace(/\/$/, '') ?? '';

/** "/orders" in the app and "/api/v1/orders" in the backend: the rest is usually in the base URL. */
function findPrefix(client, server) {
  const offered = new Set(server.endpoints.map((e) => `${e.method}:${key(e.path)}`));
  const matches = (prefix) => client.endpoints.filter((e) => offered.has(`${e.method}:${key(prefix + e.path)}`)).length;
  const known = [...new Set(client.base_urls.map((b) => urlPath(b.value)).filter(Boolean))];
  const guesses = new Set();
  for (const s of server.endpoints) for (const c of client.endpoints) if (key(s.path).endsWith(key(c.path)) && s.path.length > c.path.length) guesses.add(key(s.path).slice(0, -key(c.path).length));
  const best = ['', ...known, ...guesses].map((prefix) => ({ prefix, n: matches(prefix), known: prefix === '' || known.includes(prefix) })).sort((a, b) => b.n - a.n || Number(b.known) - Number(a.known))[0];
  return best.n ? best : { prefix: '', known: true };
}

const compatible = (a, b) => !a || !b || a === b || a === 'unknown' || b === 'unknown' || (['integer', 'number'].includes(a) && ['integer', 'number'].includes(b));

export function matchBackend(client, server) {
  const { prefix, known } = findPrefix(client, server);
  const problems = [];
  const used = new Set();
  let matched = 0;
  for (const c of client.endpoints) {
    const path = key(prefix + c.path);
    const add = (severity, message, extra = {}) => problems.push({ severity, endpoint: c.id, message, app: at(c), ...extra });
    const same = server.endpoints.filter((s) => key(s.path) === path || key(s.path) === key(c.path));
    const s = same.find((x) => x.method === c.method);
    if (!s) {
      // A path the extractor could not read is no proof that the backend lacks it.
      const sure = c.confidence !== 'low';
      if (same.length) add('problem', `The backend has this path only with ${[...new Set(same.map((x) => x.method))].join(', ')}.`, { backend: at(same[0]) });
      else add(sure ? 'problem' : 'warning', sure ? 'The backend has no such endpoint.' : 'No endpoint was found, but the app builds this path at run time.');
      continue;
    }
    matched++;
    used.add(s.id);
    const place = { backend: at(s) };

    for (const q of s.parameters.filter((p) => p.in === 'query' && p.required)) if (!c.parameters.some((p) => p.in === 'query' && p.name === q.name)) add(c.unresolved.some((u) => /query/.test(u)) ? 'warning' : 'problem', `The backend needs the query parameter "${q.name}", which the app does not send.`, place);
    for (const q of c.parameters.filter((p) => p.in === 'query')) {
      const own = s.parameters.find((p) => p.in === 'query' && p.name === q.name);
      if (!own) add('warning', `The app sends the query parameter "${q.name}", which the backend does not read.`, place);
      else if (!compatible(q.type, own.type)) add('warning', `"${q.name}" is ${q.type} in the app and ${own.type} in the backend.`, place);
    }
    if (s.authentication && !c.authentication) add('warning', 'The backend asks for a signed-in user. No token was found in the app\'s code for this call.', place);

    if (s.request_model && c.request_model) {
      const sent = flatten(c.request_model, client.models);
      const read = flatten(s.request_model, server.models);
      for (const [k, f] of Object.entries(read)) {
        if (k === '$') continue;
        const parent = k.includes('.') ? k.slice(0, k.lastIndexOf('.')) : null;
        if (parent && !(parent in sent)) continue;
        if (!(k in sent)) {
          if (f.required) add('problem', `The backend needs "${k}" in the request, which the app does not send.`, place);
        } else if (!compatible(sent[k].type, f.type)) add('problem', `"${k}" is sent as ${sent[k].type}, but the backend expects ${f.type}.`, place);
        else if (f.enum && sent[k].enum?.some((v) => !f.enum.includes(v))) add('problem', `The app can send values of "${k}" that the backend does not accept: ${sent[k].enum.filter((v) => !f.enum.includes(v)).join(', ')}.`, place);
      }
      for (const k of Object.keys(sent)) if (k !== '$' && !(k in read) && !(k.includes('.') && !(k.slice(0, k.lastIndexOf('.')) in read)) && !('$' in read)) add('warning', `The app sends "${k}", which the backend does not read.`, place);
    } else if (s.request_model && !c.request_model && Object.values(flatten(s.request_model, server.models)).some((f) => f.required)) add('warning', `The backend needs a request body (${s.request_model}). No body model was found in the app for this call.`, place);

    if (s.response_model && c.response_model) {
      const list = (n) => /^List</.test(n);
      if (list(s.response_model) !== list(c.response_model)) {
        add('problem', `The backend returns ${list(s.response_model) ? 'a list' : 'one object'}, but the app reads ${list(c.response_model) ? 'a list' : 'one object'}.`, place);
        continue;
      }
      const returned = flatten(s.response_model, server.models);
      const wanted = flatten(c.response_model, client.models);
      if ('$' in returned || '[]' in returned) continue; // the model itself is unknown
      for (const [k, f] of Object.entries(wanted)) {
        if (/(^|\.)\$$|^\[\]$/.test(k)) continue;
        const parent = k.includes('.') ? k.slice(0, k.lastIndexOf('.')).replace(/\[\]$/, '') : null;
        if (parent && !(parent in returned)) continue;
        const r = returned[k];
        if (!r) add(f.required === false || f.nullable ? 'warning' : 'problem', `The app reads "${k}", which the backend does not return.`, place);
        else if (!compatible(r.type, f.type)) add('problem', `"${k}" is ${r.type} in the backend and ${f.type} in the app.`, place);
        else if ((r.nullable || r.required === false) && f.required && f.nullable === false) add('problem', `"${k}" can be missing or null in the backend, but the app always expects it.`, place);
        else if (r.enum && f.enum && r.enum.some((v) => !f.enum.includes(v))) add('problem', `The backend can return values of "${k}" that the app does not know: ${r.enum.filter((v) => !f.enum.includes(v)).join(', ')}.`, place);
      }
    }
  }
  problems.sort((a, b) => Number(a.severity === 'warning') - Number(b.severity === 'warning'));
  const not_compared = client.endpoints.filter((c) => {
    const s = server.endpoints.find((x) => used.has(x.id) && x.method === c.method && (key(x.path) === key(prefix + c.path) || key(x.path) === key(c.path)));
    return s && (!s.response_model || !c.response_model);
  }).map((c) => c.id);
  return {
    summary: { app_calls: client.endpoints.length, backend_endpoints: server.endpoints.length, matched, problems: problems.filter((p) => p.severity === 'problem').length, warnings: problems.filter((p) => p.severity === 'warning').length },
    assumed_prefix: prefix && !known ? prefix : null,
    problems,
    responses_not_compared: not_compared,
    not_used: server.endpoints.filter((s) => !used.has(s.id)).map((s) => ({ endpoint: s.id, source: at(s) })),
  };
}

export function backendMarkdown(label, r) {
  const s = r.summary;
  const cell = (x) => String(x ?? '').replace(/\|/g, '\\|');
  const table = (list) => ['| Call | What is wrong | App | Backend |', '|---|---|---|---|', ...list.map((p) => `| \`${p.endpoint}\` | ${cell(p.message)} | ${p.app ? `\`${p.app}\`` : ''} | ${p.backend ? `\`${p.backend}\`` : ''} |`)];
  const part = (severity) => r.problems.filter((p) => p.severity === severity);
  return [
    '# The app against its backend',
    '',
    `_Generated by Seneed DevKit (\`/seneed:api backend\`) on ${nowIso().slice(0, 10)} from the source code of both sides. Backend: ${label}._`,
    '',
    `${s.matched} of ${s.app_calls} call(s) match one of the ${s.backend_endpoints} endpoint(s). ${s.problems} problem(s), ${s.warnings} warning(s).`,
    '',
    ...(r.assumed_prefix ? [`> The paths match when the app's base URL ends with \`${r.assumed_prefix}\`. Please confirm that it does.`, ''] : []),
    ...(part('problem').length ? ['## Fix', '', ...table(part('problem')), ''] : []),
    ...(part('warning').length ? ['## Look at these', '', ...table(part('warning')), ''] : []),
    ...(r.responses_not_compared.length ? ['## Answers that could not be compared', '', 'The code does not name a type for the answer on one of the two sides.', '', ...r.responses_not_compared.map((x) => `- \`${x}\``), ''] : []),
    ...(r.not_used.length ? ['## Not used by the app', '', ...r.not_used.map((x) => `- \`${x.endpoint}\` (\`${x.source}\`)`), ''] : []),
  ].join('\n');
}
