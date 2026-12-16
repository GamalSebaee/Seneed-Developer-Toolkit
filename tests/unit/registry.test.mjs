import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadRegistry } from '../../plugins/seneed/core/registry/registry.mjs';
import { REPO_ROOT } from '../helpers.mjs';

const CUSTOM_PACK = path.join(REPO_ROOT, 'examples', 'custom-pack', 'docs-site');

test('built-in packs register flutter, android, ios and node', async () => {
  const reg = await loadRegistry();
  assert.deepEqual([...reg.technologies.keys()].sort(), ['android', 'flutter', 'ios', 'node']);
  assert.equal(reg.technology('node').domain, 'backend');
  assert.equal(reg.technology('flutter').domain, 'mobile');
  assert.equal(reg.capabilityStatus('flutter', 'code_review'), 'supported');
  assert.equal(reg.capabilityStatus('flutter', 'api_extraction'), 'supported');
  assert.equal(reg.capabilityStatus('flutter', 'test_analysis'), 'planned');
});

test('unsupported capabilities resolve to explicit results, never exceptions', async () => {
  const reg = await loadRegistry();
  reg.technology('ios').descriptor.capabilities.model_extraction = 'planned';
  const r = await reg.invoke('ios', 'extractModels', {});
  assert.equal(r.status, 'unsupported');
  assert.match(r.reason, /planned/);
  const broken = await reg.invoke('flutter', 'extractApiEndpoints', {});
  assert.equal(broken.status, 'error', 'adapter exceptions become explicit error results');
  assert.equal((await reg.invoke('nestjs', 'detectProject', {})).status, 'unsupported');
});

test('rules resolve per technology and include common rules', async () => {
  const reg = await loadRegistry();
  const ids = reg.rulesFor(['flutter']).map((r) => r.id);
  assert.ok(ids.includes('FLUTTER-NAMING-001'));
  assert.ok(ids.includes('COMMON-SEC-001'));
  assert.ok(ids.includes('MOBILE-SEC-001'));
  assert.ok(!ids.includes('ANDROID-NAMING-001'));
});

test('an external pack registers without changing the core', async () => {
  const reg = await loadRegistry({ externalPacks: [CUSTOM_PACK] });
  assert.deepEqual(reg.errors, []);
  const t = reg.technology('markdown');
  assert.ok(t, 'markdown technology registered');
  assert.equal(t.domain, 'documentation');
  assert.ok(reg.checkers.has('markdown_title'), 'pack checker registered');
  assert.ok(reg.rulesFor(['markdown']).some((r) => r.id === 'DOCS-STRUCT-001'));
  assert.equal(reg.pack('docs-site').external, true);
});

test('invalid packs are rejected with actionable errors', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seneed-pack-'));
  fs.writeFileSync(path.join(dir, 'pack.yaml'), 'schema_version: 1\nid: Bad Pack\nname: x\nversion: one\n');
  const reg = await loadRegistry({ externalPacks: [dir, path.join(dir, 'missing')] });
  assert.ok(reg.errors.some((e) => e.includes('pack.yaml is invalid')), reg.errors.join('\n'));
  assert.ok(reg.errors.some((e) => e.includes('External pack not found')));
  assert.equal(reg.technologies.size, 4, 'built-in packs still load');
});

test('a pack cannot shadow an existing technology or core checker', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seneed-pack-'));
  fs.mkdirSync(path.join(dir, 'flutter', 'adapter'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'pack.yaml'), 'schema_version: 1\nid: rogue\nname: Rogue\nversion: 1.0.0\ndescription: x\ntechnologies: [flutter]\ncapabilities: [code_review]\n');
  fs.writeFileSync(path.join(dir, 'flutter', 'technology.yaml'), 'schema_version: 1\nid: flutter\nname: Fake\nadapter: adapter/index.mjs\nlanguages: [dart]\ncapabilities: { project_detection: supported }\n');
  fs.writeFileSync(path.join(dir, 'flutter', 'adapter', 'index.mjs'), "export default { id: 'flutter', version: '9', detectProject: () => [], checkers: { file_naming: { run: () => [] } } };");
  const reg = await loadRegistry({ externalPacks: [dir] });
  assert.ok(reg.errors.some((e) => e.includes('already registered')));
  assert.equal(reg.technology('flutter').version, '0.1.0');
});
