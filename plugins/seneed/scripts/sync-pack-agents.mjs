#!/usr/bin/env node
// Packages engineering-pack agents into the plugin's top-level agents/ folder.
// Claude Code discovers plugin agents only in <plugin>/agents (or paths listed in plugin.json),
// not in nested pack folders, so pack agents are copied here at build time.
// Usage: node scripts/sync-pack-agents.mjs [--check]   (--check exits 1 when copies are stale)
import fs from 'node:fs';
import path from 'node:path';
import { loadRegistry } from '../core/registry/registry.mjs';
import { PLUGIN_ROOT } from '../core/utilities/toolkit.mjs';

const check = process.argv.includes('--check');
const contract = fs.readFileSync(path.join(PLUGIN_ROOT, 'modules/review/workflows/agent-contract.md'), 'utf8').trim();
const reg = await loadRegistry();
const stale = [];
for (const tech of reg.technologies.values()) {
  if (tech.descriptor.agents === undefined) continue;
  for (const src of tech.agents) {
    const raw = fs.readFileSync(src, 'utf8');
    const end = raw.indexOf('\n---', 3);
    const rel = path.relative(PLUGIN_ROOT, src).replace(/\\/g, '/');
    const body = raw.slice(0, end + 4) + `\n<!-- Generated from ${rel} by scripts/sync-pack-agents.mjs. Edit the source file, not this copy. -->\n` + raw.slice(end + 4).replace('{{SENEED_REVIEW_CONTRACT}}', contract);
    const dest = path.join(PLUGIN_ROOT, 'agents', path.basename(src));
    const current = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : null;
    if (current === body) continue;
    stale.push(path.basename(src));
    if (!check) fs.writeFileSync(dest, body);
  }
}
if (check && stale.length) {
  console.error(`Pack agents out of date: ${stale.join(', ')}. Run: node plugins/seneed/scripts/sync-pack-agents.mjs`);
  process.exit(1);
}
console.log(stale.length ? `${check ? 'stale' : 'updated'}: ${stale.join(', ')}` : 'pack agents up to date');
