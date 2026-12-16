import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, cli, read, write, cleanup, FLUTTER_EXAMPLE } from '../helpers.mjs';

const has = (dir, rel) => fs.existsSync(path.join(dir, rel));

test('a location in the request applies once; "always" makes it the default', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    const once = cli(dir, ['docs', 'feature', 'orders', '--output', 'design/mobile']);
    assert.deepEqual(once.json.written, ['design/mobile/features/orders.md']);
    assert.equal(has(dir, 'docs'), false, 'nothing in the default folder');
    assert.equal(cli(dir, ['config', 'get', 'output.docs']).json.value, 'docs');
    assert.ok(cli(dir, ['docs', 'feature', 'customers']).json.written.includes('docs/features/customers.md'));

    const always = cli(dir, ['docs', 'dev', '--output', 'documentation', '--save-default']);
    assert.equal(always.json.saved_default.value, 'documentation');
    assert.ok(has(dir, 'documentation/developer/setup.md'));
    assert.equal(cli(dir, ['config', 'get', 'output.docs']).json.value, 'documentation');
    const named = cli(dir, ['docs', 'feature', 'orders', '--output', 'design/orders-guide.md']);
    assert.deepEqual(named.json.written, ['design/orders-guide.md'], 'a single document may be named');
    assert.match(named.json.notes.join(), /design\/mobile\/features\/orders\.md still exists/);
  } finally {
    cleanup(dir);
  }
});

test('docs update follows a document to the place it was saved in', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    cli(dir, ['docs', 'feature', 'orders', '--output', 'design']);
    write(dir, 'lib/features/orders/presentation/widgets/order_badge.dart', "import 'package:flutter/material.dart';\n\nclass OrderBadge extends StatelessWidget {\n  const OrderBadge({super.key});\n\n  @override\n  Widget build(BuildContext context) => const SizedBox();\n}\n");
    const u = cli(dir, ['docs', 'update']);
    assert.deepEqual(u.json.written, ['design/features/orders.md'], u.stdout);
    assert.match(read(dir, 'design/features/orders.md'), /OrderBadge/);
    assert.deepEqual(cli(dir, ['docs', 'update']).json.unchanged, ['design/features/orders.md'], 'the place is still known after an update');
    const { sections } = JSON.parse(read(dir, u.json.plan));
    write(dir, 'sections.json', JSON.stringify({ sections: [{ doc: sections[0].doc, section: sections[0].section, content: 'Written by the documentation agent.' }] }));
    assert.deepEqual(cli(dir, ['docs-apply', '--plan', u.json.plan, '--input', 'sections.json']).json.written.map((x) => x.split('#')[0]), ['design/features/orders.md']);
  } finally {
    cleanup(dir);
  }
});

test("locations outside the project, reserved folders and the developer's files need a yes", () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  const outside = tempProject(null, { gitInit: false });
  try {
    cli(dir, ['init']);
    const no = cli(dir, ['api', 'openapi', '--output', outside]);
    assert.equal(no.code, 2);
    assert.equal(no.json.code, 'E_OUTSIDE');
    assert.deepEqual(fs.readdirSync(outside), []);
    const yes = cli(dir, ['api', 'openapi', '--output', outside, '--allow-outside']);
    assert.equal(yes.code, 0, yes.stdout);
    assert.deepEqual(fs.readdirSync(outside), ['openapi.json']);
    const doc = cli(dir, ['docs', 'feature', 'orders', '--output', outside, '--allow-outside']);
    assert.equal(doc.code, 0, doc.stdout);
    assert.ok(has(outside, 'features/orders.md'));
    assert.equal(cli(dir, ['api', 'openapi', '--output', outside, '--allow-outside', '--save-default']).code, 2, 'a default must be inside the project');
    for (const bad of ['.git/hooks', '.seneed', 'pubspec.yaml', 'spec/openapi.json']) assert.equal(cli(dir, ['api', 'openapi', '--output', bad]).code, 2, bad);

    write(dir, 'contracts/openapi.json', '{"mine":true}\n');
    const blocked = cli(dir, ['api', 'swagger', '--output', 'contracts']);
    assert.equal(blocked.json.code, 'E_EXISTS');
    assert.equal(read(dir, 'contracts/openapi.json'), '{"mine":true}\n');
    assert.deepEqual(fs.readdirSync(path.join(dir, 'contracts')), ['openapi.json'], 'nothing is half written');
    assert.equal(cli(dir, ['api', 'swagger', '--output', 'contracts', '--overwrite']).code, 0);
    assert.equal(cli(dir, ['api', 'swagger', '--output', 'contracts']).code, 0, 'its own files are replaced freely');
    write(dir, 'contracts/README.md', `${read(dir, 'contracts/README.md')}\nmy note\n`);
    assert.equal(cli(dir, ['api', 'swagger', '--output', 'contracts']).json.code, 'E_EXISTS', 'edited since');
  } finally {
    cleanup(dir);
    cleanup(outside);
  }
});

test('config: list, set and reset keep comments and explain mistakes', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    const file = '.seneed/config.yaml';
    assert.match(read(dir, file), /# Where Seneed saves the files it writes/);
    assert.match(read(dir, file), /ui: docs\/ui # \/seneed:ui/);
    write(dir, file, read(dir, file).replace('git:\n', 'git: # team decision\n'));
    const list = cli(dir, ['config', 'list']).json.settings;
    const severity = list.find((s) => s.key === 'review.minimum_severity');
    assert.deepEqual([severity.value, severity.default, severity.allowed.length], ['low', 'low', 5]);
    assert.ok(!list.some((s) => ['documentation.output', 'api.output'].includes(s.key)), 'old names are not offered');
    assert.equal(list.filter((s) => s.key.startsWith('output.') && s.description).length, 6);

    assert.equal(cli(dir, ['config', 'set', 'output.plans', './planning/features/']).json.value, 'planning/features');
    assert.deepEqual(cli(dir, ['config', 'set', 'review.ignore', '**/gen/**, tmp/**']).json.value, ['**/gen/**', 'tmp/**']);
    assert.equal(cli(dir, ['config', 'set', 'git.base_branch', '2024']).json.value, '2024', 'text settings stay text');
    assert.match(read(dir, file), /# team decision/);
    assert.equal(cli(dir, ['config', 'reset', 'output.plans']).json.value, 'docs/plans');
    assert.match(cli(dir, ['config', 'set', 'output.plan', 'x']).stdout + cli(dir, ['config', 'set', 'output.plan', 'x']).stderr, /Did you mean \\?"output.plans\\?"/);
    const before = read(dir, file);
    for (const bad of ['../x', '/etc', 'C:\\x', '~/x', '.git', 'a/../../b', ' ']) assert.equal(cli(dir, ['config', 'set', 'output.docs', bad]).code, 1, bad);
    assert.equal(cli(dir, ['config', 'set', 'output', 'x']).code, 1, 'a group is not a setting');
    assert.equal(read(dir, file), before, 'a refused value changes nothing');
    assert.equal(cli(dir, ['config', 'validate']).json.status, 'valid');
  } finally {
    cleanup(dir);
  }
});

test('a project configured before the output section keeps working, and moves to it on the first change', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    write(dir, '.seneed/config.yaml', 'schema_version: 1\nproject: { name: orders_app, domain: mobile, technologies: [flutter] }\n# our docs\ndocumentation:\n  output: handbook # agreed\n  format: markdown\napi:\n  output: handbook/api\n');
    assert.ok(cli(dir, ['docs', 'feature', 'orders']).json.written.includes('handbook/features/orders.md'));
    assert.equal(cli(dir, ['api', 'openapi']).json.file, 'handbook/api/openapi.json');
    assert.equal(cli(dir, ['config', 'set', 'api.output', 'contracts']).json.key, 'output.api');
    const text = read(dir, '.seneed/config.yaml');
    assert.match(text, /docs: handbook #/);
    assert.match(text, /api: contracts #/);
    assert.doesNotMatch(text, /^ {2}output:/m, 'the old keys are gone');
    assert.match(text, /# our docs/);
    assert.equal(cli(dir, ['config', 'validate']).json.status, 'valid');
    assert.equal(cli(dir, ['api', 'openapi']).json.file, 'contracts/openapi.json');
  } finally {
    cleanup(dir);
  }
});
