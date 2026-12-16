// Basic mode (no Node.js) is followed by an AI agent, so these tests cannot judge its results. They pin
// what it shares with the engine: file formats, rule ids, secret patterns, document names and paths.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempProject, cli, read, write, commitAll, cleanup, FLUTTER_EXAMPLE, PLUGIN_ROOT } from '../helpers.mjs';
import { validate } from '../../plugins/seneed/core/validation/schemas.mjs';
import { loadRegistry } from '../../plugins/seneed/core/registry/registry.mjs';
import { SECRET_PATTERNS, SENSITIVE_FILE_GLOBS } from '../../plugins/seneed/core/utilities/redact.mjs';
import { YAML } from '../../plugins/seneed/scripts/vendor/deps.mjs';

const basic = (name) => fs.readFileSync(path.join(PLUGIN_ROOT, 'modules', 'basic', `${name}.md`), 'utf8').replace(/\r\n/g, '\n');
const block = (text, heading, lang) => {
  const i = text.indexOf(heading);
  assert.ok(i >= 0, heading);
  return text.slice(i).match(new RegExp(`\`\`\`${lang}\\n([\\s\\S]*?)\`\`\``))[1];
};
const TEMPLATES = { gitignore: () => block(basic('init'), '`.seneed/.gitignore`:', 'gitignore'), config: () => block(basic('init'), '`.seneed/config.yaml` (', 'yaml'), standards: () => block(basic('init'), '`.seneed/standards.yaml` (', 'yaml') };

test('basic mode: every skill falls back to it, and every path it names exists', () => {
  for (const s of fs.readdirSync(path.join(PLUGIN_ROOT, 'skills'))) {
    assert.match(fs.readFileSync(path.join(PLUGIN_ROOT, 'skills', s, 'SKILL.md'), 'utf8'), /modules\/basic\/mode\.md/, s);
  }
  for (const f of ['mode', 'init', 'review', 'docs']) {
    for (const m of basic(f).matchAll(/\$PLUGIN\/([\w./<>-]+)/g)) {
      for (const tech of ['flutter', 'android', 'ios']) {
        const p = m[1].replaceAll('<technology>', tech).replace(/[./]+$/, '');
        assert.ok(fs.existsSync(path.join(PLUGIN_ROOT, p)), `${f}.md: ${p}`);
      }
    }
  }
  for (const a of basic('review').matchAll(/`([\w<>-]+(?:reviewer|analyzer)\.md)`/g)) {
    assert.ok(fs.existsSync(path.join(PLUGIN_ROOT, 'agents', a[1].replace('<technology>', 'flutter'))), a[1]);
  }
});

test('basic mode: a project it initializes works in full mode', () => {
  assert.deepEqual(validate('config', YAML.parse(TEMPLATES.config())).errors, []);
  assert.deepEqual(validate('standards', YAML.parse(TEMPLATES.standards())).errors, []);
  const approval = YAML.parse(block(basic('init'), '## Approving standards', 'yaml'));
  const approved = { ...YAML.parse(TEMPLATES.standards()), ...approval };
  assert.deepEqual(validate('standards', approved).errors, []);

  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    const ref = tempProject(FLUTTER_EXAMPLE);
    cli(ref, ['init']);
    assert.equal(TEMPLATES.gitignore(), read(ref, '.seneed/.gitignore').replace(/\r\n/g, '\n'));
    cleanup(ref);

    write(dir, '.seneed/.gitignore', TEMPLATES.gitignore());
    write(dir, '.seneed/config.yaml', TEMPLATES.config());
    write(dir, '.seneed/standards.yaml', YAML.stringify(approved));
    write(dir, '.seneed/cache/basic-mode', '2026-01-31\n');
    assert.equal(cli(dir, ['config', 'validate']).json.status, 'valid');
    write(dir, 'lib/features/orders/presentation/pages/order_history_screen.dart', "import 'package:flutter/material.dart';\nimport '../../data/datasources/order_remote_data_source.dart';\n\nclass OrderHistoryScreen extends StatelessWidget {\n  const OrderHistoryScreen({super.key});\n  @override\n  Widget build(BuildContext context) => const SizedBox();\n}\n");
    const found = cli(dir, ['review', '--deterministic-only']).json.findings.map((f) => f.rule);
    for (const r of ['FLUTTER-NAMING-002', 'FLUTTER-NAMING-003', 'FLUTTER-ARCH-001']) assert.ok(found.includes(r), `${r} in ${found}`);
  } finally {
    cleanup(dir);
  }
});

test('basic mode: rule ids and secret patterns match the engine', async () => {
  const reg = await loadRegistry();
  const text = basic('review');
  for (const m of text.matchAll(/\b(?:COMMON|FLUTTER|ANDROID|IOS|MOBILE)-[A-Z][A-Z0-9]*-\d{3}\b/g)) assert.ok(reg.rules.has(m[0]), m[0]);
  const named = new Set([...text.matchAll(/[A-Z][A-Z0-9]*-\d{3}\b/g)].map((m) => m[0]));
  const toolChecked = new Set(['FORMAT-001', 'ANALYZE-001', 'STANDARDS-001']);
  for (const r of reg.rules.values()) {
    if (r.enforcement !== 'deterministic' || !/^(COMMON|FLUTTER)-/.test(r.id)) continue;
    const short = r.id.replace(/^[A-Z]+-/, '');
    assert.ok(toolChecked.has(short) || named.has(short), `${r.id} has no basic-mode check`);
  }

  const patterns = [...text.split('**Secrets**')[1].split('**Sensitive files**')[0].matchAll(/`([^`]+)`/g)]
    .map((m) => m[1])
    .filter((p) => /[[(]|KEY/.test(p) && !/^\(`|\.\.\./.test(p) && p !== 'COMMON-SEC-001')
    .map((p) => (p.startsWith('(?i)') ? new RegExp(p.slice(4), 'i') : new RegExp(p)));
  const a = (n) => 'a1B2'.repeat(20).slice(0, n);
  const samples = {
    'aws-access-key': `AKIA${'ABCD1234'.repeat(2)}`,
    'github-token': `ghp_${a(36)}`,
    'github-fine-grained': `github_pat_${a(60)}`,
    'google-api-key': `AIza${a(35)}`,
    'slack-token': `xoxb-${a(12)}`,
    'stripe-secret': `sk_live_${a(24)}`,
    'private-key': `-----BEGIN RSA ${'PRIVATE KEY'}-----`,
    jwt: `eyJ${a(12)}.eyJ${a(12)}.${a(12)}`,
    'bearer-token': `Bearer ${a(24)}`,
    'assigned-secret': `api_key: '${a(12)}'`,
  };
  for (const p of SECRET_PATTERNS) {
    const s = samples[p.id];
    assert.ok(s, `add a sample for ${p.id}`);
    assert.match(s, new RegExp(p.re.source, p.re.flags.replace('g', '')), `sample for ${p.id}`);
    assert.ok(patterns.some((re) => re.test(s)), `basic mode does not search for ${p.id}`);
  }
  for (const g of SENSITIVE_FILE_GLOBS) assert.ok(text.includes(`\`${g.replace('**/', '')}\``), g);
});

test('basic mode: the single file for other agents is current and self-contained', () => {
  const r = spawnSync(process.execPath, [path.join(PLUGIN_ROOT, 'scripts/build-basic.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const text = basic('SENEED-BASIC');
  assert.ok(!/\$PLUGIN|modules\/basic|packs\//.test(text), 'no reference to plugin files');
  for (const m of text.matchAll(/"((?:Part|Appendix): [\w ]+)"/g)) assert.ok(text.includes(`\n## ${m[1]}\n`), `missing section ${m[1]}`);
  for (const t of ['Before the first command', 'Approving standards', 'Rules for everything']) assert.match(text, new RegExp(`^##+ ${t}$`, 'm'));
  assert.equal(block(text, '`.seneed/standards.yaml` (', 'yaml'), TEMPLATES.standards());
});

test('basic mode: upgrading another agent from the single file to the full version', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    const own = block(basic('SENEED-BASIC'), '**3. Connect this project.**', 'markdown');
    write(dir, 'AGENTS.md', `# Team rules\n\nUse tabs.\n\n${own}`);
    const s = cli(dir, ['setup', 'basic', 'codex']);
    assert.equal(s.code, 0, s.stdout);
    const agents = read(dir, 'AGENTS.md');
    assert.match(agents, /^# Team rules\n\nUse tabs\./);
    assert.equal(agents.match(/seneed:begin agents/g).length, 1, 'the basic section is replaced, not repeated');
    assert.match(agents, /seneed_review/);
    assert.match(agents, /Node\.js is not installed: follow `\.seneed\/SENEED-BASIC\.md`/);
    assert.equal(read(dir, '.seneed/SENEED-BASIC.md'), basic('SENEED-BASIC'));
    assert.ok(cli(dir, ['setup', 'basic']).json.unchanged.includes('.seneed/SENEED-BASIC.md'));
    assert.equal(cli(dir, ['init']).json.status, 'completed', 'init works when only the basic file exists');
    assert.ok(!cli(dir, ['setup']).json.agents.includes('basic'), 'opt-in');
  } finally {
    cleanup(dir);
  }
});

test('generated Swagger explorer passes the review that a commit hook runs', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    commitAll(dir, 'seneed');
    assert.equal(cli(dir, ['api', 'swagger']).code, 0);
    const r = cli(dir, ['review', '--deterministic-only', '--fail-on', 'low']);
    assert.ok(fs.existsSync(path.join(dir, 'docs/api/assets/swagger-ui-bundle.js')));
    assert.deepEqual(r.json.findings.filter((f) => f.location?.startsWith('docs/api/')), []);
    assert.equal(r.code, 0);
  } finally {
    cleanup(dir);
  }
});

test('basic mode: document names match, and full mode never overwrites its documents', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    cli(dir, ['init']);
    const comment = block(basic('docs'), '## Writing a new document', 'markdown').trim();
    const mine = `${comment}\n\n> Basic mode\n\n# Setup\n\nEdited by a person.\n`;
    write(dir, 'docs/developer/setup.md', mine);
    const r = cli(dir, ['docs', 'all']);
    assert.equal(r.code, 0, r.stdout);
    assert.equal(read(dir, 'docs/developer/setup.md'), mine);
    assert.ok(r.json.skipped.some((s) => s.file === 'docs/developer/setup.md'));
    for (const f of [...r.json.written].map((x) => x.split('#')[0])) {
      const [, folder, name] = f.split('/');
      const row = basic('docs').split('\n').find((l) => l.startsWith('|') && l.includes(`\`${folder}/`));
      assert.ok(row, `no row for ${folder}`);
      if (!/^(features|workflows)$/.test(folder) && name !== 'workflows') assert.ok(row.includes(name), f);
    }
  } finally {
    cleanup(dir);
  }
});
