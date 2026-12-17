#!/usr/bin/env node
// Seneed DevKit deterministic CLI. Skills call it through
//   node "${CLAUDE_PLUGIN_ROOT}/scripts/seneed.mjs" <command> [args] [--project <dir>] [--json]
// and it also runs standalone (CI, scripts). Requires Node.js >= 18.17. No network
// access except `git fetch` for PR commits and `gh pr view` for PR metadata.
import path from 'node:path';
import fs from 'node:fs';
import { route, COMMANDS, tokenize } from '../core/registry/commands.mjs';
import { loadRegistry } from '../core/registry/registry.mjs';
import { Operation } from '../core/execution/operation.mjs';
import { loadConfig, fsReader, CONFIG_PATH, STANDARDS_PATH, getPath, loadStandardsDoc } from '../core/configuration/config.mjs';
import { describeSettings, setSetting, resetSetting } from '../core/configuration/settings.mjs';
import { resolveOutput } from '../core/project/output.mjs';
import { validate } from '../core/validation/schemas.mjs';
import { toolkitVersion, PLUGIN_ROOT, SEVERITY_RANK, KNOWLEDGE_DIR, nowIso } from '../core/utilities/toolkit.mjs';
import { exists, writeInside } from '../core/utilities/fs.mjs';
import { exitAfterOutput, ExitRequest } from '../core/utilities/exit.mjs';
import { YAML } from './vendor/deps.mjs';
import { runGit, isGitAvailable, repoPrefix } from '../core/git/git.mjs';
import { isGhAvailable } from '../core/git/github.mjs';
import { teamRuleResults } from '../modules/review/team-rules.mjs';
import { findReview, reportPaths } from '../modules/review/report-store.mjs';
import { findTool } from '../core/execution/tools.mjs';

const argv = process.argv.slice(2);

function parseGlobal(args) {
  const out = { project: process.cwd(), json: false, rest: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--project') out.project = args[++i];
    else if (a.startsWith('--project=')) out.project = a.slice(10);
    else if (a === '--json') out.json = true;
    else out.rest.push(a);
  }
  out.project = path.resolve(out.project);
  return out;
}

const g = parseGlobal(argv);
const [command, ...rest] = g.rest;

function print(obj, text) {
  if (g.json || text == null) process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
  else process.stdout.write(text.endsWith('\n') ? text : text + '\n');
}

function fail(message, code = 2, extra = {}) {
  print({ status: 'error', message, ...extra }, `Error: ${message}`);
  throw new ExitRequest(code);
}

async function registryFor(projectRoot) {
  const { config } = loadConfig(fsReader(projectRoot));
  const external = (config.packs?.external ?? []).map((p) => path.resolve(projectRoot, p));
  if (process.env.SENEED_PACK_PATHS) external.push(...process.env.SENEED_PACK_PATHS.split(path.delimiter).filter(Boolean));
  return loadRegistry({ externalPacks: external });
}

// ---------------------------------------------------------------- help
function helpText(reg, topic) {
  const lines = [];
  const opLine = (name, o) => `    ${name.padEnd(12)} ${o.summary}${o.status === 'planned' ? `  [planned: phase ${o.phase}]` : ''}`;
  if (topic && COMMANDS[topic]) {
    const c = COMMANDS[topic];
    lines.push(`/seneed:${topic}: ${c.summary}`, '');
    if (c.scopes) {
      lines.push('  Scopes (choose one; default: local changes):');
      for (const [k, v] of Object.entries(c.scopes)) lines.push(`    ${k.padEnd(12)} ${v.summary}`);
      lines.push('  Filters (combine with any scope):');
      for (const [k, v] of Object.entries(c.filters)) lines.push(`    ${k.padEnd(12)} ${v.summary}`);
    } else {
      for (const [k, v] of Object.entries(c.operations)) if (k !== '_default') lines.push(opLine(k, v));
    }
    lines.push('', '  Examples:', ...c.examples.map((e) => `    ${e}`));
    return lines.join('\n');
  }
  if (topic) lines.push(`Unknown help topic "${topic}".`, '');
  lines.push(`Seneed DevKit ${toolkitVersion()}: Understand. Review. Document. Improve.`, '');
  lines.push('Commands:');
  for (const [k, c] of Object.entries(COMMANDS)) {
    const planned = c.operations && Object.values(c.operations).every((o) => o.status === 'planned');
    lines.push(`  /seneed:${k.padEnd(8)} ${c.summary}${planned ? '  [planned]' : ''}`);
  }
  lines.push('', 'Engineering packs:');
  for (const p of reg.describe().packs) {
    lines.push(`  ${p.name} (${p.id} ${p.version})${p.external ? ' [external]' : ''}`);
    for (const t of p.technologies) {
      const caps = Object.entries(t.capabilities).map(([k, v]) => `${k}${v === 'supported' ? '' : `(${v})`}`);
      lines.push(`    - ${t.name}: ${caps.join(', ')}`);
    }
  }
  if (reg.errors.length) lines.push('', 'Pack registration problems:', ...reg.errors.map((e) => `  ! ${e}`));
  lines.push('', 'Quick start:  /seneed:init  ->  /seneed:config approve  ->  /seneed:review', 'Details:      /seneed:help <command>');
  return lines.join('\n');
}

// ---------------------------------------------------------------- config
async function baselineCommand(projectRoot, r, reg) {
  const { runReview } = await import('../modules/review/engine.mjs');
  const { BASELINE_PATH, buildBaseline } = await import('../modules/review/baseline.mjs');
  if (exists(path.join(projectRoot, BASELINE_PATH)) && !r.flags.force) fail(`${BASELINE_PATH} already exists. Replacing it also accepts every issue added since: pass --force to do that.`, 1);
  const flags = { 'deterministic-only': true, 'min-severity': 'info', 'no-baseline': true };
  const { report, isMandatory } = await runReview({ projectRoot, registry: reg, route: { operation: 'all', params: {}, filters: [], flags: { ...flags, 'new-version': true } }, op: new Operation('review', ['all']), maxFilesOverride: Infinity });
  const { doc, excluded } = buildBaseline(report.findings, isMandatory);
  writeInside(projectRoot, BASELINE_PATH, JSON.stringify(doc, null, 2) + '\n');
  const skipped = report.skipped_checks.filter((c) => !/disabled/i.test(c.reason ?? ''));
  const recorded = report.findings.length - excluded.length;
  const listed = excluded.slice(0, 15).map((f) => ({ severity: f.severity, rule: f.rule_id, location: f.file ? `${f.file}${f.line ? ':' + f.line : ''}` : null, title: f.title }));
  print({ status: 'completed', file: BASELINE_PATH, recorded, not_baselined: excluded.length, not_baselined_findings: listed, skipped_checks: skipped }, [
    `Recorded ${recorded} known issue(s) in ${BASELINE_PATH}. Reviews now leave them out. Commit the file to share it with your team.`,
    ...(excluded.length ? [`${excluded.length} finding(s) were not recorded: security findings and mandatory rules always stay visible.`, ...listed.map((f) => `  ${f.severity.toUpperCase().padEnd(8)} ${f.location ?? '(project)'}  ${f.title}`)] : []),
    ...skipped.map((c) => `  not run, so not recorded: ${c.id}: ${c.reason}`),
  ].join('\n'));
  return 0;
}

/** Sets or resets one setting in config.yaml, keeping the developer's comments. Throws when the value is not allowed. */
function changeSetting(projectRoot, op, key, value) {
  const p = path.join(projectRoot, CONFIG_PATH);
  if (!exists(p)) throw new Error('No .seneed/config.yaml. Run /seneed:init first.');
  const doc = YAML.parseDocument(fs.readFileSync(p, 'utf8'));
  if (doc.errors.length) throw new Error(`${CONFIG_PATH} is not valid YAML: ${doc.errors[0].message}`);
  const { config } = loadConfig(fsReader(projectRoot));
  const res = op === 'reset' ? resetSetting(doc, config, key) : setSetting(doc, config, key, value);
  fs.writeFileSync(p, doc.toString({ lineWidth: 0 }));
  return { ...res, previous: getPath(config, res.key) };
}

/** "Always save here": the location given for this run becomes the project's default. */
function saveDefaultLocation(projectRoot, r) {
  const kind = { docs: 'docs', api: 'api', ui: 'ui', plan: 'plans', upgrade: 'plans', test: 'tests', release: 'release' }[r.group];
  const { config } = loadConfig(fsReader(projectRoot));
  const out = resolveOutput({ projectRoot, config, kind, flags: { output: r.flags.output } });
  const res = changeSetting(projectRoot, 'set', `output.${kind}`, out.label);
  delete r.flags.output;
  return res;
}

function configCommand(projectRoot, r, reg) {
  const read = fsReader(projectRoot);
  const op = r.operation;
  if (op === 'baseline') return baselineCommand(projectRoot, r, reg);
  if (op === 'validate') {
    const c = loadConfig(read);
    const s = loadStandardsDoc(read, STANDARDS_PATH);
    const result = {
      status: c.errors.length || s.errors.length ? 'invalid' : 'valid',
      config: c.found ? (c.errors.length ? c.errors : 'valid') : 'missing',
      standards: s.found ? (s.errors.length ? s.errors : `valid (${s.doc?.approval?.status ?? 'proposed'})`) : 'missing',
      packs: reg.errors.length ? reg.errors : 'valid',
    };
    const text = [`config.yaml:    ${Array.isArray(result.config) ? 'INVALID\n  - ' + result.config.join('\n  - ') : result.config}`, `standards.yaml: ${Array.isArray(result.standards) ? 'INVALID\n  - ' + result.standards.join('\n  - ') : result.standards}`, `packs:          ${Array.isArray(result.packs) ? 'PROBLEMS\n  - ' + result.packs.join('\n  - ') : result.packs}`].join('\n');
    print(result, text);
    return result.status === 'valid' ? 0 : 2;
  }
  if (op === 'show') {
    const c = loadConfig(read);
    const s = loadStandardsDoc(read, STANDARDS_PATH);
    const result = { config_found: c.found, config: c.config, config_errors: c.errors, standards_status: s.doc?.approval?.status ?? (s.found ? 'invalid' : 'missing'), standards: s.doc, registry: reg.describe() };
    const text = [
      `Project: ${c.config.project?.name ?? '(not initialized)'}  domain: ${c.config.project?.domain ?? '-'}  technologies: ${(c.config.project?.technologies ?? []).join(', ') || '-'}`,
      `Base branch: ${c.config.git.base_branch}   Review: default scope ${c.config.review.default_scope}, minimum severity ${c.config.review.minimum_severity}`,
      `Standards: ${result.standards_status}${s.doc?.approval?.approved_by ? ` by ${s.doc.approval.approved_by} at ${s.doc.approval.approved_at}` : ''}`,
      c.errors.length ? `Config errors:\n  - ${c.errors.join('\n  - ')}` : '',
      `Packs: ${result.registry.packs.map((p) => `${p.id}[${p.technologies.map((t) => t.id).join(',')}]`).join(' ')}  rules: ${result.registry.rules}`,
      c.found ? `Files: ${CONFIG_PATH}, ${STANDARDS_PATH}` : 'Not initialized: run /seneed:init',
    ]
      .filter(Boolean)
      .join('\n');
    print(result, text);
    return 0;
  }
  if (op === 'list') {
    const c = loadConfig(read);
    const list = describeSettings(c.config, c.raw);
    const show = (v) => (v == null ? '-' : typeof v === 'object' ? JSON.stringify(v) : String(v));
    const short = (v) => (show(v).length > 60 ? `${show(v).slice(0, 57)}...` : show(v));
    print({ config_found: c.found, file: CONFIG_PATH, settings: list, errors: c.errors }, [
      ...list.flatMap((s) => [`${s.key.padEnd(34)} ${short(s.value)}`, ...(s.description ? [`    ${s.description}`] : []), ...(s.allowed && s.allowed.length > 1 ? [`    Allowed: ${s.allowed.join(', ')}`] : []), ...(show(s.value) !== show(s.default) && s.default != null ? [`    Default: ${short(s.default)}`] : [])]),
      '',
      'Change one:   /seneed:config set <setting> <value>     Restore: /seneed:config reset <setting>',
      `Or edit ${CONFIG_PATH} and run /seneed:config validate`,
    ].join('\n'));
    return 0;
  }
  if (op === 'get') {
    const c = loadConfig(read);
    const v = getPath(c.config, r.params.key);
    print({ key: r.params.key, value: v ?? null }, v === undefined ? `${r.params.key} is not set` : typeof v === 'object' ? YAML.stringify(v) : String(v));
    return v === undefined ? 1 : 0;
  }
  if (op === 'set' || op === 'reset') {
    const p = path.join(projectRoot, CONFIG_PATH);
    if (!exists(p)) fail('No .seneed/config.yaml. Run /seneed:init first.', 1);
    let res;
    try {
      res = changeSetting(projectRoot, op, r.params.key, r.params.value);
    } catch (e) {
      fail(e.message, 1, e.errors ? { errors: e.errors } : {});
    }
    print({ status: 'ok', ...res }, `${op === 'set' ? 'Set' : 'Reset'} ${res.key} = ${JSON.stringify(res.value)} in ${CONFIG_PATH}${res.previous !== undefined && typeof res.previous !== 'object' ? ` (was ${JSON.stringify(res.previous)})` : ''}`);
    return 0;
  }
  if (op === 'approve') {
    const p = path.join(projectRoot, STANDARDS_PATH);
    if (!exists(p)) fail('No .seneed/standards.yaml. Run /seneed:init first.', 1);
    const doc = YAML.parseDocument(fs.readFileSync(p, 'utf8'));
    const { valid, errors } = validate('standards', doc.toJS());
    if (!valid) fail(`standards.yaml is invalid; fix it before approving: ${errors.join('; ')}`, 1, { errors });
    let by = r.flags.by;
    if (!by || by === true) {
      by = isGitAvailable() ? (runGit(projectRoot, ['config', 'user.name'], { allowFail: true }) ?? '').trim() : '';
    }
    if (!by) fail('Could not determine who is approving. Pass --by "<name>".', 1);
    const at = nowIso();
    doc.setIn(['approval'], { status: 'approved', approved_by: by, approved_at: at });
    fs.writeFileSync(p, doc.toString());
    print({ status: 'approved', approved_by: by, approved_at: at, file: STANDARDS_PATH }, `Approved ${STANDARDS_PATH} (by ${by} at ${at}). Reviews now apply these standards. Commit the file to share them with your team.`);
    return 0;
  }
  fail(`Unknown config operation ${op}`, 1);
}

// ---------------------------------------------------------------- doctor
function doctor(projectRoot) {
  const node = process.versions.node.split('.').map(Number);
  const checks = [
    { name: 'Node.js >= 18.17', ok: node[0] > 18 || (node[0] === 18 && node[1] >= 17), detail: process.version, required: true },
    { name: 'git', ok: isGitAvailable(), detail: 'needed for local, branch and PR reviews', required: true },
    { name: 'gh (GitHub CLI)', ok: isGhAvailable(), detail: 'needed only for /seneed:review pr <n>', required: false },
    { name: 'dart', ok: Boolean(findTool('dart')), detail: 'Flutter formatting/analysis checks', required: false },
    { name: 'ktlint', ok: Boolean(findTool('ktlint')), detail: 'Android Kotlin style checks', required: false },
    { name: 'swiftlint', ok: Boolean(findTool('swiftlint')), detail: 'iOS lint checks', required: false },
    { name: '.seneed/config.yaml', ok: exists(path.join(projectRoot, CONFIG_PATH)), detail: 'run /seneed:init', required: false },
  ];
  const ok = checks.filter((c) => c.required).every((c) => c.ok);
  print({ status: ok ? 'ok' : 'missing_prerequisites', toolkit_version: toolkitVersion(), plugin_root: PLUGIN_ROOT, checks }, [`Seneed DevKit ${toolkitVersion()} prerequisites:`, ...checks.map((c) => `  ${c.ok ? 'ok ' : c.required ? 'MISSING' : 'skip'}  ${c.name}: ${c.detail}`)].join('\n'));
  return ok ? 0 : 2;
}

// ---------------------------------------------------------------- selftest
async function selftest() {
  const reg = await loadRegistry();
  const problems = [...reg.errors];
  for (const t of reg.technologies.values()) {
    if (t.defaultStandardsPath) {
      const { YAML: Y } = await import('./vendor/deps.mjs');
      const doc = Y.parse(fs.readFileSync(t.defaultStandardsPath, 'utf8'));
      const v = validate('standards', doc);
      if (!v.valid) problems.push(`${t.id} default standards: ${v.errors.join('; ')}`);
    }
    for (const a of t.agents) if (!exists(a)) problems.push(`${t.id}: agent file missing ${a}`);
  }
  for (const rule of reg.rules.values()) {
    if (rule.enforcement === 'deterministic' && !reg.checkers.has(rule.check.type)) problems.push(`${rule.id}: unknown checker ${rule.check.type}`);
  }
  const skills = ['init', 'scan', 'sync', 'config', 'help', 'review', 'docs', 'api', 'ui', 'plan', 'test', 'upgrade', 'release'];
  for (const s of skills) if (!exists(path.join(PLUGIN_ROOT, 'skills', s, 'SKILL.md'))) problems.push(`skill missing: ${s}`);
  for (const f of ['mcp/server.mjs', 'modules/review/workflows/portable-review.md', 'modules/review/workflows/team-rules.md', 'modules/documentation/workflows/portable-docs.md', 'modules/planning/workflows/plan-feature.md', 'modules/testing/workflows/write-tests.md', 'modules/ui/workflows/compare-design.md', 'modules/upgrade/workflows/plan-upgrade.md', 'modules/integrations/setup.mjs', ...['mode', 'init', 'review', 'docs', 'SENEED-BASIC'].map((f) => `modules/basic/${f}.md`)]) if (!exists(path.join(PLUGIN_ROOT, f))) problems.push(`agent integration file missing: ${f}`);
  const d = reg.describe();
  print({ status: problems.length ? 'failed' : 'ok', problems, packs: d.packs.length, technologies: [...reg.technologies.keys()], rules: d.rules, checkers: d.checkers }, problems.length ? `Self-test FAILED:\n  - ${problems.join('\n  - ')}` : `Self-test ok: ${d.packs.length} packs, ${reg.technologies.size} technologies, ${d.rules} rules, ${d.checkers.length} checkers.`);
  return problems.length ? 2 : 0;
}

// ---------------------------------------------------------------- review output
function reviewSummary(report, contextBundle) {
  const top = report.findings.slice(0, 15).map((f) => ({ id: f.id, severity: f.severity, kind: f.kind, introduced: f.introduced_by_change, rule: f.rule_id, location: f.file ? `${f.file}${f.line ? ':' + f.line : ''}` : null, title: f.title }));
  return {
    review_id: report.review_id,
    status: report.status,
    recommendation: report.recommendation,
    scope: report.scope,
    scope_details: report.scope_details,
    technologies: report.technologies,
    summary: report.summary,
    affected_features: report.affected_features,
    findings: top,
    more_findings: Math.max(0, report.findings.length - top.length),
    standards_changes: report.standards_changes,
    setup: report.setup,
    ...(report.team_rules ? { team_rules: { ...report.team_rules, rules: teamRuleResults(report).map((x) => ({ id: x.rule.id, title: x.rule.title, importance: x.rule.importance, result: x.state, problems: x.findings.map((f) => f.id), note: x.note })) } } : {}),
    skipped_checks: report.skipped_checks.filter((c) => !/disabled|No approved standard/i.test(c.reason ?? '')),
    limitations: report.limitations,
    ...(report.earlier_findings?.length ? { earlier_findings: Object.fromEntries(['open', 'fixed', 'unclear'].map((s) => [s, report.earlier_findings.filter((e) => e.state === s).length])) } : {}),
    ai_review: { ...report.ai_review, agents_planned: report.ai_review.agents_planned.map(({ files, cover, earlier, ...a }) => ({ ...a, file_count: files?.length ?? 0 })) },
    context_bundle: contextBundle,
    reports: reportPaths(report.review_id),
  };
}

function reviewText(s) {
  const lines = [`Review ${s.review_id}: ${s.recommendation.replace(/_/g, ' ')} (${s.status})`];
  const d = s.scope_details ?? {};
  if (d.detected) lines.push(`Reviewed ${d.pr ? `pull request #${d.pr.number}, ${d.pr.head_ref} -> ${d.pr.base_ref}` : d.branch ? `${d.branch} -> ${d.base_branch}` : 'uncommitted changes'}. ${d.detected.reason}`);
  lines.push(`Files reviewed ${s.summary.files_reviewed}/${s.summary.files_in_scope} | critical ${s.summary.critical} high ${s.summary.high} medium ${s.summary.medium} low ${s.summary.low} info ${s.summary.info} | introduced ${s.summary.introduced}, pre-existing ${s.summary.pre_existing}${s.summary.baselined ? `, known ${s.summary.baselined}` : ''}`);
  for (const f of s.findings) lines.push(`  ${f.id} ${f.severity.toUpperCase().padEnd(8)} ${f.location ?? '(project)'}  ${f.title}${f.introduced === false ? '  [pre-existing]' : ''}`);
  if (s.more_findings) lines.push(`  ... ${s.more_findings} more in the report`);
  if (s.ai_review.status === 'pending') lines.push(`AI review: ${s.ai_review.agents_planned.filter((a) => a.brief).length} reviewer(s), ${s.ai_review.estimated_cost}`);
  if (s.earlier_findings) lines.push(`  earlier reviews below this change: ${s.earlier_findings.fixed} fixed, ${s.earlier_findings.open} still there, ${s.earlier_findings.unclear} not sure`);
  for (const r of s.team_rules?.rules ?? []) lines.push(`  rule ${r.id} ${r.result.replace(/_/g, ' ')}${r.problems.length ? ` (${r.problems.join(', ')})` : ''}: ${r.title}`);
  for (const c of s.skipped_checks) lines.push(`  skipped: ${c.id}: ${c.reason}`);
  for (const l of s.limitations) lines.push(`  note: ${l}`);
  lines.push(`Report to read: ${s.reports.human}`, `Full details: ${s.reports.markdown}`);
  return lines.join('\n');
}

// ---------------------------------------------------------------- questions for the developer
/** Several answers are possible. Every option has the arguments that run the same command with that answer. */
function printChoice(choice, r) {
  const extra = [...(r.filters ?? []), ...Object.entries(r.flags).map(([k, v]) => (v === true ? `--${k}` : `--${k}=${v}`))].join(' ');
  const given = rest.map((a) => (/\s/.test(a) && rest.length > 1 ? `"${a}"` : a)).join(' ');
  const options = choice.options.map(({ flag, ...o }) => ({ ...o, arguments: (flag ? [given, `--${flag}`] : [o.arguments, extra]).filter(Boolean).join(' ') }));
  const list = options.map((o, i) => `  ${i + 1}. ${o.label}${o.detail ? `\n     ${o.detail}` : ''}\n     seneed ${r.group} ${o.arguments}`);
  print({ status: 'choice_needed', ...choice, options }, [choice.message, ...list, ...(choice.more ? [`  ... ${choice.more} more. Name one: pr <number>, or branch <name>`] : []), ...choice.notes.map((n) => `  note: ${n}`)].join('\n'));
}

// ---------------------------------------------------------------- main
async function main() {
  const projectRoot = g.project;
  if (!command || command === '--help' || command === '-h') {
    const reg = await registryFor(projectRoot);
    print({ help: reg.describe() }, helpText(reg));
    return 0;
  }
  if (command === 'version') return print({ version: toolkitVersion() }, toolkitVersion()), 0;
  if (command === 'doctor') return doctor(projectRoot);
  if (command === 'selftest') return selftest();

  if (command === 'route') {
    const [group, ...args] = rest;
    const r = route(group ?? '', args);
    print(r, JSON.stringify(r, null, 2));
    return r.status === 'error' ? 1 : 0;
  }

  if (command === 'findings') {
    const [sub, ...args] = rest;
    if (!['merge', 'verify', 'tokens'].includes(sub)) fail('Usage: seneed findings merge|verify --report <review-id|latest|path> --input <file> [--input <file>...] [--tokens <number>], or findings tokens --report <review-id> --tokens <number>', 1);
    let reportArg = 'latest';
    let tokens = null;
    const inputs = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--report') reportArg = args[++i];
      else if (args[i] === '--input') inputs.push(args[++i]);
      else if (args[i] === '--tokens') tokens = Number(String(args[++i] ?? '').replace(/[,_]/g, '') || NaN);
    }
    if (tokens !== null && !(Number.isSafeInteger(tokens) && tokens > 0)) fail('--tokens needs the number of tokens that the reviewers used, such as 125000. Leave it out when your tool does not say it.', 1);
    if (sub === 'tokens' && !tokens) fail('findings tokens needs --tokens <number>.', 1);
    if (!inputs.length && sub !== 'tokens') fail('Give at least one --input file with agent findings.', 1);
    const found = reportArg.endsWith('.json') ? null : findReview(projectRoot, reportArg);
    const reportFile = found ? path.join(projectRoot, reportPaths(found).json) : path.resolve(projectRoot, reportArg);
    if (!exists(reportFile) || !reportFile.endsWith('.json')) fail(`Review report not found: ${reportArg}`, 1);
    if (sub === 'tokens') {
      const { addSecondCheckTokens } = await import('../modules/review/token-use.mjs');
      const { writeReport } = await import('../modules/review/report.mjs');
      const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
      if (!addSecondCheckTokens(projectRoot, report, tokens)) fail('This review is not waiting for the tokens of a second check.', 1);
      writeReport(projectRoot, report);
      print({ status: 'completed', review_id: report.review_id, actual_tokens: report.ai_review.actual_tokens }, `Tokens of the review: ${report.ai_review.actual_tokens.toLocaleString('en-US')}`);
      return 0;
    }
    const payloads = [];
    for (const f of inputs) {
      let data;
      try {
        data = JSON.parse(fs.readFileSync(path.resolve(projectRoot, f), 'utf8'));
      } catch (e) {
        fail(`Cannot read findings file ${f}: ${e.message}`, 1);
      }
      payloads.push(...(Array.isArray(data) ? data : [data]));
    }
    const { mergeFindings, readers } = await import('../modules/review/merge.mjs');
    if (sub === 'verify') {
      const { applySecondCheck } = await import('../modules/review/verify.mjs');
      let res;
      try {
        res = applySecondCheck({ projectRoot, reportFile, checks: payloads.flatMap((p) => p?.checks ?? p), readerOf: (r) => readers(projectRoot, r).read, tokens });
      } catch (e) {
        fail(e.message, 1);
      }
      const s = reviewSummary(res.report, null);
      print({ ...s, second_check: { ...res.summary, left: res.left } }, `${reviewText(s)}\nSecond check: ${res.summary.confirmed} confirmed, ${res.summary.changed} corrected, ${res.summary.removed.length} removed.`);
      return 0;
    }
    const reg = await registryFor(projectRoot);
    const { report, summary } = mergeFindings({ projectRoot, registry: reg, reportFile, inputs: payloads, tokens });
    const s = reviewSummary(report, null);
    print({ ...s, merge: summary }, `${reviewText(s)}\nMerged: ${summary.accepted} accepted, ${summary.duplicates} duplicates, ${summary.rejected.length} rejected.${summary.second_check ? ` ${summary.second_check.count} need a second check: ${summary.second_check.task}` : ''}`);
    return 0;
  }

  if (command === 'setup') {
    const targets = [];
    const o = { launcher: 'auto', source: undefined, dryRun: false, force: false };
    let failOn;
    for (let i = 0; i < rest.length; i++) {
      const a = rest[i];
      if (a === '--launcher') o.launcher = rest[++i];
      else if (a.startsWith('--launcher=')) o.launcher = a.slice(11);
      else if (a === '--source') o.source = rest[++i];
      else if (a.startsWith('--source=')) o.source = a.slice(9);
      else if (a === '--fail-on') failOn = rest[++i] ?? '';
      else if (a.startsWith('--fail-on=')) failOn = a.slice(10);
      else if (a === '--dry-run') o.dryRun = true;
      else if (a === '--force') o.force = true;
      else if (a.startsWith('--')) fail(`Unknown option ${a}. Usage: seneed setup [cursor|copilot|gemini|windsurf|codex|claude|basic|all ...] [--launcher auto|global|npx|local] [--source <npm spec>] [--dry-run] [--force]  |  seneed setup hooks [--fail-on <severity>] [--dry-run] [--force]`, 1);
      else targets.push(a.toLowerCase());
    }
    if (targets.includes('hooks')) {
      if (targets.length > 1) fail('Run "seneed setup hooks" on its own, separately from connecting agents.', 1);
      const { setupHooks } = await import('../modules/integrations/hooks.mjs');
      let res;
      try {
        res = setupHooks({ projectRoot, failOn, dryRun: o.dryRun, force: o.force });
      } catch (e) {
        fail(e.message, 1);
      }
      print(res, [
        `Seneed pre-commit hook${res.dry_run ? ' (dry run: nothing written)' : ''}`,
        ...res.written.map((f) => `  ${res.dry_run ? 'would write' : 'written  '} ${f}`),
        ...res.unchanged.map((f) => `  unchanged  ${f}`),
        ...res.manual.flatMap((m) => [`  not written: ${m.reason} (${m.file}):`, `  ${m.snippet}`]),
        ...res.notes.map((n) => `note: ${n}`),
      ].join('\n'));
      return 0;
    }
    if (failOn !== undefined) fail('--fail-on is only for "seneed setup hooks".', 1);
    const { setupAgents } = await import('../modules/integrations/setup.mjs');
    let res;
    try {
      res = setupAgents({ projectRoot, targets, ...o });
    } catch (e) {
      fail(e.message, 1);
    }
    print(res, [
      `Seneed setup${res.dry_run ? ' (dry run: nothing written)' : ''} for: ${res.agents.join(', ')}`,
      `MCP server (${res.launcher.kind}): ${[res.launcher.command, ...res.launcher.args].join(' ')}`,
      ...res.written.map((f) => `  ${res.dry_run ? 'would write' : 'written  '} ${f}`),
      ...(res.unchanged.length ? [`  unchanged  ${res.unchanged.length} file(s)`] : []),
      ...res.skipped.map((x) => `  skipped    ${x.file}: ${x.reason}`),
      ...res.manual.flatMap((m) => ['', `${m.agent}: ${m.reason} (${m.file}):`, m.snippet]),
      '',
      ...res.notes.map((n) => `note: ${n}`),
    ].join('\n'));
    return 0;
  }

  if (command === 'docs-apply') {
    let planArg = null;
    const inputs = [];
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '--plan') planArg = rest[++i];
      else if (rest[i] === '--input') inputs.push(rest[++i]);
    }
    if (!planArg || !inputs.length) fail('Usage: seneed docs-apply --plan <plan.json> --input <sections.json> [--input ...]', 1);
    const planFile = path.resolve(projectRoot, planArg);
    if (!exists(planFile)) fail(`Plan not found: ${planArg}`, 1);
    const payloads = [];
    for (const f of inputs) {
      try {
        const d = JSON.parse(fs.readFileSync(path.resolve(projectRoot, f), 'utf8'));
        payloads.push(...(Array.isArray(d) ? d : [d]));
      } catch (e) {
        fail(`Cannot read ${f}: ${e.message}`, 1);
      }
    }
    const reg = await registryFor(projectRoot);
    const { applyAiSections } = await import('../modules/documentation/index.mjs');
    const res = applyAiSections({ projectRoot, registry: reg, planFile, inputs: payloads });
    print(res, [`docs-apply: ${res.status}`, `written: ${res.written.length}`, ...res.rejected.map((r) => `rejected ${r.key}: ${r.reason}`), ...res.warnings.map((w) => `warning: ${w}`), ...(res.not_written.length ? [`not written: ${res.not_written.join(', ')}`] : [])].join('\n'));
    return 0;
  }

  if (command === 'report') {
    const usage = 'Usage: seneed report [id|folder|latest] [--format markdown|sarif|annotations] [--output <file>]';
    let id = 'latest';
    let format = 'markdown';
    let output = null;
    for (let i = 0; i < rest.length; i++) {
      const [k, v] = rest[i].split(/=(.*)/s);
      if (k === '--format') format = v ?? rest[++i];
      else if (k === '--output') {
        output = v ?? rest[++i];
        if (!output) fail(usage, 1);
      } else if (k.startsWith('--')) fail(`Unknown option ${k}. ${usage}`, 1);
      else id = rest[i];
    }
    if (!['markdown', 'sarif', 'annotations'].includes(format)) fail(usage, 1);
    if (!/^[\w-]+([./\\][\w-]+)?$/.test(id)) fail(`Invalid report id "${id}".`, 1);
    const found = findReview(projectRoot, id);
    const p = found && path.join(projectRoot, reportPaths(found)[format === 'markdown' ? 'markdown' : 'json']);
    if (!p || !exists(p)) fail(`No report ${id}.`, 1);
    let text = fs.readFileSync(p, 'utf8');
    if (format !== 'markdown') {
      const { toSarif, toAnnotations } = await import('../modules/review/formats.mjs');
      const report = JSON.parse(text);
      const prefix = repoPrefix(projectRoot) ?? '';
      if (format === 'annotations') text = toAnnotations(report, { prefix });
      else {
        const { sarif, omitted } = toSarif(report, { registry: await registryFor(projectRoot), prefix });
        if (omitted) process.stderr.write(`note: ${omitted} project-level finding(s) have no file and are not in the SARIF output.\n`);
        text = JSON.stringify(sarif, null, 2);
      }
      if (text) text += '\n';
    }
    if (output) {
      const abs = path.resolve(projectRoot, output);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, text);
      print({ status: 'completed', format, file: output }, `Written: ${output}`);
    } else process.stdout.write(text);
    return 0;
  }

  // Public command groups
  const r = route(command, rest);
  if (r.status === 'error') {
    print(r, `${r.message}${r.suggestion ? `\nDid you mean: ${r.suggestion}` : ''}`);
    return 1;
  }
  if (r.status === 'menu') {
    print(r, [`${r.message}`, ...r.operations.map((o) => `  ${o.name.padEnd(12)} ${o.summary}${o.status === 'planned' ? '  [planned]' : ''}`), '', 'Examples:', ...r.examples.map((e) => `  ${e}`)].join('\n'));
    return 0;
  }
  if (r.status === 'planned') {
    print(r, r.message);
    return 0;
  }

  const reg = await registryFor(projectRoot);
  if (r.group === 'help') {
    print({ commands: COMMANDS, registry: reg.describe() }, helpText(reg, r.params.topic));
    return 0;
  }
  if (r.group === 'config') return configCommand(projectRoot, r, reg);

  const op = new Operation(r.group, rest);
  try {
    const savedDefault = r.flags['save-default'] ? saveDefaultLocation(projectRoot, r) : null;
    if (r.group === 'init') {
      const { initProject } = await import('../modules/project-intelligence/init.mjs');
      const res = await initProject({ projectRoot, registry: reg, dryRun: Boolean(r.flags['dry-run']), force: Boolean(r.flags.force), op });
      if (res.status === 'completed' && !r.flags['dry-run']) {
        const { scanProject } = await import('../modules/project-intelligence/scan.mjs');
        const { config } = loadConfig(fsReader(projectRoot));
        await op.step('Build project index', async () => scanProject({ projectRoot, registry: reg, config, op }));
      }
      const execution = op.finish(res.status === 'completed' ? 'completed' : res.status);
      writeExecution(projectRoot, execution, !r.flags['dry-run'] && res.status === 'completed');
      print({ ...res, execution }, initText(res));
      return res.status === 'failed' ? 2 : 0;
    }
    if (r.group === 'scan' || r.group === 'sync') {
      const { scanProject, syncProject } = await import('../modules/project-intelligence/scan.mjs');
      const { config, found } = loadConfig(fsReader(projectRoot));
      if (!found) op.warn('No .seneed/config.yaml: run /seneed:init to confirm the detected configuration.');
      const res = await op.step(r.group === 'scan' ? 'Scan project' : 'Synchronize project knowledge', async () => (r.group === 'scan' ? scanProject({ projectRoot, registry: reg, config, op }) : syncProject({ projectRoot, registry: reg, config, op })));
      const execution = op.finish(res.status === 'skipped' ? 'skipped' : 'completed');
      writeExecution(projectRoot, execution, exists(path.join(projectRoot, KNOWLEDGE_DIR)));
      print({ ...res, warnings: execution.warnings, execution }, [`${r.group}: ${res.status}${res.reason ? ` (${res.reason})` : ''}`, res.summary ? YAML.stringify(res.summary) : '', ...(execution.warnings ?? []).map((w) => `note: ${w}`), ...(res.limitations ?? []).map((l) => `limitation: ${l}`)].filter(Boolean).join('\n'));
      return 0;
    }
    if (r.group === 'docs') {
      const docs = await import('../modules/documentation/index.mjs');
      const res = r.operation === 'update'
        ? await docs.updateDocs({ projectRoot, registry: reg, op, force: Boolean(r.flags.force), flags: r.flags })
        : await docs.generateDocs({ projectRoot, registry: reg, operation: r.operation, params: r.params, op, force: Boolean(r.flags.force), flags: r.flags });
      if (savedDefault) res.saved_default = savedDefault;
      const execution = op.finish(res.status === 'skipped' ? 'skipped' : res.status);
      writeExecution(projectRoot, execution, exists(path.join(projectRoot, KNOWLEDGE_DIR)));
      print({ ...res, execution }, docsText(r, res));
      return res.status === 'failed' ? 2 : 0;
    }
    if (r.group === 'api') {
      const api = await import('../modules/api/index.mjs');
      const args = { projectRoot, registry: reg, op, from: r.params.from, to: r.params.to, flags: r.flags };
      let res;
      switch (r.operation) {
        case 'scan': {
          const idx = await api.scanApi(args);
          res = { status: 'completed', endpoints: idx.endpoints.map((e) => ({ id: e.id, feature: e.feature, request: e.request_model, response: e.response_model, confidence: e.confidence, unresolved: e.unresolved, source: e.source ? `${e.source.file}:${e.source.line ?? ''}` : null })), models: Object.keys(idx.models), base_urls: idx.base_urls.map((b) => b.value), authentication: idx.metadata.authentication, notes: idx.metadata.notes, file: '.seneed/index/api.json' };
          break;
        }
        case 'openapi': {
          const g = await api.generateOpenApi(args);
          res = { status: 'completed', file: g.file, paths: Object.keys(g.doc.paths).length, schemas: Object.keys(g.doc.components.schemas).length, warnings: g.validation.warnings };
          break;
        }
        case 'swagger': {
          const g = await api.generateSwagger(args);
          res = { status: 'completed', explorer: g.explorer, openapi: g.file, environments: g.environments, command: g.command, url: g.url };
          break;
        }
        case 'postman':
          res = { status: 'completed', ...(await api.generatePostman(args)) };
          break;
        case 'import':
          res = { status: 'completed', ...api.importContract({ projectRoot, file: r.params.path, as: r.flags.as, name: r.flags.name, force: Boolean(r.flags.force), op }) };
          break;
        case 'diff':
          res = { status: 'completed', ...(await api.diffCommand(args)) };
          break;
        case 'breaking':
          res = { status: 'completed', ...(await api.breakingCommand(args)) };
          break;
        case 'impact':
          res = { status: 'completed', ...(await api.impactCommand(args)) };
          break;
        case 'changelog':
          res = { status: 'completed', ...(await api.changelogCommand(args)) };
          break;
        case 'backend':
          res = await api.backendCommand({ ...args, folder: r.params.folder });
          break;
        case 'graphql':
          res = await api.graphqlCommand(args);
          break;
        case 'validate':
          res = api.validateCommand({ projectRoot, file: r.params.path });
          break;
      }
      if (savedDefault) res.saved_default = savedDefault;
      const execution = op.finish(res.status === 'invalid' ? 'completed' : res.status === 'skipped' ? 'skipped' : 'completed');
      writeExecution(projectRoot, execution, exists(path.join(projectRoot, KNOWLEDGE_DIR)));
      print({ ...res, execution }, apiText(r.operation, res));
      return res.status === 'invalid' ? 2 : 0;
    }
    if (r.group === 'ui') {
      const ui = await import('../modules/ui/index.mjs');
      const res = await ui.uiCommand({ projectRoot, registry: reg, op, operation: r.operation, params: r.params, flags: r.flags });
      if (savedDefault) res.saved_default = savedDefault;
      const execution = op.finish(res.status === 'skipped' ? 'skipped' : res.status === 'not_found' ? 'failed' : 'completed');
      writeExecution(projectRoot, execution, exists(path.join(projectRoot, KNOWLEDGE_DIR)));
      print({ ...res, execution }, ui.uiText(r.operation, res));
      return res.status === 'not_found' ? 1 : 0;
    }
    if (['test', 'upgrade', 'release'].includes(r.group)) {
      const args = { projectRoot, registry: reg, op, operation: r.operation, params: r.params, flags: r.flags };
      let res;
      let text;
      if (r.group === 'test') {
        const m = await import('../modules/testing/index.mjs');
        res = await m.testCommand(args);
        text = m.testText(r.operation, res);
      } else if (r.group === 'upgrade') {
        const m = await import('../modules/upgrade/index.mjs');
        res = await m.upgradeCommand(args);
        text = m.upgradeText(r.operation, res);
      } else {
        const m = await import('../modules/release/index.mjs');
        res = await m.releaseCommand(args);
        text = m.releaseText(res);
      }
      if (savedDefault) res.saved_default = savedDefault;
      const execution = op.finish(res.status === 'skipped' ? 'skipped' : res.status === 'not_found' ? 'failed' : 'completed');
      writeExecution(projectRoot, execution, exists(path.join(projectRoot, KNOWLEDGE_DIR)));
      print({ ...res, execution }, text);
      return res.status === 'not_found' ? 1 : 0;
    }
    if (r.group === 'plan') {
      const planning = await import('../modules/planning/index.mjs');
      if (r.operation === 'approve' && (!r.flags.by || r.flags.by === true)) r.flags.by = isGitAvailable() ? (runGit(projectRoot, ['config', 'user.name'], { allowFail: true }) ?? '').trim() : '';
      const res = await planning.planCommand({ projectRoot, registry: reg, op, operation: r.operation, params: r.params, flags: r.flags });
      if (savedDefault) res.saved_default = savedDefault;
      const execution = op.finish('completed');
      writeExecution(projectRoot, execution, true);
      print({ ...res, execution }, planning.planText(r.operation, res));
      return res.status === 'refused' ? 1 : 0;
    }
    if (r.group === 'review') {
      const { runReview } = await import('../modules/review/engine.mjs');
      const { report, contextBundle, choice } = await runReview({ projectRoot, registry: reg, route: r, op });
      if (choice) {
        printChoice(choice, r);
        // Nothing was reviewed: a CI gate must not pass.
        return r.flags['fail-on'] ? 2 : 0;
      }
      const s = reviewSummary(report, contextBundle);
      print(s, reviewText(s));
      const failOn = r.flags['fail-on'];
      if (failOn && failOn !== true && report.findings.some((f) => f.introduced_by_change !== false && SEVERITY_RANK[f.severity] >= SEVERITY_RANK[failOn])) return 3;
      return 0;
    }
  } catch (e) {
    if (e.choice) return printChoice(e.choice, r), 0;
    op.error(e.message);
    const execution = op.finish('failed');
    const failedStep = execution.steps.find((s) => s.status === 'failed');
    print({ status: 'failed', message: e.message, code: e.code ?? null, failed_step: failedStep?.name ?? null, execution }, `${r.group} failed${failedStep ? ` at step "${failedStep.name}"` : ''}: ${e.message}`);
    return 2;
  }
  fail(`Unhandled command ${command}`, 1);
}

function writeExecution(projectRoot, execution, enabled) {
  if (!enabled) return;
  const { valid } = validate('execution', execution);
  if (!valid) return;
  try {
    writeInside(projectRoot, `${KNOWLEDGE_DIR}/cache/executions/${execution.operation_id}.json`, JSON.stringify(execution, null, 2) + '\n');
  } catch {
    /* best effort */
  }
}

function apiText(op, res) {
  const L = [];
  switch (op) {
    case 'scan':
      L.push(`API scan: ${res.endpoints.length} endpoint(s), ${res.models.length} model(s) -> ${res.file}`);
      for (const e of res.endpoints) L.push(`  ${e.id.padEnd(40)} ${(e.feature ?? '-').padEnd(12)} req ${e.request ?? '-'}  res ${e.response ?? '-'}  [${e.confidence}]${e.unresolved.length ? '  unresolved: ' + e.unresolved.join('; ') : ''}`);
      if (res.base_urls.length) L.push(`base URLs: ${res.base_urls.join(', ')}`);
      if (res.authentication) L.push(`authentication: ${res.authentication.scheme} (${res.authentication.source.file}:${res.authentication.source.line})`);
      for (const n of res.notes ?? []) L.push(`note: ${n}`);
      break;
    case 'openapi':
      L.push(`OpenAPI written: ${res.file} (${res.paths} paths, ${res.schemas} schemas, valid)`);
      break;
    case 'swagger':
      L.push(`API explorer: ${res.explorer}`, `Run:  ${res.command}`, `Open: ${res.url}`);
      if (!res.environments) L.push('note: no api.environments configured; the explorer uses the servers in openapi.json.');
      break;
    case 'postman':
      L.push(`Postman: ${res.files.join(', ')} (${res.requests} requests; set {{baseUrl}} and {{token}} in Postman)`);
      break;
    case 'import':
      L.push(`Imported ${res.kind}${res.classification ? ` as ${res.classification}` : ''}: ${res.file}${res.endpoints != null ? ` (${res.endpoints} endpoints, ${res.models} models)` : ''}`);
      if (res.validation && !res.validation.valid) L.push(`source document has problems: ${res.validation.errors.join('; ')}`);
      for (const n of [...(res.notes ?? []), ...(res.note ? [res.note] : [])]) L.push(`note: ${n}`);
      break;
    case 'diff':
    case 'breaking':
    case 'impact':
    case 'changelog': {
      L.push(`${res.from}  ->  ${res.to}`);
      const s = res.summary;
      L.push(`breaking ${s.breaking} | potentially breaking ${s.potentially_breaking} | non-breaking ${s.non_breaking} | informational ${s.informational} | unknown ${s.unknown}`);
      const list = op === 'breaking' ? res.breaking : op === 'diff' ? res.changes : [];
      for (const c of list) L.push(`  ${c.id} ${c.classification.padEnd(21)} ${(c.endpoint ?? '').padEnd(34)} ${c.kind}${c.field ? ' ' + c.field : ''}`);
      if (op === 'impact') for (const r of res.impact) L.push(`  ${r.endpoint}: ${r.client_usage ? `${r.confirmed.length} file(s), features ${r.features.join(', ') || '-'}` : 'not used by the client'}`);
      L.push(...(res.reports ? [`Report to read: ${res.reports.human}`, `Full details: ${res.reports.markdown}`] : [`Report: ${res.files.join(', ')}`]));
      break;
    }
    case 'backend': {
      if (res.status === 'skipped') return res.message;
      const s = res.summary;
      L.push(`App against backend (${res.backend}): ${s.matched} of ${s.app_calls} call(s) match an endpoint; ${s.problems} problem(s), ${s.warnings} warning(s)`);
      for (const p of res.problems) L.push(`  ${p.severity === 'problem' ? 'FIX ' : 'LOOK'} ${p.endpoint}: ${p.message}  ${p.app ?? p.backend ?? ''}`);
      if (res.not_used.length) L.push(`not used by the app: ${res.not_used.length} endpoint(s)`);
      if (res.assumed_prefix) L.push(`note: the paths match when the app's base URL ends with ${res.assumed_prefix}`);
      for (const n of res.notes) L.push(`note: ${n}`);
      L.push(`Report to read: ${res.reports.human}`, `Full details: ${res.reports.markdown}`);
      break;
    }
    case 'graphql':
      if (res.status === 'skipped') return res.message;
      L.push(`${res.operations.length} GraphQL operation(s)${res.schema ? `, schema in ${res.schema.files.join(', ')}` : ''}`);
      for (const o of res.operations) L.push(`  ${o.type.padEnd(12)} ${(o.name ?? '(no name)').padEnd(28)} ${o.fields.join(', ')}  ${o.source}`);
      for (const p of res.problems) L.push(`  ${p.severity === 'problem' ? 'FIX ' : 'LOOK'} ${p.operation}: ${p.message}  ${p.source}`);
      for (const n of res.notes) L.push(`note: ${n}`);
      break;
    case 'validate':
      if (res.status === 'skipped') L.push(res.message);
      for (const r of res.results) L.push(`${r.valid ? 'valid  ' : 'INVALID'} ${r.file}${r.kind ? ` (${r.kind})` : ''}${r.errors.length ? '\n    - ' + r.errors.join('\n    - ') : ''}`);
      break;
  }
  return L.join('\n');
}

function docsText(r, res) {
  if (res.status === 'skipped') return `docs ${r.operation}: skipped: ${res.message}`;
  const lines = [`docs ${r.operation}: ${res.status} (output: ${res.output}/)`];
  if (res.written.length) lines.push(`written: ${res.written.join(', ')}`);
  if (res.unchanged.length) lines.push(`unchanged: ${res.unchanged.length} file(s)`);
  for (const s of res.skipped) lines.push(`skipped ${s.file}: ${s.reason}`);
  if (res.preserved.length) lines.push(`kept hand-edited sections: ${res.preserved.join(', ')}`);
  if (res.pending_ai) lines.push(`AI sections pending: ${res.pending_ai} (plan: ${res.plan})`);
  if (res.new_features?.length) lines.push(`features without docs: ${res.new_features.join(', ')} (run /seneed:docs feature <name>)`);
  for (const e of res.errors ?? []) lines.push(`error: ${e}`);
  for (const n of res.notes ?? []) lines.push(`note: ${n}`);
  return lines.join('\n');
}

function initText(res) {
  if (res.status !== 'completed') return `init: ${res.status}: ${res.message ?? ''}`;
  const lines = [`Initialized Seneed DevKit for ${res.project.name} (${res.project.domain}: ${res.project.technologies.join(', ')})`, ''];
  lines.push('Detected:');
  for (const [k, v] of Object.entries(res.facts.detected)) lines.push(`  ${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
  lines.push('Inferred (needs your confirmation):');
  for (const [k, v] of Object.entries(res.facts.inferred)) lines.push(`  ${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`);
  lines.push('Unknown:');
  for (const u of res.facts.unknown) lines.push(`  - ${u}`);
  lines.push('', `Written: ${res.written.join(', ') || 'nothing'}`);
  if (res.kept.length) lines.push(`Kept existing: ${res.kept.join(', ')}`);
  if (res.proposed_files.length) lines.push(`New proposals (existing files untouched): ${res.proposed_files.join(', ')}`);
  lines.push(res.gitignore_advice, '', 'Next:', ...res.next_steps.map((s, i) => `  ${i + 1}. ${s}`));
  return lines.join('\n');
}

main()
  .catch((e) => {
    if (e instanceof ExitRequest) return e.exitCode;
    print({ status: 'error', message: e.message, stack: process.env.SENEED_DEBUG ? e.stack : undefined }, `Seneed DevKit internal error: ${e.message}${process.env.SENEED_DEBUG ? `\n${e.stack}` : '\n(set SENEED_DEBUG=1 for a stack trace)'}`);
    return 2;
  })
  .then((code) => exitAfterOutput(code ?? 0));

export { tokenize };
