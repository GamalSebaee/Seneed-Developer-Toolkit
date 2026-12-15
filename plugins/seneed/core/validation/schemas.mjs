// JSON Schema validation for every Seneed document (config, standards, packs,
// rules, reports, execution results). Schemas live in <plugin>/schemas.
import fs from 'node:fs';
import path from 'node:path';
import { Ajv } from '../../scripts/vendor/deps.mjs';
import { PLUGIN_ROOT } from '../utilities/toolkit.mjs';

let ajv;

function instance() {
  if (ajv) return ajv;
  ajv = new Ajv({ allErrors: true, strict: false, allowUnionTypes: true });
  const dir = path.join(PLUGIN_ROOT, 'schemas');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.schema.json'))) {
    ajv.addSchema(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  }
  return ajv;
}

export const SCHEMA_IDS = {
  config: 'seneed/config',
  standards: 'seneed/standards',
  pack: 'seneed/pack',
  technology: 'seneed/technology',
  rule: 'seneed/rule',
  finding: 'seneed/finding',
  report: 'seneed/review-report',
  reviewBaseline: 'seneed/review-baseline',
  execution: 'seneed/execution',
  projectIndex: 'seneed/project-index',
  aiFindings: 'seneed/ai-findings',
  apiIndex: 'seneed/api-index',
  featurePlan: 'seneed/feature-plan',
  planDetails: 'seneed/plan-details',
  planTasks: 'seneed/plan-tasks',
};

function formatError(e) {
  const where = e.instancePath ? e.instancePath.replace(/^\//, '').replace(/\//g, '.') : '(root)';
  switch (e.keyword) {
    case 'additionalProperties':
      return `${where}: unknown property "${e.params.additionalProperty}"`;
    case 'enum':
      return `${where}: must be one of ${e.params.allowedValues.map((v) => JSON.stringify(v)).join(', ')}`;
    case 'required':
      return `${where}: missing required property "${e.params.missingProperty}"`;
    case 'const':
      return `${where}: must be ${JSON.stringify(e.params.allowedValue)}`;
    case 'pattern':
      if (e.instancePath.startsWith('/output/')) return `${where}: must be a folder inside the project, for example docs/design`;
      return `${where}: ${e.message}`;
    default:
      return `${where}: ${e.message}`;
  }
}

/** Validates `data` against a named schema. Returns { valid, errors: string[] }. */
export function validate(schemaName, data) {
  const id = SCHEMA_IDS[schemaName] ?? schemaName;
  const fn = instance().getSchema(id);
  if (!fn) throw new Error(`Unknown schema: ${schemaName}`);
  const valid = fn(data);
  const errors = valid ? [] : [...new Set(fn.errors.filter((e) => e.keyword !== 'if').map(formatError))];
  return { valid, errors };
}

export function assertValid(schemaName, data, label) {
  const { valid, errors } = validate(schemaName, data);
  if (!valid) {
    const err = new Error(`${label ?? schemaName} is invalid:\n  - ${errors.join('\n  - ')}`);
    err.code = 'E_SCHEMA';
    err.details = errors;
    throw err;
  }
  return data;
}
