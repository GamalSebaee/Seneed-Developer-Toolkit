import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validate } from '../../plugins/seneed/core/validation/schemas.mjs';
import { loadConfig, loadStandards, deepMerge } from '../../plugins/seneed/core/configuration/config.mjs';
import { loadRegistry } from '../../plugins/seneed/core/registry/registry.mjs';
import { YAML } from '../../plugins/seneed/scripts/vendor/deps.mjs';

const reader = (files) => (p) => (p in files ? files[p] : null);

test('config schema accepts the documented example and rejects mistakes', () => {
  const ok = {
    schema_version: 1,
    project: { name: 'example-project', domain: 'mobile', technologies: ['flutter'] },
    git: { base_branch: 'develop' },
    architecture: { pattern: 'clean_architecture' },
    technology_config: { flutter: { state_management: 'bloc', dependency_injection: 'get_it', networking: 'dio', navigation: 'go_router' } },
    review: { default_scope: 'local', minimum_severity: 'medium', checks: { naming: true, security: true }, ignore: ['**/*.g.dart', 'build/**'] },
    documentation: { output: 'docs', format: 'markdown' },
    api: { openapi_version: '3.0.3', output: 'docs/api', default_environment: 'development', allow_production_testing: false },
  };
  assert.deepEqual(validate('config', ok), { valid: true, errors: [] });
  const bad = validate('config', { ...ok, review: { minimum_severity: 'urgent' }, colour: 'blue' });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.some((e) => e.includes('minimum_severity')), bad.errors.join('\n'));
  assert.ok(bad.errors.some((e) => e.includes('unknown property "colour"')));
  assert.ok(validate('config', { ...ok, 'x-team': { anything: 1 } }).valid, 'x- extensions are allowed');
});

test('loadConfig merges defaults and reports invalid YAML', () => {
  const r = loadConfig(reader({ '.seneed/config.yaml': 'schema_version: 1\nproject: { name: a, domain: mobile, technologies: [flutter] }\n' }));
  assert.equal(r.found, true);
  assert.equal(r.config.review.default_scope, 'local');
  assert.equal(r.config.api.allow_production_testing, false);
  const broken = loadConfig(reader({ '.seneed/config.yaml': 'project: [unclosed' }));
  assert.equal(broken.errors.length, 1);
  assert.equal(loadConfig(reader({})).found, false);
});

test('deepMerge: objects merge, arrays replace', () => {
  assert.deepEqual(deepMerge({ a: { b: 1, c: [1] } }, { a: { c: [2], d: 3 } }), { a: { b: 1, c: [2], d: 3 } });
});

test('standards precedence: proposed project standards are not applied', async () => {
  const registry = await loadRegistry();
  const proposed = `schema_version: 1\napproval: { status: proposed }\nnaming: { files: PascalCase }\n`;
  const s = loadStandards({ read: reader({ '.seneed/standards.yaml': proposed }), registry, technologies: ['flutter'], config: {} });
  assert.equal(s.projectStatus, 'proposed');
  assert.equal(s.forTechnology('flutter').naming.files, 'snake_case', 'pack default still applies');
  assert.ok(s.warnings.some((w) => w.includes('not approved')));
  const approved = proposed.replace('proposed', 'approved');
  const s2 = loadStandards({ read: reader({ '.seneed/standards.yaml': approved }), registry, technologies: ['flutter'], config: {} });
  assert.equal(s2.forTechnology('flutter').naming.files, 'PascalCase');
});

test('mandatory organization rules cannot be disabled by the project', async () => {
  const registry = await loadRegistry();
  const org = YAML.stringify({ schema_version: 1, rules: { 'FLUTTER-NAMING-001': { mandatory: true, severity: 'high' } } });
  const proj = YAML.stringify({
    schema_version: 1,
    approval: { status: 'approved' },
    rules: { 'FLUTTER-NAMING-001': { enabled: false }, 'FLUTTER-NAMING-004': { enabled: false } },
    exceptions: [
      { rule: 'FLUTTER-NAMING-001', paths: ['lib/legacy/**'], reason: 'legacy code' },
      { rule: 'FLUTTER-NAMING-001', paths: ['lib/vendor/**'], reason: 'vendored', approved_by: 'Architecture board' },
    ],
  });
  const s = loadStandards({ read: reader({ 'org.yaml': org, '.seneed/standards.yaml': proj }), registry, technologies: ['flutter'], config: { organization: { standards: 'org.yaml' } } });
  const r1 = s.resolveRule(registry.rules.get('FLUTTER-NAMING-001'));
  assert.equal(r1.enabled, true);
  assert.equal(r1.mandatory, true);
  assert.equal(r1.severity, 'high');
  assert.ok(r1.notes[0].includes('mandatory'));
  assert.equal(s.resolveRule(registry.rules.get('FLUTTER-NAMING-004')).enabled, false, 'non-mandatory rules can be disabled');
  const rule = registry.rules.get('FLUTTER-NAMING-001');
  assert.equal(s.exceptionFor(rule, 'lib/legacy/OldThing.dart', true), null, 'unapproved exception to a mandatory rule is ignored');
  assert.ok(s.exceptionFor(rule, 'lib/vendor/Thing.dart', true));
});

test('every bundled standards default and rule validates', async () => {
  const registry = await loadRegistry();
  assert.deepEqual(registry.errors, []);
  for (const r of registry.rules.values()) assert.ok(validate('rule', Object.fromEntries(Object.entries(r).filter(([k]) => !['origin', 'pack', 'domain', 'technology'].includes(k)))).valid, r.id);
});
