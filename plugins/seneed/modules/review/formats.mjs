// Review reports for other tools: SARIF 2.1.0 (GitHub code scanning, IDEs) and GitHub Actions
// annotations. Pre-existing findings are left out: both formats are for what needs attention now.
import { toolkitVersion } from '../../core/utilities/toolkit.mjs';
import { findingFingerprint } from './baseline.mjs';

const LEVEL = { critical: 'error', high: 'error', medium: 'warning', low: 'note', info: 'note' };
const SECURITY_SCORE = { critical: '9.5', high: '8.0', medium: '5.5', low: '3.0', info: '1.0' };
const HOMEPAGE = 'https://github.com/GamalSebaee/Seneed-Developer-Toolkit';

const level = (f) => (f.kind === 'clarification' ? 'note' : LEVEL[f.severity]);
const ruleIdOf = (f) => f.rule_id ?? `seneed/${f.source}/${f.category}`;
const relevant = (report) => report.findings.filter((f) => f.introduced_by_change !== false);
const repoPath = (prefix, file) => (prefix ? `${prefix}/${file}` : file);

function messageOf(f) {
  return [f.title, f.description, f.suggested_fix ? `Suggested fix: ${f.suggested_fix}` : null].filter(Boolean).join('\n\n');
}

/**
 * prefix: path of the project inside its repository ('' at the root).
 * Returns { sarif, omitted }: findings about the whole project have no file, which code scanning requires.
 */
export function toSarif(report, { registry, prefix = '' } = {}) {
  const rules = new Map();
  const results = [];
  let omitted = 0;
  for (const f of relevant(report)) {
    if (!f.file) {
      omitted++;
      continue;
    }
    const id = ruleIdOf(f);
    if (!rules.has(id)) {
      const rule = f.rule_id ? registry?.rules.get(f.rule_id) : null;
      const name = rule?.name ?? `${f.category} (${f.source})`;
      rules.set(id, {
        id,
        shortDescription: { text: name },
        fullDescription: { text: rule?.description ?? name },
        defaultConfiguration: { level: LEVEL[rule?.severity ?? f.severity] },
        helpUri: HOMEPAGE,
        properties: { tags: [f.category], ...(f.category === 'security' ? { 'security-severity': SECURITY_SCORE[rule?.severity ?? f.severity] } : {}) },
      });
    }
    results.push({
      ruleId: id,
      ruleIndex: [...rules.keys()].indexOf(id),
      level: level(f),
      message: { text: messageOf(f) },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: repoPath(prefix, f.file).split('/').map(encodeURIComponent).join('/'), uriBaseId: '%SRCROOT%' },
            region: { startLine: f.line ?? 1, ...(f.line && f.end_line ? { endLine: f.end_line } : {}) },
          },
        },
      ],
      partialFingerprints: { 'seneedFinding/v1': findingFingerprint(f) },
      properties: { id: f.id, kind: f.kind, severity: f.severity, confidence: f.confidence, source: f.source },
    });
  }
  return {
    sarif: {
      $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
      version: '2.1.0',
      runs: [{ tool: { driver: { name: 'Seneed DevKit', version: toolkitVersion(), informationUri: HOMEPAGE, rules: [...rules.values()] } }, columnKind: 'utf16CodeUnits', results }],
    },
    omitted,
  };
}

// File names and titles come from the reviewed code: escaping keeps them from starting another workflow command.
const escapeData = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (s) => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
const COMMAND = { error: 'error', warning: 'warning', note: 'notice' };

/** GitHub Actions workflow commands (::error file=...), most severe first. They need no token permissions. */
export function toAnnotations(report, { prefix = '' } = {}) {
  return relevant(report)
    .map((f) => {
      const props = [];
      if (f.file) props.push(`file=${escapeProperty(repoPath(prefix, f.file))}`, `line=${f.line ?? 1}`);
      if (f.file && f.line && f.end_line) props.push(`endLine=${f.end_line}`);
      props.push(`title=${escapeProperty(`Seneed ${f.severity}: ${f.title}`)}`);
      return `::${COMMAND[level(f)]} ${props.join(',')}::${escapeData([f.description || f.title, f.suggested_fix ? `Suggested fix: ${f.suggested_fix}` : null, f.rule_id].filter(Boolean).join('\n'))}`;
    })
    .join('\n');
}
