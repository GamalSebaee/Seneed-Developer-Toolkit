import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, cli, read, write, cleanup, FLUTTER_EXAMPLE } from '../helpers.mjs';

test('docs all: writes every document once, is idempotent, and plans AI sections', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    const r = cli(dir, ['docs', 'all']);
    assert.equal(r.code, 0, r.stdout + r.stderr);
    for (const f of ['docs/developer/setup.md', 'docs/developer/architecture.md', 'docs/onboarding/guide.md', 'docs/technical/integrations.md', 'docs/business/features.md', 'docs/features/orders.md', 'docs/features/customers.md']) {
      assert.ok(r.json.written.includes(f), `${f} in ${r.json.written.join(', ')}`);
    }
    const setup = read(dir, 'docs/developer/setup.md');
    assert.match(setup, /flutter pub get/);
    assert.match(setup, /--dart-define=API_BASE_URL/, 'compile-time configuration found in code is documented');
    assert.match(read(dir, 'docs/features/orders.md'), /order_remote_data_source\.dart/);
    assert.ok(r.json.pending_ai > 0);
    assert.ok(fs.existsSync(path.join(dir, r.json.plan)));

    const again = cli(dir, ['docs', 'all']);
    assert.equal(again.json.written.length, 0, 'second run changes nothing');
    assert.equal(again.json.unchanged.length, r.json.written.length);
  } finally {
    cleanup(dir);
  }
});

test('docs update keeps hand-edited sections and text outside markers; --force restores', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    cli(dir, ['docs', 'feature', 'orders']);
    const file = 'docs/features/orders.md';
    const original = read(dir, file);
    const edited = original.replace(/(<!-- seneed:begin components[^>]*-->\n## Components\n)/, '$1\nHand-written note about components.\n') + '\n## Team notes\n\nKept outside Seneed markers.\n';
    assert.notEqual(edited, original);
    write(dir, file, edited);

    const u = cli(dir, ['docs', 'update']);
    assert.equal(u.code, 0, u.stdout);
    const after = read(dir, file);
    assert.match(after, /Hand-written note about components\./, 'hand-edited section kept');
    assert.match(after, /Kept outside Seneed markers\./);
    assert.ok(u.json.preserved.some((p) => p.includes('components')), JSON.stringify(u.json.preserved));
    assert.ok(u.json.new_features.includes('customers'), 'features without docs are reported, not generated');

    cli(dir, ['docs', 'feature', 'orders', '--force']);
    const forced = read(dir, file);
    assert.doesNotMatch(forced, /Hand-written note about components\./);
    assert.match(forced, /Kept outside Seneed markers\./, '--force never removes text outside markers');
  } finally {
    cleanup(dir);
  }
});

test('docs-apply writes planned AI sections and rejects anything else', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    const r = cli(dir, ['docs', 'feature', 'orders']);
    const plan = JSON.parse(read(dir, r.json.plan));
    const target = plan.sections[0];
    write(dir, '.seneed/cache/docs/batch-1.json', JSON.stringify({
      sections: [
        { doc: target.doc, section: target.section, content: `## ${target.title}\n\n**Observed**: orders are loaded by \`lib/features/orders/data/datasources/order_remote_data_source.dart\` and listed in \`lib/missing_file.dart\`.` },
        { doc: target.doc, section: 'not-in-plan', content: '## Injected\n\nThis section was never planned.' },
      ],
    }));
    const a = cli(dir, ['docs-apply', '--plan', r.json.plan, '--input', '.seneed/cache/docs/batch-1.json']);
    assert.equal(a.code, 0, a.stdout + a.stderr);
    assert.deepEqual(a.json.written, [`${target.file}#${target.section}`]);
    assert.ok(a.json.rejected.some((x) => x.key.endsWith('#not-in-plan')));
    assert.ok(a.json.warnings.some((w) => w.includes('lib/missing_file.dart')), 'references to missing files are flagged');
    const doc = read(dir, target.file);
    assert.match(doc, /orders are loaded by/);
    assert.doesNotMatch(doc, /never planned/);
  } finally {
    cleanup(dir);
  }
});

test('docs: unknown feature and missing arguments are explicit errors', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    assert.notEqual(cli(dir, ['docs', 'feature']).code, 0);
    const r = cli(dir, ['docs', 'feature', 'payments']);
    assert.equal(r.code, 2, r.stdout);
    assert.match(r.json.message, /Unknown feature "payments"\. Known features: customers, orders/);
    assert.ok(!fs.existsSync(path.join(dir, 'docs/features/payments.md')));
  } finally {
    cleanup(dir);
  }
});
