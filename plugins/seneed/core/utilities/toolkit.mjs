// Toolkit-level constants: plugin root, version, schema versions.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

export const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

let cachedVersion;
export function toolkitVersion() {
  if (!cachedVersion) {
    const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
    cachedVersion = manifest.version;
  }
  return cachedVersion;
}

export const CONFIG_SCHEMA_VERSION = 1;
export const KNOWLEDGE_DIR = '.seneed';

export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];
export const SEVERITY_RANK = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
export const CONFIDENCES = ['high', 'medium', 'low'];

export function severityAtLeast(severity, minimum) {
  return SEVERITY_RANK[severity] >= SEVERITY_RANK[minimum ?? 'info'];
}

export function nowIso() {
  return new Date().toISOString();
}

export function makeId(prefix) {
  const d = new Date();
  const stamp = d.toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0');
  return `${prefix}-${stamp}-${rand}`;
}
