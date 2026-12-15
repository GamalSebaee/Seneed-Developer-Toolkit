// Every setting a developer can change, read from schemas/config.schema.json, so `config list`,
// `config set`, `config reset` and the comments in a new config.yaml can never disagree with it.
import fs from 'node:fs';
import path from 'node:path';
import { YAML } from '../../scripts/vendor/deps.mjs';
import { PLUGIN_ROOT } from '../utilities/toolkit.mjs';
import { closest } from '../utilities/naming.mjs';
import { validate } from '../validation/schemas.mjs';
import { DEFAULT_CONFIG, LEGACY_OUTPUT_KEYS, getPath } from './config.mjs';

let cached;
function schemaDoc() {
  cached ??= JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, 'schemas', 'config.schema.json'), 'utf8'));
  return cached;
}

const deref = (s) => (s?.$ref ? { ...schemaDoc().definitions[s.$ref.split('/').pop()], ...s } : s);

/** [{ key, type, description, allowed, default }] for every setting, in schema order. */
export function settings() {
  const out = [];
  const visit = (node, prefix) => {
    for (const [name, raw] of Object.entries(node.properties ?? {})) {
      const s = deref(raw);
      const key = prefix ? `${prefix}.${name}` : name;
      if (key === 'schema_version' || key in LEGACY_OUTPUT_KEYS) continue;
      if (s.type === 'object' && s.properties) visit(s, key);
      else out.push({ key, type: s.type, description: s.description ?? '', allowed: s.enum ?? (s.type === 'boolean' ? [true, false] : null), default: getPath(DEFAULT_CONFIG, key) ?? null });
    }
  };
  visit(schemaDoc(), '');
  return out;
}

export function describeSettings(config, raw) {
  return settings().map((s) => ({ ...s, value: getPath(config, s.key) ?? null, set_in_file: getPath(raw ?? {}, s.key) !== undefined }));
}

const fail = (message, extra = {}) => {
  throw Object.assign(new Error(message), { code: 'E_ARGS', ...extra });
};

/** Follows old key names, and refuses unknown ones with the closest match. */
function settingFor(key) {
  const name = LEGACY_OUTPUT_KEYS[key] ?? key;
  const all = settings();
  const s = all.find((x) => x.key === name);
  if (s) return s;
  // Values inside free-form settings: technology_config.flutter.navigation
  if (all.some((x) => x.type === 'object' && name.startsWith(`${x.key}.`))) return { key: name, type: null };
  if (/(^|\.)x-/.test(name)) return { key: name, type: null };
  const children = all.filter((x) => x.key.startsWith(`${name}.`)).map((x) => x.key);
  if (children.length) fail(`"${key}" is a group of settings. Choose one: ${children.join(', ')}.`);
  const near = closest(name, all.map((x) => x.key)) ?? all.find((x) => x.key.split('.').pop() === name.split('.').pop())?.key;
  fail(`Unknown setting "${key}".${near ? ` Did you mean "${near}"?` : ''} Run /seneed:config list to see every setting.`);
}

function parseValue(text, s) {
  if (s.type === 'string') return String(text).trim();
  let value = text;
  try {
    value = YAML.parse(String(text));
  } catch {
    /* keep the text: globs such as **\/x are not valid YAML */
  }
  if (s.type === 'array' && !Array.isArray(value)) return String(text).split(',').map((x) => x.trim()).filter(Boolean);
  return value;
}

/** In a file created before `output` existed, the first change writes the whole section, with its comments. */
function ensureOutputSection(doc, config) {
  if (doc.has('output')) return;
  doc.set('output', doc.createNode({ ...config.output }));
  annotate(doc, ['output']);
  for (const legacy of Object.keys(LEGACY_OUTPUT_KEYS)) doc.deleteIn(legacy.split('.'));
}

function check(doc) {
  const { valid, errors } = validate('config', doc.toJS());
  if (!valid) fail(`Not changed (invalid configuration): ${errors.join('; ')}`, { errors });
}

/** Changes one value in the YAML document, keeping comments and order. Throws without changing the file when invalid. */
export function setSetting(doc, config, key, text) {
  const s = settingFor(key);
  let value = parseValue(text, s);
  if (s.key.startsWith('output.')) {
    value = value.replace(/\\/g, '/').replace(/^\.\//, '').replace(/(.)\/+$/, '$1');
    ensureOutputSection(doc, config);
  }
  doc.setIn(s.key.split('.'), value);
  check(doc);
  return { key: s.key, value };
}

export function resetSetting(doc, config, key) {
  const s = settingFor(key);
  const keys = s.key.split('.');
  if (s.key.startsWith('output.')) ensureOutputSection(doc, config);
  if (s.default !== null && s.default !== undefined && doc.hasIn(keys)) doc.setIn(keys, s.default);
  else if (doc.hasIn(keys)) doc.deleteIn(keys);
  check(doc);
  return { key: s.key, value: s.default ?? null };
}

/** Adds the schema's descriptions and allowed values as comments. */
function annotate(doc, sections) {
  const schema = schemaDoc();
  for (const pair of doc.contents.items) {
    const name = pair.key?.value ?? pair.key;
    if (sections && !sections.includes(name)) continue;
    const s = deref(schema.properties[name]);
    if (!s) continue;
    if (typeof pair.key !== 'object') pair.key = doc.createNode(pair.key);
    if (s.description) {
      pair.key.commentBefore = ` ${s.description}`;
      pair.key.spaceBefore = true;
    }
    const inline = (node, spec) => {
      for (const p of node?.items ?? []) {
        const child = deref(spec?.properties?.[p.key?.value ?? p.key]);
        if (!child) continue;
        if (child.type === 'object' && child.properties) inline(p.value, child);
        else if (p.value && typeof p.value === 'object' && 'value' in p.value) {
          const note = [child.description, child.enum && child.enum.length > 1 ? `One of: ${child.enum.join(', ')}.` : null].filter(Boolean).join(' ');
          if (note) p.value.comment = ` ${note}`;
        }
      }
    };
    inline(pair.value, s);
  }
}

/** The config.yaml text written by /seneed:init. */
export function renderConfig(config) {
  const doc = new YAML.Document(config);
  annotate(doc);
  doc.commentBefore = [
    ' Seneed DevKit project settings. Edit any value here, then run: /seneed:config validate',
    ' Or change one from chat:  /seneed:config set output.docs documentation',
    ' Every setting, its default and allowed values:  /seneed:config list',
  ].join('\n');
  return doc.toString({ lineWidth: 0 });
}
