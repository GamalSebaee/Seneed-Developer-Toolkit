import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { tempProject, cli, read, write, commitAll, initApproved, cleanup, FLUTTER_EXAMPLE, PLUGIN_ROOT } from '../helpers.mjs';
import { setupAgents, isGlobalInstall } from '../../plugins/seneed/modules/integrations/setup.mjs';

const SERVER = path.join(PLUGIN_ROOT, 'mcp', 'server.mjs');

/** Starts the MCP server and returns { rpc, notify, close }. */
function startServer(env = {}) {
  const p = spawn(process.execPath, [SERVER], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...env } });
  let buf = '';
  let id = 0;
  const waits = new Map();
  let errors = '';
  p.stderr.on('data', (d) => (errors += d));
  // A server that stops must fail the test, not leave it waiting.
  p.on('exit', (code) => waits.forEach((w) => w({ error: { message: `server stopped (${code}): ${errors}` } })));
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const m = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waits.get(m.id)?.(m);
      waits.delete(m.id);
    }
  });
  const rpc = (method, params) =>
    new Promise((resolve) => {
      const n = ++id;
      waits.set(n, resolve);
      p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: n, method, params }) + '\n');
    });
  const notify = (method, params) => p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  const close = () => new Promise((r) => (p.on('close', r), p.stdin.end()));
  return { rpc, notify, close };
}

const call = async (s, name, args) => {
  const r = (await s.rpc('tools/call', { name, arguments: args })).result;
  return { isError: r.isError, json: (() => { try { return JSON.parse(r.content[0].text); } catch { return null; } })(), text: r.content.map((c) => c.text).join('\n') };
};

test('mcp: handshake, tools, prompts and protocol errors', async () => {
  const s = startServer();
  try {
    const init = await s.rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
    assert.equal(init.result.protocolVersion, '2025-03-26', 'negotiates the client version when supported');
    assert.equal(init.result.serverInfo.name, 'seneed');
    assert.ok(init.result.capabilities.tools && init.result.capabilities.prompts);
    s.notify('notifications/initialized');
    const tools = (await s.rpc('tools/list')).result.tools.map((t) => t.name);
    for (const t of ['seneed_init', 'seneed_review', 'seneed_review_submit', 'seneed_docs', 'seneed_docs_apply', 'seneed_api', 'seneed_instructions', 'seneed_config', 'seneed_ui', 'seneed_plan', 'seneed_test', 'seneed_upgrade', 'seneed_release']) assert.ok(tools.includes(t), t);
    const prompts = (await s.rpc('prompts/list')).result.prompts.map((p) => p.name);
    assert.deepEqual(prompts.sort(), ['seneed-api', 'seneed-docs', 'seneed-init', 'seneed-plan', 'seneed-release', 'seneed-review', 'seneed-test', 'seneed-ui', 'seneed-upgrade']);
    const p = (await s.rpc('prompts/get', { name: 'seneed-review', arguments: { args: 'pr 12 security' } })).result;
    assert.match(p.messages[0].content.text, /pr 12 security/);
    assert.equal((await s.rpc('unknown/method')).error.code, -32601);
    assert.ok((await call(s, 'no_such_tool', {})).isError);
    const ins = await call(s, 'seneed_instructions', { name: 'flutter-reviewer' });
    assert.match(ins.text, /Output contract/i, 'pack role instructions include the shared output contract');
    assert.doesNotMatch(ins.text, /\{\{SENEED_REVIEW_CONTRACT\}\}|^---/);
    assert.match((await call(s, 'seneed_instructions', { name: 'review-workflow' })).text, /seneed_review_submit/);
    assert.ok((await call(s, 'seneed_instructions', { name: 'nope' })).isError);
  } finally {
    await s.close();
  }
});

test('mcp: missing tests, upgrade plans, release checks and review targets', async () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  const s = startServer();
  try {
    const run = (name, args) => call(s, name, { project_root: dir, ...args });
    assert.ok((await run('seneed_test', { operation: 'feature', feature: 'orders' })).json.summary.checked > 0);
    const plan = await run('seneed_upgrade', { operation: 'plan', target: 'flutter', version: '3.50', tasks: { tasks: [{ id: 'dio', title: 'Update dio', description: 'Source: https://pub.dev/packages/dio', files: [{ path: 'pubspec.yaml', action: 'modify' }], done_when: ['It builds'] }] } });
    assert.ok(plan.json.tasks.some((t) => t.id === 'dio'), plan.text);
    assert.equal((await run('seneed_release', { operation: 'check' })).json.status, 'completed');
    for (const name of ['test-workflow', 'upgrade-workflow', 'design-workflow', 'node-reviewer']) assert.ok(!(await run('seneed_instructions', { name })).isError, name);
    write(dir, 'lib/x.dart', 'class X {}\n');
    commitAll(dir);
    const last = await run('seneed_review', { scope: 'last', target: '1', deterministic_only: true });
    assert.equal(last.json.scope, 'compare', last.text);
    const compare = { scope: 'compare', target: 'HEAD~1', against: 'HEAD', filters: ['style'], deterministic_only: true };
    if (!process.env.CI) {
      const again = await run('seneed_review', compare);
      assert.deepEqual([again.isError, again.json.kind], [false, 'existing_report'], 'the second review of a day asks');
    }
    const pair = await run('seneed_review', { ...compare, existing_report: 'new_version' });
    assert.deepEqual(pair.json.scope_details, { from: 'HEAD~1', to: 'HEAD' });
    const branch = await run('seneed_review', { scope: 'branch', target: 'HEAD', against: 'HEAD~1', deterministic_only: true, existing_report: 'replace' });
    assert.deepEqual(branch.json.scope_details, { base_branch: 'HEAD~1', branch: 'HEAD' });
  } finally {
    await s.close();
    cleanup(dir);
  }
});

test('mcp: API and docs tools run against project_root, errors are tool errors', async () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  const s = startServer({ SENEED_PROJECT_ROOT: '${workspaceFolder}' });
  try {
    await s.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
    assert.equal((await call(s, 'seneed_init', { project_root: dir })).json.status, 'completed');
    const scan = await call(s, 'seneed_api', { project_root: dir, operation: 'scan' });
    assert.equal(scan.isError, false, scan.text);
    assert.equal(scan.json.endpoints.length, 5);
    const imp = await call(s, 'seneed_api', { project_root: dir, operation: 'import', file: 'missing.json' });
    assert.equal(imp.isError, true);
    assert.match(imp.text, /--as/);
    const docs = await call(s, 'seneed_docs', { project_root: dir, operation: 'feature', feature: 'orders' });
    assert.equal(docs.isError, false, docs.text);
    assert.match(docs.text, /NEXT: .*docs-workflow/);
    const plan = JSON.parse(read(dir, docs.json.plan));
    const sec = plan.sections[0];
    const applied = await call(s, 'seneed_docs_apply', { project_root: dir, plan: docs.json.plan, sections: [{ doc: sec.doc, section: sec.section, content: `## ${sec.title}\n\n**Observed**: written through MCP, see \`lib/main.dart\`.` }] });
    assert.deepEqual(applied.json.written, [`${sec.file}#${sec.section}`]);
    assert.match(read(dir, sec.file), /written through MCP/);
    assert.ok((await call(s, 'seneed_api', { project_root: path.join(dir, 'nope'), operation: 'scan' })).isError, 'bad project_root');
  } finally {
    await s.close();
    cleanup(dir);
  }
});

test('mcp: UI and feature planning, with a location in the request', async () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  const s = startServer();
  const plan = (args) => call(s, 'seneed_plan', { project_root: dir, ...args });
  try {
    const ui = await call(s, 'seneed_ui', { project_root: dir, operation: 'report', save_to: 'design/mobile' });
    assert.equal(ui.isError, false, ui.text);
    assert.ok(ui.json.files.includes('design/mobile/index.html'));
    assert.equal((await call(s, 'seneed_ui', { project_root: dir, operation: 'screen', screen: 'OrderListPage' })).json.screens[0].feature, 'orders');

    assert.equal((await plan({ operation: 'new', feature: '--cancel order' })).isError, true, 'a name cannot act as an option');
    assert.match((await plan({ operation: 'new', feature: 'cancel order' })).text, /NEXT: .*plan-workflow/);
    assert.equal((await plan({ operation: 'update', feature: 'cancel-order', details: { topics: { nope: { status: 'open' } } } })).isError, true);
    const up = await plan({ operation: 'update', feature: 'cancel-order', details: { topics: { goal: { status: 'answered', items: [{ text: 'Cancel', source: 'user' }] } } } });
    assert.equal(up.json.open.length, 11, up.text);
    assert.equal((await plan({ operation: 'approve', feature: 'cancel-order', approved_by: 'Lead' })).isError, true, 'a draft cannot be approved');
    assert.match((await call(s, 'seneed_instructions', { name: 'plan-workflow' })).text, /Only the developer approves/);
  } finally {
    await s.close();
    cleanup(dir);
  }
});

test('mcp: review AI phase from any agent: pending, instructions, submit, validation', async () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  const s = startServer({ CI: '' });
  try {
    initApproved(dir);
    write(dir, 'lib/features/orders/presentation/widgets/order_badge.dart', "import 'package:flutter/material.dart';\n\nclass OrderBadge extends StatelessWidget {\n  const OrderBadge({super.key, required this.count});\n  final int count;\n\n  @override\n  Widget build(BuildContext context) => Text('$count orders');\n}\n");
    await s.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
    const asked = await call(s, 'seneed_review', { project_root: dir });
    assert.equal(asked.json?.kind, 'team_rules', asked.text);
    assert.match(asked.text, /NEXT: .*team-rules-workflow/);
    const r = await call(s, 'seneed_review', { project_root: dir, rules: 'none' });
    assert.equal(r.isError, false, r.text);
    assert.equal(r.json.ai_review.status, 'pending');
    assert.match(r.text, /NEXT: .*review-workflow.*seneed_review_submit/s);
    const f = (over) => ({ kind: 'risk', category: 'maintainability', severity: 'low', confidence: 'medium', title: 'Hard-coded text', description: 'Not localized.', file: 'lib/features/orders/presentation/widgets/order_badge.dart', line: 8, end_line: 8, evidence: "Widget build(BuildContext context) => Text('$count orders');", expected: 'Localized', actual: 'Literal', impact: 'Untranslated UI', rule_id: null, references: [], suggested_fix: 'Use localizations.', introduced_by_change: true, ...over });
    const submit = await call(s, 'seneed_review_submit', {
      project_root: dir,
      review_id: r.json.review_id,
      results: [
        { agent: 'architecture-reviewer', status: 'completed', notes: [], findings: [f({})] },
        { agent: 'security-reviewer', status: 'completed', notes: [], findings: [f({ kind: 'defect', category: 'security', severity: 'high', title: 'Token logged', evidence: 'print(authToken);', line: 3, end_line: 3 })] },
      ],
    });
    assert.equal(submit.isError, false, submit.text);
    const report = JSON.parse(read(dir, r.json.reports.json));
    assert.ok(report.findings.some((x) => x.title === 'Hard-coded text'), 'finding with real evidence merged');
    assert.ok(!report.findings.some((x) => x.title === 'Token logged'), 'fabricated evidence rejected');
    assert.equal(fs.readdirSync(path.join(dir, '.seneed/cache/reviews', r.json.review_id)).filter((x) => x.endsWith('.json') && x !== 'context.json').length, 2);
    const again = await call(s, 'seneed_review_submit', { project_root: dir, review_id: r.json.review_id, results: [{ agent: 'code-reviewer', status: 'completed', notes: [], findings: [f({ severity: 'high', title: 'Count can be negative', evidence: 'final int count;', line: 5, end_line: 5 })] }] });
    assert.match(again.text, /NEXT: 1 important or uncertain finding/);
    const id = JSON.parse(read(dir, r.json.reports.json)).findings.find((x) => x.title === 'Count can be negative').id;
    const checked = await call(s, 'seneed_review_submit', { project_root: dir, review_id: r.json.review_id, checks: [{ id, verdict: 'change', severity: 'low' }] });
    assert.equal(checked.isError, false, checked.text);
    assert.equal(JSON.parse(read(dir, r.json.reports.json)).findings.find((x) => x.title === 'Count can be negative').severity, 'low');
    assert.ok((await call(s, 'seneed_review_submit', { project_root: dir, review_id: r.json.review_id })).isError, 'results or checks are needed');
    const ruled = await call(s, 'seneed_review', { project_root: dir, rules_text: 'no fixed texts', save_rules: true, existing_report: 'new_version' });
    assert.deepEqual(ruled.json.team_rules.rules.map((x) => [x.id, x.title]), [['TEAM-001', 'no fixed texts']], ruled.text);
    assert.match(read(dir, '.seneed/context/review-rules.md'), /TEAM-001: no fixed texts/);
    assert.match((await call(s, 'seneed_instructions', { name: 'team-rules-workflow' })).text, /Only this review/);
    assert.ok((await call(s, 'seneed_review_submit', { project_root: dir, review_id: '../escape', results: [] })).isError, 'review ids cannot escape .seneed');
  } finally {
    await s.close();
    cleanup(dir);
  }
});

test('setup: writes agent files, merges existing configs, keeps user content, is idempotent', () => {
  const dir = tempProject(null);
  try {
    write(dir, 'AGENTS.md', '# Team rules\n\nUse tabs.\n');
    write(dir, '.cursor/mcp.json', JSON.stringify({ mcpServers: { other: { command: 'x' } } }));
    write(dir, '.vscode/mcp.json', '{\n  // comment\n  "servers": {}\n}\n');
    write(dir, '.cursor/commands/seneed-review.md', 'my own command\n');
    const r = cli(dir, ['setup']);
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.deepEqual(r.json.agents, ['cursor', 'copilot', 'gemini', 'windsurf', 'codex']);
    const agents = read(dir, 'AGENTS.md');
    assert.match(agents, /^# Team rules\n\nUse tabs\./, 'existing AGENTS.md content kept');
    assert.match(agents, /seneed_review/);
    const cursor = JSON.parse(read(dir, '.cursor/mcp.json'));
    assert.deepEqual(Object.keys(cursor.mcpServers), ['other', 'seneed']);
    const npxArgs = ['-y', '--package=github:GamalSebaee/Seneed-Developer-Toolkit', 'seneed-mcp'];
    assert.equal(r.json.launcher.kind, 'npx', 'a clone defaults to npx');
    assert.deepEqual(cursor.mcpServers.seneed, { ...(process.platform === 'win32' ? { command: 'cmd', args: ['/c', 'npx', ...npxArgs] } : { command: 'npx', args: npxArgs }), env: { SENEED_PROJECT_ROOT: '${workspaceFolder}' } });
    assert.equal(read(dir, '.vscode/mcp.json'), '{\n  // comment\n  "servers": {}\n}\n', 'JSON with comments is never rewritten');
    assert.ok(r.json.manual.some((m) => m.agent === 'copilot' && m.snippet.includes('seneed-mcp')));
    assert.ok(r.json.manual.some((m) => m.agent === 'codex' && m.snippet.startsWith('codex mcp add seneed --')));
    assert.equal(read(dir, '.cursor/commands/seneed-review.md'), 'my own command\n', 'files Seneed did not write are kept');
    assert.ok(r.json.skipped.some((x) => x.file === '.cursor/commands/seneed-review.md'));
    for (const f of ['.cursor/commands/seneed-docs.md', '.github/prompts/seneed-api.prompt.md', '.gemini/commands/seneed/review.toml', '.gemini/settings.json', '.windsurf/workflows/seneed-review.md']) assert.ok(fs.existsSync(path.join(dir, f)), f);
    assert.match(read(dir, '.gemini/commands/seneed/review.toml'), /\{\{args\}\}/);
    assert.match(read(dir, '.github/prompts/seneed-review.prompt.md'), /^---\nmode: agent\n/);
    assert.match(read(dir, 'GEMINI.md'), /@\.\/AGENTS\.md/);
    assert.ok(!fs.existsSync(path.join(dir, '.mcp.json')), 'claude is opt-in (the plugin is the main Claude Code integration)');

    const again = cli(dir, ['setup']);
    assert.equal(again.json.written.length, 0, 'second run changes nothing');
    assert.equal(read(dir, 'AGENTS.md').match(/seneed:begin agents/g).length, 1);

    const local = cli(dir, ['setup', 'claude', '--launcher', 'local', '--dry-run']);
    assert.equal(local.json.launcher.command, 'node');
    assert.ok(local.json.written.includes('.mcp.json'));
    assert.ok(!fs.existsSync(path.join(dir, '.mcp.json')), 'dry run writes nothing');
    assert.equal(cli(dir, ['setup', 'emacs']).code, 1);
  } finally {
    cleanup(dir);
  }
});

test('setup: the generated MCP configuration starts a working server (local launcher)', async () => {
  const dir = tempProject(null);
  try {
    cli(dir, ['setup', 'cursor', '--launcher', 'local']);
    const entry = JSON.parse(read(dir, '.cursor/mcp.json')).mcpServers.seneed;
    const p = spawn(entry.command === 'node' ? process.execPath : entry.command, entry.args, { stdio: ['pipe', 'pipe', 'pipe'], cwd: dir });
    const out = await new Promise((resolve) => {
      let buf = '';
      p.stdout.on('data', (d) => {
        buf += d;
        if (buf.includes('\n')) resolve(JSON.parse(buf.split('\n')[0]));
      });
      p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }) + '\n');
    });
    p.stdin.end();
    assert.equal(out.result.serverInfo.name, 'seneed');
  } finally {
    cleanup(dir);
  }
});

test('setup: launchers for a global npm install, npx and Windows', () => {
  const dir = tempProject(null, { gitInit: false });
  try {
    assert.equal(isGlobalInstall('/usr/lib/node_modules/seneed/plugins/seneed'.split('/').join(path.sep)), true);
    assert.equal(isGlobalInstall('C:\\Users\\me\\AppData\\Roaming\\npm\\node_modules\\seneed\\plugins\\seneed'.split('\\').join(path.sep)), true);
    assert.equal(isGlobalInstall('/home/me/.npm/_npx/1a2b/node_modules/seneed/plugins/seneed'.split('/').join(path.sep)), false, 'a temporary npx copy is not an install');
    assert.equal(isGlobalInstall(PLUGIN_ROOT), false, 'a clone is not an install');
    const mac = setupAgents({ projectRoot: dir, targets: ['cursor'], launcher: 'global', platform: 'darwin', dryRun: true });
    assert.deepEqual([mac.launcher.command, mac.launcher.args], ['seneed-mcp', []]);
    const win = setupAgents({ projectRoot: dir, targets: ['cursor'], launcher: 'global', platform: 'win32', dryRun: true });
    assert.deepEqual([win.launcher.command, win.launcher.args], ['cmd', ['/c', 'seneed-mcp']]);
    assert.ok(win.notes.some((n) => n.includes('npm install -g seneed')));
    const npx = setupAgents({ projectRoot: dir, targets: ['codex'], launcher: 'npx', platform: 'linux', dryRun: true });
    assert.equal(npx.manual[0].snippet, 'codex mcp add seneed -- npx -y --package=github:GamalSebaee/Seneed-Developer-Toolkit seneed-mcp');
    assert.throws(() => setupAgents({ projectRoot: dir, launcher: 'docker' }), /--launcher must be one of/);
  } finally {
    cleanup(dir);
  }
});
