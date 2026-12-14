import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, cli, read, write, cleanup, FLUTTER_EXAMPLE, FIXTURES } from '../helpers.mjs';
import { validate } from '../../plugins/seneed/core/validation/schemas.mjs';
import { YAML } from '../../plugins/seneed/scripts/vendor/deps.mjs';

test('init on a Flutter app: embedded native hosts, detected vs inferred, valid config', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    const r = cli(dir, ['init']);
    assert.equal(r.code, 0, r.stdout);
    const comps = r.json.proposed_config.project.components;
    assert.deepEqual(comps.find((c) => c.technology === 'flutter'), { technology: 'flutter', root: '.', role: 'application' });
    assert.equal(comps.find((c) => c.technology === 'android').role, 'embedded_host', 'android/ is a host of the Flutter app, not a separate app');
    assert.equal(comps.find((c) => c.technology === 'ios').role, 'embedded_host');
    assert.equal(r.json.proposed_config.project.technologies[0], 'flutter', 'primary technology first');
    assert.equal(r.json.proposed_config.technology_config.flutter.state_management, 'bloc');
    assert.equal(r.json.proposed_config.architecture.pattern, 'clean_architecture');

    const config = YAML.parse(read(dir, '.seneed/config.yaml'));
    assert.ok(validate('config', config).valid);
    const standards = YAML.parse(read(dir, '.seneed/standards.yaml'));
    assert.ok(validate('standards', standards).valid);
    assert.equal(standards.approval.status, 'proposed', 'inferred standards are never auto-approved');
    const fl = standards.technologies.flutter;
    assert.equal(fl.naming.suffixes.screen, '_page.dart');
    assert.ok(fl.naming.forbidden_suffixes.includes('_screen.dart'));
    assert.equal(standards.provenance['technologies.flutter.naming.suffixes.screen'], 'detected');
    assert.equal(standards.provenance['technologies.flutter.architecture.forbidden_dependencies'], 'inferred');
    assert.ok(r.json.facts.unknown.some((u) => u.includes('Business rules')));

    for (const f of ['context/business.md', 'context/project.md', '.gitignore', 'index/project.json', 'index/features.json']) assert.ok(fs.existsSync(path.join(dir, '.seneed', f)), f);
    const features = JSON.parse(read(dir, '.seneed/index/features.json')).features.map((f) => f.id).sort();
    assert.deepEqual(features, ['customers', 'orders']);
  } finally {
    cleanup(dir);
  }
});

test('init never overwrites existing configuration without --force', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    write(dir, '.seneed/standards.yaml', read(dir, '.seneed/standards.yaml').replace('_page.dart', '_view.dart'));
    write(dir, '.seneed/context/business.md', '# Business\n\nManually maintained.\n');
    const before = read(dir, '.seneed/standards.yaml');
    const r = cli(dir, ['init']);
    assert.equal(r.code, 0);
    assert.equal(read(dir, '.seneed/standards.yaml'), before);
    assert.equal(read(dir, '.seneed/context/business.md'), '# Business\n\nManually maintained.\n');
    assert.ok(r.json.proposed_files.includes('.seneed/cache/init/standards.proposed.yaml'));
    const forced = cli(dir, ['init', '--force']);
    assert.ok(forced.json.written.some((w) => w.startsWith('.seneed/standards.yaml (previous version backed up')));
    assert.equal(read(dir, '.seneed/context/business.md'), '# Business\n\nManually maintained.\n', 'business docs are never overwritten, even with --force');
  } finally {
    cleanup(dir);
  }
});

test('detection: native Android, native iOS, Flutter workspace monorepo', () => {
  const a = tempProject(path.join(FIXTURES, 'android_app'));
  const i = tempProject(path.join(FIXTURES, 'ios_app'));
  const m = tempProject(path.join(FIXTURES, 'flutter_monorepo'));
  try {
    const ra = cli(a, ['init', '--dry-run']).json;
    assert.deepEqual(ra.project.technologies, ['android']);
    assert.equal(ra.proposed_config.architecture.pattern, 'clean_architecture');
    assert.ok(fs.existsSync(path.join(a, '.seneed')) === false, 'dry run writes nothing');
    const ri = cli(i, ['init', '--dry-run']).json;
    assert.deepEqual(ri.project.technologies, ['ios']);
    const rm = cli(m, ['init', '--dry-run']).json;
    const roots = rm.proposed_config.project.components.map((c) => `${c.technology}@${c.root}:${c.role}`).sort();
    assert.ok(roots.includes('flutter@apps/customer_app:application'), roots.join(','));
    assert.ok(roots.includes('flutter@packages/core_ui:package'), roots.join(','));
  } finally {
    [a, i, m].forEach(cleanup);
  }
});

test('init in a folder with no supported technology is skipped with guidance', () => {
  const dir = tempProject(null);
  try {
    write(dir, 'notes.txt', 'hello');
    const r = cli(dir, ['init']);
    assert.equal(r.code, 0);
    assert.equal(r.json.status, 'skipped');
    assert.match(r.json.message, /Supported: Flutter, Android, iOS|Supported:/);
  } finally {
    cleanup(dir);
  }
});

test('sync: fresh, incremental after an edit, full after a config change', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    const fresh = cli(dir, ['sync']);
    assert.ok(['none', 'incremental'].includes(fresh.json.summary.mode), JSON.stringify(fresh.json.summary));
    write(dir, 'lib/features/orders/presentation/widgets/order_badge.dart', 'class OrderBadge {}\n');
    const inc = cli(dir, ['sync']);
    assert.equal(inc.json.summary.mode, 'incremental', JSON.stringify(inc.json));
    assert.ok(inc.json.summary.changed_files.includes('lib/features/orders/presentation/widgets/order_badge.dart'));
    assert.deepEqual(inc.json.summary.affected_features, ['orders']);
    cli(dir, ['config', 'set', 'review.minimum_severity', 'medium']);
    const full = cli(dir, ['sync']);
    assert.equal(full.json.summary.mode, 'full');
    const idx = JSON.parse(read(dir, '.seneed/index/project.json'));
    assert.ok(idx.metadata.source_commit && idx.metadata.toolkit_version && idx.metadata.adapter_versions.flutter);
  } finally {
    cleanup(dir);
  }
});

test('config: validate, get, set refuses invalid values, approve records who', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    assert.equal(cli(dir, ['config', 'validate']).json.status, 'valid');
    assert.equal(cli(dir, ['config', 'get', 'git.base_branch']).json.value, 'develop');
    const bad = cli(dir, ['config', 'set', 'review.minimum_severity', 'urgent']);
    assert.notEqual(bad.code, 0);
    assert.match(bad.json.message, /invalid configuration/);
    assert.equal(cli(dir, ['config', 'set', 'git.base_branch', 'main']).code, 0);
    assert.match(read(dir, '.seneed/config.yaml'), /base_branch: main/);
    const ap = cli(dir, ['config', 'approve', '--by', 'Jane Lead']);
    assert.equal(ap.json.approved_by, 'Jane Lead');
    assert.equal(YAML.parse(read(dir, '.seneed/standards.yaml')).approval.status, 'approved');
  } finally {
    cleanup(dir);
  }
});

test('help reflects registered packs, including external ones', () => {
  const dir = tempProject(null, { gitInit: false });
  try {
    const plain = cli(dir, ['help']).json;
    assert.ok(plain.registry.packs.some((p) => p.id === 'mobile'));
    const ext = cli(dir, ['help'], { env: { SENEED_PACK_PATHS: path.resolve(FIXTURES, '..', '..', 'examples', 'custom-pack', 'docs-site') } }).json;
    assert.ok(ext.registry.packs.some((p) => p.id === 'docs-site' && p.external));
  } finally {
    cleanup(dir);
  }
});
