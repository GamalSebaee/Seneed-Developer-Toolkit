#!/usr/bin/env node
// Builds modules/basic/SENEED-BASIC.md: basic mode in one self-contained file, for agents other than the
// Claude Code plugin and for people without Node.js or npm. Generated from the files the plugin uses
// (modules/basic, pack rules, review agents), so both versions stay the same.
// Usage: node scripts/build-basic.mjs [--check]   (--check exits 1 when the file is out of date)
import fs from 'node:fs';
import path from 'node:path';
import { loadRegistry } from '../core/registry/registry.mjs';
import { PLUGIN_ROOT } from '../core/utilities/toolkit.mjs';
import { YAML } from './vendor/deps.mjs';

const OUT = path.join(PLUGIN_ROOT, 'modules', 'basic', 'SENEED-BASIC.md');
const load = (rel) => fs.readFileSync(path.join(PLUGIN_ROOT, rel), 'utf8').replace(/\r\n/g, '\n').trim();

/** Adds `n` levels to headings, leaving code blocks alone. */
function nest(text, n) {
  let fenced = false;
  return text
    .split('\n')
    .map((l) => {
      if (/^\s*```/.test(l)) fenced = !fenced;
      return !fenced && /^#+ /.test(l) ? '#'.repeat(n) + l : l;
    })
    .join('\n');
}

function replaceOnce(text, pairs, name) {
  for (const [from, to] of pairs) {
    if (!text.includes(from)) throw new Error(`${name}: text to adapt not found, update build-basic.mjs: ${from}`);
    text = text.replaceAll(from, to);
  }
  return text;
}

const mode = load('modules/basic/mode.md');
const section = (from, to) => mode.slice(mode.indexOf(from), to ? mode.indexOf(to) : undefined).trim();
const command = replaceOnce(
  section('## 3. Run the command', '## 4. Rules').replace('## 3. Run the command', '## Which command'),
  [
    [', with the descriptions in `$PLUGIN/schemas/config.schema.json`', ''],
    ['Read `$PLUGIN/modules/basic/init.md` and follow it', 'Follow "Part: init"'],
    ['Read `$PLUGIN/modules/basic/review.md` and follow it', 'Follow "Part: review"'],
    ['Read `$PLUGIN/modules/basic/docs.md` and follow it', 'Follow "Part: docs"'],
    ['in `init.md`', 'in "Part: init"'],
    ['Check it against `$PLUGIN/schemas/config.schema.json` before saving', 'Use only keys shown in "Part: init"'],
    ['Compare both YAML files with the schemas in `$PLUGIN/schemas/` and list what does not match', 'Check that both YAML files are well formed and use only the keys shown in "Part: init"'],
  ],
  'mode.md',
);
const rulesForAll = replaceOnce(
  section('## 4. Rules for everything').replace('## 4. Rules for everything in basic mode', '## Rules for everything'),
  [['When Node.js is installed later, every\ncommand switches to full mode by itself and uses the same approved standards.', 'After installing\nNode.js, run the two commands from "Before the first command": full mode uses the same approved standards.']],
  'mode.md',
);
const init = replaceOnce(load('modules/basic/init.md'), [['Use only keys that appear above or in `$PLUGIN/schemas/standards.schema.json` and\n`$PLUGIN/schemas/config.schema.json`: full mode', 'Use only keys that appear above: full mode']], 'init.md');
const review = replaceOnce(
  load('modules/basic/review.md'),
  [
    ['Use\n  `$PLUGIN/packs/mobile/<technology>/defaults/standards.yaml` and say so.', 'Use the\n  defaults in "Appendix: rules" and say so.'],
    ['- Rule definitions: `$PLUGIN/packs/common/rules/common.yaml`,\n  `$PLUGIN/packs/mobile/shared/rules/mobile.yaml` and\n  `$PLUGIN/packs/mobile/<technology>/rules/<technology>.yaml`. Use their ids and severities.', '- Rule definitions: "Appendix: rules". Use their ids and severities.'],
    ['with the role table in\n   `$PLUGIN/modules/basic/init.md`.', 'with the role table in\n   "Part: init".'],
    ['see the rule files for the others', 'see the appendix for the others'],
    ['also apply the other rules in their rule files.', 'also apply the other rules in the appendix.'],
    ['Otherwise read the numbered **Process** in each file that\nfits the filters and the changed files, and apply it yourself: `architecture-reviewer.md`,\n`security-reviewer.md`, `business-reviewer.md`, `performance-reviewer.md`, `api-analyzer.md`, and\n`<technology>-reviewer.md`, all in `$PLUGIN/agents/`. Ignore what they say about the context bundle,\ndeterministic findings and JSON output: those exist only in full mode.', 'Otherwise apply each checklist in\n"Appendix: review checklists" that fits the filters and the changed files. Ignore what they say about the\ncontext bundle and deterministic findings: those exist only in full mode.'],
  ],
  'review.md',
);
const docs = load('modules/basic/docs.md');

const reg = await loadRegistry();
const cell = (s) => String(s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim();
const ruleTable = (rules) => ['| Rule | Severity | Category | Mandatory | What it requires |', '|---|---|---|---|---|', ...rules.map((r) => `| ${r.id} | ${r.severity} | ${r.category} | ${r.mandatory ? 'yes' : 'no'} | **${cell(r.name)}.** ${cell(r.description)}${r.guidance ? ` ${cell(r.guidance)}` : ''} |`)].join('\n');
const all = [...reg.rules.values()];
const techs = [...reg.technologies.values()];
const owner = (r) => techs.find((t) => r.id.startsWith(`${t.id.toUpperCase()}-`))?.id ?? null;
const rulesAppendix = [
  '## Appendix: rules',
  '### All technologies',
  ruleTable(all.filter((r) => !owner(r))),
  ...techs.flatMap((t) => [`### ${t.name}`, `Defaults when no standards are approved:`, '```yaml\n' + YAML.stringify({ naming: YAML.parse(fs.readFileSync(t.defaultStandardsPath, 'utf8')).naming }).trim() + '\n```', ruleTable(all.filter((r) => owner(r) === t.id))]),
].join('\n\n');

function checklist(file) {
  const body = load(`agents/${file}.md`).replace(/^---\n[\s\S]*?\n---\n/, '').split('## Output contract')[0];
  const start = body.search(/^\*\*(Process|Look for)/m);
  if (start < 0) throw new Error(`agents/${file}.md: no Process or Look for section`);
  return body.slice(start).split(/^\*\*Limitations/m)[0].trim();
}
const CHECKLISTS = { 'architecture-reviewer': 'Architecture', 'security-reviewer': 'Security', 'business-reviewer': 'Business rules', 'performance-reviewer': 'Performance', 'api-analyzer': 'API use', 'flutter-reviewer': 'Flutter', 'android-reviewer': 'Android', 'ios-reviewer': 'iOS', 'node-reviewer': 'Node.js backend' };
const checklists = ['## Appendix: review checklists', ...Object.entries(CHECKLISTS).map(([f, title]) => `### ${title}\n\n${checklist(f)}`)].join('\n\n');

const part = (name, text) => `## Part: ${name}\n\n${nest(text.replace(/^# .*\n+/, ''), 1)}`;
const body = ['<!-- Generated by Seneed DevKit (scripts/build-basic.mjs). Do not edit: download a new copy to update. -->', load('modules/basic/portable-intro.md'), command, rulesForAll, part('init', init), part('review', review), part('docs', docs), rulesAppendix, checklists].join('\n\n') + '\n';
const leftover = body.match(/\$PLUGIN|CLAUDE_PLUGIN_ROOT|Claude Code\b(?! plugin)/);
if (leftover) throw new Error(`SENEED-BASIC.md still mentions ${leftover[0]}: adapt it in build-basic.mjs`);

const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : null;
if (current === body) console.log('SENEED-BASIC.md up to date');
else if (process.argv.includes('--check')) {
  console.error('SENEED-BASIC.md is out of date. Run: node plugins/seneed/scripts/build-basic.mjs');
  process.exit(1);
} else {
  fs.writeFileSync(OUT, body);
  console.log(`SENEED-BASIC.md written (${Math.round(body.length / 1024)} KB)`);
}
