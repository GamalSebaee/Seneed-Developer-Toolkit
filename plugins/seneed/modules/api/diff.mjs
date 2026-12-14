// API comparison and compatibility classification.
//
// Endpoints match on METHOD + path with parameter names normalised ({id} == {orderId}).
// Request and response bodies are flattened into JSON field paths
// ("items[].product_id") so models with different names still compare.
// Request and response compatibility are judged separately; client usage (the
// app's own source index) turns "potentially breaking" into "breaking" when the
// client actually reads the removed/changed field. A removed field plus an added
// field is never assumed to be a rename: both are reported, with a hint.

export const CLASSES = ['breaking', 'potentially_breaking', 'non_breaking', 'informational', 'unknown'];

const normKey = (p) => p.replace(/\{[^}]+\}/g, '{}').replace(/\/+$/, '').toLowerCase();

/** Flattens a (possibly List<>) model into { path: { type, nullable, required, enum, model, field } }. */
export function flatten(modelName, models, prefix = '', out = {}, seen = new Set()) {
  if (!modelName) return out;
  const list = /^List<(.+)>$/.exec(modelName);
  const name = list ? list[1] : modelName;
  const pre = list ? `${prefix}[]` : prefix;
  const m = models?.[name];
  if (!m || seen.has(name)) {
    if (!m) out[pre || '$'] = { type: 'unknown', model: name };
    return out;
  }
  const s = new Set(seen).add(name);
  for (const f of m.fields ?? []) {
    const key = `${pre ? pre + '.' : ''}${f.json_name ?? f.name}`;
    out[key] = { type: f.ref ? (f.type === 'array' ? 'array' : 'object') : f.type ?? 'unknown', items: f.items ?? null, nullable: f.nullable ?? null, required: f.required ?? null, enum: f.enum ?? null, model: name, field: f.name, ref: f.ref ?? null };
    if (f.ref) flatten(f.type === 'array' ? `List<${f.ref}>` : f.ref, models, key, out, s);
  }
  return out;
}

function change(c) {
  return { ...c, id: null };
}

function compareFields(side, before, after, ctx) {
  const out = [];
  const removed = Object.keys(before).filter((k) => !(k in after) && !k.endsWith('$'));
  const added = Object.keys(after).filter((k) => !(k in before) && !k.endsWith('$'));
  for (const k of removed) {
    const used = side === 'response' ? ctx.clientUses(k) : null;
    out.push(change({
      kind: 'field_removed',
      side,
      field: k,
      before: describe(before[k]),
      after: null,
      classification: side === 'response' ? (used ? 'breaking' : ctx.hasClient ? 'non_breaking' : 'potentially_breaking') : 'potentially_breaking',
      evidence: used ? `Client reads ${k} in ${used}` : side === 'response' ? (ctx.hasClient ? 'The client does not read this field.' : 'Client usage unknown.') : 'Clients that still send this field may be rejected or ignored.',
      models: [before[k].model],
      client_usage: used,
    }));
  }
  for (const k of added) {
    const a = after[k];
    let cls = 'non_breaking';
    let ev = 'New field.';
    if (side === 'request' && a.required === true) {
      cls = 'breaking';
      ev = 'New required request field: existing clients do not send it.';
    } else if (side === 'request' && a.required == null) {
      cls = 'unknown';
      ev = 'New request field with unknown required-ness.';
    }
    out.push(change({ kind: 'field_added', side, field: k, before: null, after: describe(a), classification: cls, evidence: ev, models: [a.model] }));
  }
  // Rename hints (never assumed): one removed + one added sibling with the same type.
  for (const r of removed) {
    const parent = r.replace(/[^.]+$/, '');
    const cand = added.filter((a) => a.replace(/[^.]+$/, '') === parent && after[a].type === before[r].type);
    if (cand.length === 1) out.push(change({ kind: 'possible_rename_hint', side, field: r, before: r, after: cand[0], classification: 'informational', evidence: `"${r}" was removed and "${cand[0]}" added with the same type. This may be a rename; it is not assumed. Confirm with the backend team.`, models: [before[r].model] }));
  }
  for (const k of Object.keys(before).filter((x) => x in after)) {
    const b = before[k];
    const a = after[k];
    if (b.type !== a.type && b.type !== 'unknown' && a.type !== 'unknown') {
      out.push(change({ kind: 'type_changed', side, field: k, before: describe(b), after: describe(a), classification: 'breaking', evidence: `Type changed from ${b.type} to ${a.type}.`, models: [b.model, a.model], client_usage: side === 'response' ? ctx.clientUses(k) : null }));
    } else if (b.type === 'unknown' || a.type === 'unknown') {
      if (b.type !== a.type) out.push(change({ kind: 'type_changed', side, field: k, before: describe(b), after: describe(a), classification: 'unknown', evidence: 'One side has no type information.', models: [b.model] }));
    }
    if (b.nullable !== a.nullable && b.nullable != null && a.nullable != null) {
      const toNullable = a.nullable === true;
      let cls;
      if (side === 'response') {
        const cf = ctx.clientField(k);
        cls = toNullable ? (cf && cf.nullable === false ? 'breaking' : 'potentially_breaking') : 'non_breaking';
      } else cls = toNullable ? 'non_breaking' : 'breaking';
      out.push(change({ kind: 'nullability_changed', side, field: k, before: describe(b), after: describe(a), classification: cls, evidence: `${toNullable ? 'Became nullable' : 'Became non-nullable'}.${side === 'response' && toNullable && ctx.clientField(k)?.nullable === false ? ' The client declares it non-nullable.' : ''}`, models: [b.model], client_usage: side === 'response' ? ctx.clientUses(k) : null }));
    }
    if (b.required !== a.required && b.required != null && a.required != null) {
      const nowRequired = a.required === true;
      const cls = side === 'request' ? (nowRequired ? 'breaking' : 'non_breaking') : nowRequired ? 'non_breaking' : 'potentially_breaking';
      out.push(change({ kind: 'required_changed', side, field: k, before: describe(b), after: describe(a), classification: cls, evidence: nowRequired ? 'Became required.' : 'Became optional.', models: [b.model] }));
    }
    if (JSON.stringify(b.enum ?? null) !== JSON.stringify(a.enum ?? null) && (b.enum || a.enum)) {
      const removedVals = (b.enum ?? []).filter((x) => !(a.enum ?? []).includes(x));
      const addedVals = (a.enum ?? []).filter((x) => !(b.enum ?? []).includes(x));
      const cls = side === 'request' ? (removedVals.length ? 'breaking' : 'non_breaking') : addedVals.length ? 'potentially_breaking' : 'non_breaking';
      out.push(change({ kind: 'enum_changed', side, field: k, before: (b.enum ?? []).join(', '), after: (a.enum ?? []).join(', '), classification: cls, evidence: `Added: ${addedVals.join(', ') || 'none'}; removed: ${removedVals.join(', ') || 'none'}.`, models: [b.model] }));
    }
  }
  return out;
}

function describe(f) {
  return f ? `${f.type}${f.nullable ? '?' : ''}${f.required === true ? ' (required)' : ''}` : null;
}

function params(e) {
  return Object.fromEntries((e.parameters ?? []).filter((p) => p.in !== 'path').map((p) => [`${p.in}:${p.name}`, p]));
}

/**
 * Compares two normalized indexes. `client` (optional) is the app's own source
 * index, used to judge response compatibility from actual usage.
 */
export function diffIndexes(before, after, { client = null } = {}) {
  const changes = [];
  const bMap = new Map(before.endpoints.map((e) => [`${e.method} ${normKey(e.path)}`, e]));
  const aMap = new Map(after.endpoints.map((e) => [`${e.method} ${normKey(e.path)}`, e]));
  const clientMap = new Map((client?.endpoints ?? []).map((e) => [`${e.method} ${normKey(e.path)}`, e]));

  const ctxFor = (key) => {
    const ce = clientMap.get(key);
    const cf = ce ? flatten(ce.response_model, client.models) : null;
    return {
      hasClient: Boolean(ce && ce.response_model),
      clientField: (k) => cf?.[k] ?? null,
      clientUses: (k) => (cf?.[k] ? `${cf[k].model}.${cf[k].field}${client.models[cf[k].model]?.source ? ` (${client.models[cf[k].model].source.file})` : ''}` : null),
    };
  };

  const removedEps = [...bMap.keys()].filter((k) => !aMap.has(k));
  const addedEps = [...aMap.keys()].filter((k) => !bMap.has(k));
  for (const k of removedEps) {
    const e = bMap.get(k);
    const sameFn = addedEps.find((x) => x.split(' ')[1] === k.split(' ')[1]);
    if (sameFn) {
      changes.push(change({ kind: 'method_changed', endpoint: `${e.method} ${e.path}`, before: e.method, after: aMap.get(sameFn).method, classification: 'breaking', evidence: `Same path, method ${e.method} replaced by ${aMap.get(sameFn).method}.`, feature: e.feature, models: [e.request_model, e.response_model].filter(Boolean), client_usage: clientMap.has(k) ? `client calls ${e.method} ${e.path} (${clientMap.get(k).source?.file ?? ''})` : null }));
      continue;
    }
    const used = clientMap.get(k);
    changes.push(change({ kind: 'endpoint_removed', endpoint: `${e.method} ${e.path}`, before: `${e.method} ${e.path}`, after: null, classification: used || !client ? 'breaking' : 'potentially_breaking', evidence: used ? `The client calls it in ${used.source?.file}:${used.source?.line ?? ''}.` : client ? 'The client does not call this endpoint.' : 'Client usage unknown.', feature: e.feature, models: [e.request_model, e.response_model].filter(Boolean), client_usage: used ? `${used.source?.file}:${used.source?.line ?? ''}` : null }));
  }
  for (const k of addedEps) {
    if (removedEps.some((x) => x.split(' ')[1] === k.split(' ')[1])) continue;
    const e = aMap.get(k);
    changes.push(change({ kind: 'endpoint_added', endpoint: `${e.method} ${e.path}`, before: null, after: `${e.method} ${e.path}`, classification: 'non_breaking', evidence: 'New endpoint.', feature: e.feature, models: [e.request_model, e.response_model].filter(Boolean) }));
  }

  for (const [k, b] of bMap) {
    const a = aMap.get(k);
    if (!a) continue;
    const endpoint = `${a.method} ${a.path}`;
    const feature = a.feature ?? b.feature ?? clientMap.get(k)?.feature ?? null;
    const push = (c) => changes.push(change({ endpoint, feature, ...c }));
    if (b.path !== a.path) push({ kind: 'path_parameter_renamed', before: b.path, after: a.path, classification: 'informational', evidence: 'Only path parameter names differ.' });
    const bp = params(b);
    const ap = params(a);
    for (const [pk, p] of Object.entries(ap)) {
      if (!bp[pk]) push({ kind: 'parameter_added', field: pk, before: null, after: p.required ? 'required' : 'optional', classification: p.required === true ? 'breaking' : p.required == null ? 'unknown' : 'non_breaking', evidence: p.required === true ? 'New required parameter: existing clients do not send it.' : 'New parameter.' });
      else if (bp[pk].required !== p.required && bp[pk].required != null && p.required != null) push({ kind: 'parameter_required_changed', field: pk, before: bp[pk].required ? 'required' : 'optional', after: p.required ? 'required' : 'optional', classification: p.required ? 'breaking' : 'non_breaking', evidence: p.required ? 'Parameter became required.' : 'Parameter became optional.' });
    }
    for (const pk of Object.keys(bp)) if (!ap[pk]) push({ kind: 'parameter_removed', field: pk, before: bp[pk].required ? 'required' : 'optional', after: null, classification: 'potentially_breaking', evidence: 'Clients that send it may be rejected, or the server may ignore it.' });
    if ((b.authentication ?? null) !== (a.authentication ?? null) && b.authentication !== undefined) {
      push({ kind: 'authentication_changed', before: b.authentication ?? 'none', after: a.authentication ?? 'none', classification: a.authentication && !b.authentication ? 'breaking' : b.authentication && a.authentication && a.authentication !== b.authentication ? 'breaking' : 'informational', evidence: 'Authentication requirement changed.' });
    }
    if (JSON.stringify(b.pagination ?? null) !== JSON.stringify(a.pagination ?? null) && (b.pagination || a.pagination)) push({ kind: 'pagination_changed', before: JSON.stringify(b.pagination), after: JSON.stringify(a.pagination), classification: 'potentially_breaking', evidence: 'Pagination parameters changed.' });
    const fb = flatten(b.request_model, before.models);
    const fa = flatten(a.request_model, after.models);
    for (const c of compareFields('request', fb, fa, ctxFor(k))) push(c);
    const rb = flatten(b.response_model, before.models);
    const ra = flatten(a.response_model, after.models);
    if (Boolean(b.response_model) !== Boolean(a.response_model)) push({ kind: 'response_model_changed', before: b.response_model, after: a.response_model, classification: b.response_model && !a.response_model ? 'unknown' : 'informational', evidence: 'Response body presence differs between the two sources.' });
    if (/^List</.test(b.response_model ?? '') !== /^List</.test(a.response_model ?? '') && b.response_model && a.response_model) push({ kind: 'response_shape_changed', before: b.response_model, after: a.response_model, classification: 'breaking', evidence: 'Response changed between a list and a single object.' });
    for (const c of compareFields('response', rb, ra, ctxFor(k))) push(c);
    const eb = (b.error_models ?? []).join(',');
    const ea = (a.error_models ?? []).join(',');
    if (eb !== ea && (eb || ea)) push({ kind: 'error_responses_changed', before: eb || 'none', after: ea || 'none', classification: 'potentially_breaking', evidence: 'Error response models changed.' });
  }
  changes.forEach((c, i) => (c.id = `CHG-${String(i + 1).padStart(3, '0')}`));
  const summary = Object.fromEntries(CLASSES.map((c) => [c, changes.filter((x) => x.classification === c).length]));
  summary.endpoints_added = changes.filter((c) => c.kind === 'endpoint_added').length;
  summary.endpoints_removed = changes.filter((c) => c.kind === 'endpoint_removed').length;
  summary.endpoints_modified = new Set(changes.filter((c) => c.endpoint && !['endpoint_added', 'endpoint_removed'].includes(c.kind)).map((c) => c.endpoint)).size;
  return { summary, changes };
}

export function migrationFor(c) {
  switch (c.kind) {
    case 'endpoint_removed':
      return 'Stop calling this endpoint, or agree a replacement and a deprecation window with the backend team.';
    case 'method_changed':
      return `Change the client call from ${c.before} to ${c.after}.`;
    case 'field_removed':
      return c.side === 'response' ? `Make ${c.field} optional in the client model (or remove its use) before the backend deploys; confirm whether a replacement field exists.` : `Stop sending ${c.field}.`;
    case 'type_changed':
      return `Update the type of ${c.field} in the client model and every place that reads it.`;
    case 'nullability_changed':
      return c.side === 'response' ? `Declare ${c.field} nullable in the client model and handle null.` : `Always send a value for ${c.field}.`;
    case 'field_added':
    case 'parameter_added':
      return c.classification === 'breaking' ? `Send ${c.field} in every request.` : 'No client change required.';
    case 'parameter_required_changed':
    case 'required_changed':
      return c.classification === 'breaking' ? `Always send ${c.field}.` : 'No client change required.';
    case 'authentication_changed':
      return 'Attach the required credentials to this request.';
    case 'enum_changed':
    {
      const added = (c.after ?? '').split(', ').filter((v) => v && !(c.before ?? '').split(', ').includes(v));
      const removed = (c.before ?? '').split(', ').filter((v) => v && !(c.after ?? '').split(', ').includes(v));
      const steps = [];
      if (added.length) steps.push(c.side === 'request' ? `The server now also accepts ${added.join(', ')}` : `Handle the new value(s) ${added.map((v) => `\`${v}\``).join(", ")} (keep a default branch for unknown values)`);
      if (removed.length) steps.push(c.side === 'request' ? `stop sending ${removed.join(', ')}` : `remove handling that depends on ${removed.join(', ')}`);
      return steps.length ? steps.join('; ') + '.' : 'Review the allowed values with the backend team.';
    }
    case 'response_shape_changed':
      return 'Update deserialization for the new response shape.';
    case 'possible_rename_hint':
      return 'Confirm with the backend team whether this is a rename before changing the client.';
    default:
      return 'Review the change with the backend team.';
  }
}
