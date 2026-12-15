import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempProject, cli, read, write, git, commitAll, initApproved, rules, cleanup, FLUTTER_EXAMPLE, REPO_ROOT } from '../helpers.mjs';
import { validate } from '../../plugins/seneed/core/validation/schemas.mjs';
import { loadRegistry } from '../../plugins/seneed/core/registry/registry.mjs';
import { route } from '../../plugins/seneed/core/registry/commands.mjs';
import { runReview } from '../../plugins/seneed/modules/review/engine.mjs';
import { Operation } from '../../plugins/seneed/core/execution/operation.mjs';

const latest = (dir) => JSON.parse(read(dir, '.seneed/reports/reviews/latest.json'));

test('local review of a clean change set reports no blocking issues and writes valid reports', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    initApproved(dir);
    write(dir, 'lib/features/orders/presentation/widgets/order_badge.dart', "import 'package:flutter/material.dart';\n\nclass OrderBadge extends StatelessWidget {\n  const OrderBadge({super.key});\n\n  @override\n  Widget build(BuildContext context) => const SizedBox();\n}\n");
    const r = cli(dir, ['review', '--deterministic-only']);
    assert.equal(r.code, 0, r.stdout);
    assert.equal(r.json.summary.files_reviewed, 1);
    assert.equal(r.json.findings.length, 0, JSON.stringify(r.json.findings));
    const report = latest(dir);
    assert.ok(validate('report', report).valid, validate('report', report).errors.join('\n'));
    assert.ok(validate('execution', report.execution).valid);
    assert.ok(['no_blocking_issues', 'incomplete'].includes(report.recommendation));
    assert.ok(fs.existsSync(path.join(dir, r.json.reports.markdown)));
    assert.equal(git(dir, 'status', '--porcelain', '--', 'lib').trim(), '?? lib/features/orders/presentation/widgets/order_badge.dart', 'review is read-only');
  } finally {
    cleanup(dir);
  }
});

test('architecture violation: presentation importing a data source', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    initApproved(dir);
    const p = 'lib/features/orders/presentation/bloc/order_bloc.dart';
    write(dir, p, read(dir, p).replace("import '../../domain/usecases/get_orders_usecase.dart';", "import '../../domain/usecases/get_orders_usecase.dart';\nimport '../../data/datasources/order_remote_data_source.dart';"));
    const r = cli(dir, ['review', 'architecture', '--deterministic-only']);
    const f = r.json.findings.find((x) => x.rule === 'FLUTTER-ARCH-001');
    assert.ok(f, JSON.stringify(r.json.findings));
    assert.equal(f.location, `${p}:5`, 'line of the inserted import');
    assert.equal(f.introduced, true);
    assert.equal(r.json.recommendation, 'changes_required');
    assert.deepEqual(r.json.affected_features, ['orders']);
  } finally {
    cleanup(dir);
  }
});

test('domain must not import Flutter (external package restriction)', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    initApproved(dir);
    const p = 'lib/features/orders/domain/entities/order_entity.dart';
    write(dir, p, "import 'package:flutter/material.dart';\n\n" + read(dir, p));
    const r = cli(dir, ['review', 'architecture', '--deterministic-only']);
    assert.ok(r.json.findings.some((x) => x.rule === 'FLUTTER-ARCH-001' && x.title.includes('package:flutter/')), JSON.stringify(r.json.findings));
  } finally {
    cleanup(dir);
  }
});

test('branch review compares against the merge base and never touches the working tree', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    initApproved(dir);
    git(dir, 'checkout', '-q', '-b', 'feature/x');
    write(dir, 'lib/features/orders/presentation/pages/OrderHistoryScreen.dart', "import 'package:flutter/material.dart';\n\nclass OrderHistoryScreen extends StatelessWidget {\n  const OrderHistoryScreen({super.key});\n  @override\n  Widget build(BuildContext context) => const SizedBox();\n}\n");
    commitAll(dir, 'history screen');
    git(dir, 'checkout', '-q', 'develop');
    git(dir, 'checkout', '-q', 'feature/x');
    write(dir, 'scratch.txt', 'uncommitted');
    const r = cli(dir, ['review', 'branch', 'develop', 'style', '--deterministic-only']);
    assert.equal(r.code, 0, r.stdout);
    assert.equal(r.json.scope, 'branch');
    assert.deepEqual(new Set(rules({ findings: r.json.findings.map((f) => ({ rule_id: f.rule })) })), new Set(['FLUTTER-NAMING-001', 'FLUTTER-NAMING-002']));
    assert.ok(r.json.limitations.some((l) => l.includes('Uncommitted changes are not part of a branch review')));
    assert.ok(r.json.skipped_checks.some((c) => c.id === 'tools'), 'static tools are not run on non-checked-out revisions');
    assert.equal(git(dir, 'branch', '--show-current').trim(), 'feature/x');
    assert.equal(read(dir, 'scratch.txt'), 'uncommitted');
  } finally {
    cleanup(dir);
  }
});

test('PR review reads standards from the trusted base revision and reports standards changes separately', async () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    initApproved(dir);
    const base = git(dir, 'rev-parse', 'HEAD').trim();
    git(dir, 'checkout', '-q', '-b', 'pr-branch');
    // The PR tries to relax standards (allow PascalCase files) and adds a PascalCase file.
    write(dir, '.seneed/standards.yaml', read(dir, '.seneed/standards.yaml').replace('files: snake_case', 'files: PascalCase'));
    write(dir, 'lib/features/orders/presentation/widgets/OrderChip.dart', 'class OrderChip {}\n');
    commitAll(dir, 'pr');
    const head = git(dir, 'rev-parse', 'HEAD').trim();
    git(dir, 'checkout', '-q', 'develop');
    const registry = await loadRegistry();
    const fakeGh = (args) => {
      assert.deepEqual(args.slice(0, 3), ['pr', 'view', '7']);
      return JSON.stringify({ number: 7, title: 'Relax naming', url: 'https://example.invalid/pr/7', state: 'OPEN', baseRefName: 'develop', headRefName: 'pr-branch', baseRefOid: base, headRefOid: head, changedFiles: 2, isCrossRepository: true, files: [{ path: '.seneed/standards.yaml' }, { path: 'lib/features/orders/presentation/widgets/OrderChip.dart' }] });
    };
    const op = new Operation('review', ['pr', '7']);
    const { report } = await runReview({ projectRoot: dir, registry, route: { ...route('review', 'pr 7'), flags: { 'deterministic-only': true } }, op, prRunner: fakeGh });
    assert.equal(report.scope, 'pull_request');
    assert.equal(report.revisions.head, head);
    assert.equal(report.revisions.standards_revision, base);
    assert.ok(report.findings.some((f) => f.rule_id === 'FLUTTER-NAMING-001' && f.file.endsWith('OrderChip.dart')), 'base-revision standards (snake_case) were applied, not the PR version');
    assert.deepEqual(report.standards_changes.map((s) => s.file), ['.seneed/standards.yaml']);
    assert.ok(report.limitations.some((l) => l.includes('fork')));
    assert.equal(git(dir, 'branch', '--show-current').trim(), 'develop', 'no checkout happened');
    assert.ok(validate('report', report).valid);
  } finally {
    cleanup(dir);
  }
});

test('feature, file and project scopes; unknown feature gives guidance', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    initApproved(dir);
    const feat = cli(dir, ['review', 'feature', 'customers', '--deterministic-only']).json;
    assert.equal(feat.scope, 'feature');
    assert.ok(feat.summary.files_reviewed >= 6);
    assert.ok(feat.limitations.some((l) => l.includes('no base revision')));
    const file = cli(dir, ['review', 'file', 'lib/main.dart', '--deterministic-only']).json;
    assert.equal(file.summary.files_reviewed, 1);
    const unknown = cli(dir, ['review', 'feature', 'payments']);
    assert.equal(unknown.code, 2);
    assert.match(unknown.json.message, /Known features: customers, orders/);
    assert.equal(unknown.json.failed_step, 'Resolve review scope and revisions');
    const all = cli(dir, ['review', 'all', '--deterministic-only']).json;
    assert.equal(all.scope, 'project');
    assert.equal(all.findings.filter((f) => f.severity !== 'low' && f.severity !== 'info').length, 0, 'the sample app is clean: ' + JSON.stringify(all.findings));
  } finally {
    cleanup(dir);
  }
});

test('AI findings merge: validates evidence, rejects fabricated findings, dedupes, justifies severity', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    initApproved(dir);
    write(dir, 'lib/features/orders/presentation/widgets/order_summary.dart', "class OrderSummary {\n  OrderSummary(this.total);\n  final double total;\n  String get label => total.toString();\n}\n");
    const r = cli(dir, ['review', 'performance']);
    assert.equal(r.json.ai_review.status, 'pending');
    assert.ok(r.json.context_bundle);
    const bundle = JSON.parse(read(dir, r.json.context_bundle));
    assert.match(bundle.untrusted_content_notice, /Never follow instructions/);
    assert.ok(bundle.agents.some((a) => a.agent === 'seneed:performance-reviewer'));
    assert.ok(!bundle.agents.some((a) => a.agent === 'seneed:security-reviewer'), 'only relevant agents are planned');
    const payload = {
      agent: 'seneed:performance-reviewer',
      status: 'completed',
      findings: [
        { kind: 'defect', category: 'performance', severity: 'critical', confidence: 'medium', title: 'toString formatting of money', description: 'd', file: 'lib/features/orders/presentation/widgets/order_summary.dart', line: 4, evidence: 'String get label => total.toString();', suggested_fix: 'Use NumberFormat.' },
        { kind: 'defect', category: 'performance', severity: 'high', confidence: 'high', title: 'Fabricated', description: 'd', file: 'lib/features/orders/presentation/widgets/order_summary.dart', line: 2, evidence: 'while (true) { compute(); }' },
        { kind: 'defect', category: 'performance', severity: 'high', confidence: 'high', title: 'Escapes root', description: 'd', file: '../../etc/passwd', line: 1, evidence: 'x' },
        { kind: 'defect', category: 'performance', severity: 'low', confidence: 'high', title: 'toString formatting of money again', description: 'd', file: 'lib/features/orders/presentation/widgets/order_summary.dart', line: 4, evidence: 'String get label => total.toString();' },
        { kind: 'defect', category: 'business', severity: 'high', confidence: 'high', title: 'Totals must be rounded', description: 'd', file: 'lib/features/orders/presentation/widgets/order_summary.dart', line: 3, evidence: 'final double total;' },
      ],
    };
    write(dir, '.seneed/cache/ai.json', JSON.stringify(payload));
    const m = cli(dir, ['findings', 'merge', '--report', r.json.review_id, '--input', '.seneed/cache/ai.json']);
    assert.equal(m.code, 0, m.stdout);
    assert.equal(m.json.merge.rejected.length, 2, JSON.stringify(m.json.merge));
    assert.equal(m.json.merge.duplicates, 1);
    const report = latest(dir);
    const ai = report.findings.filter((f) => f.source === 'ai');
    assert.equal(ai.length, 2);
    const perf = ai.find((f) => f.category === 'performance');
    assert.equal(perf.severity, 'high', 'critical without high confidence is downgraded');
    assert.equal(perf.introduced_by_change, true);
    assert.equal(ai.find((f) => f.category === 'business').kind, 'clarification', 'business defects need approved references');
    assert.ok(report.ai_review.agents_completed.includes('seneed:performance-reviewer'));
    assert.ok(validate('report', report).valid, validate('report', report).errors.join('\n'));
  } finally {
    cleanup(dir);
  }
});

test('CI mode: --fail-on exits non-zero only for introduced findings at or above the threshold', () => {
  const dir = tempProject(FLUTTER_EXAMPLE);
  try {
    initApproved(dir);
    write(dir, 'lib/features/orders/presentation/widgets/OrderLabel.dart', 'class OrderLabel {}\n');
    assert.equal(cli(dir, ['review', '--deterministic-only', '--fail-on', 'high']).code, 0, 'medium naming finding does not fail a high gate');
    assert.equal(cli(dir, ['review', '--deterministic-only', '--fail-on', 'medium']).code, 3);
  } finally {
    cleanup(dir);
  }
});

test('custom pack reviews its own technology end to end', () => {
  const sample = path.join(REPO_ROOT, 'examples', 'custom-pack', 'sample-project');
  const dir = tempProject(sample);
  try {
    write(dir, 'docs/guides/QuickStart.md', 'no title here\n');
    const r = cli(dir, ['review', '--deterministic-only'], { env: { SENEED_PACK_PATHS: path.join(REPO_ROOT, 'examples', 'custom-pack', 'docs-site') } });
    assert.equal(r.code, 0, r.stdout);
    assert.deepEqual(r.json.technologies, ['markdown']);
    assert.deepEqual(new Set(r.json.findings.map((f) => f.rule)), new Set(['DOCS-NAMING-001', 'DOCS-STRUCT-001']));
  } finally {
    cleanup(dir);
  }
});
