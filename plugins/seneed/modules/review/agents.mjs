// Deterministic AI-agent selection. Only agents relevant to the scope,
// technologies, changed files, filters and configuration are planned:
// never every agent for every review. By default one reviewer does all of it in one pass, because every extra
// reviewer reads the same code again; --deep plans one specialist for each subject.
import fs from 'node:fs';
import path from 'node:path';
import { KNOWLEDGE_DIR } from '../../core/utilities/toolkit.mjs';

const MAX_FILES_PER_AGENT = 40;
const MAX_FILES_ONE_REVIEWER = 80;
/** About 50,000 tokens of code for one reviewer. More goes to another one, which reads only its own part. */
const MAX_CHARS_PER_AGENT = 180_000;
const NETWORK_HINT = /(api|remote|network|client|http|dio|retrofit|service|datasource|data_source|endpoint|graphql)/i;

export function businessDocumented(projectRoot) {
  const p = path.join(projectRoot, KNOWLEDGE_DIR, 'context', 'business.md');
  const featuresDir = path.join(projectRoot, KNOWLEDGE_DIR, 'context', 'features');
  const hasBusiness = fs.existsSync(p) && !/Status: \*\*not provided\*\*/.test(fs.readFileSync(p, 'utf8'));
  const hasFeatures = fs.existsSync(featuresDir) && fs.readdirSync(featuresDir).some((f) => f.endsWith('.md'));
  return hasBusiness || hasFeatures;
}

function batch(files, sizeOf, maxFiles) {
  const out = [];
  let size = 0;
  for (const f of files) {
    const s = sizeOf(f);
    if (!out.length || out.at(-1).length >= maxFiles || size + s > MAX_CHARS_PER_AGENT) {
      out.push([]);
      size = 0;
    }
    out.at(-1).push(f);
    size += s;
  }
  return out;
}

const shortName = (agent) => agent.replace(/^seneed:/, '');
const roleName = (a) => (a.prompt_file ? path.basename(a.prompt_file, '.md') : shortName(a.agent));
/** How a planned reviewer is called in the report. */
const label = (a) => `${a.prompt_file ? roleName(a) : a.agent}${a.batch ? ` (part ${a.batch})` : ''}`;

/**
 * The planned reviewer that a result belongs to. Agents write their name with or without "seneed:", and several parts of
 * one reviewer can all use the plain name: then the next part without a result is meant.
 */
export function plannedReviewer(planned, name, completed = []) {
  const short = shortName(String(name ?? ''));
  const reviewers = planned.filter((a) => a.agent !== 'seneed:findings-validator');
  const same = reviewers.filter((a) => [roleName(a), shortName(a.agent)].includes(short));
  const hit = reviewers.find((a) => a.batch && a.result_name === short) ?? same.find((a) => !completed.includes(label(a))) ?? same[0];
  return hit ? { label: label(hit), agent: hit.prompt_file ? roleName(hit) : hit.agent } : null;
}

export const missingReviewers = (planned, completed) => [...new Set(planned.filter((a) => a.agent !== 'seneed:findings-validator').map(label))].filter((x) => !completed.includes(x));

export function selectAgents({ registry, techs, categories, filters, reviewable, config, projectRoot, deep = false, sizeOf = () => 0 }) {
  const notes = [];
  let agents = [];
  const source = reviewable.filter((f) => f.technology && (registry.technology(f.technology)?.descriptor.source_extensions ?? []).some((e) => f.path.endsWith(e)));
  const all = reviewable.map((f) => f.path);
  const want = (c) => categories.includes(c);
  const noFilter = filters.length === 0;
  const add = (agent, focus, files, reason, { promptFile = null, maxFiles = MAX_FILES_PER_AGENT } = {}) => {
    const batches = batch(files, sizeOf, maxFiles);
    batches.forEach((b, i) => {
      const a = { agent, focus, files: b, reason, batch: batches.length > 1 ? `${i + 1}/${batches.length}` : null, ...(promptFile ? { prompt_file: promptFile } : {}) };
      agents.push({ ...a, result_name: `${roleName(a)}${a.batch ? `-${i + 1}` : ''}` });
    });
  };

  if (!source.length && !all.length) return { agents, notes: ['No reviewable files: AI review not needed.'], businessDocumented: false };
  if (filters.length === 1 && filters[0] === 'style') {
    return { agents, notes: ['Style reviews are fully deterministic; no AI agents were planned.'], businessDocumented: false };
  }

  if (want('architecture') && source.length) add('seneed:architecture-reviewer', ['architecture', 'structure', 'maintainability'], source.map((f) => f.path), 'Source files changed; checks layering and design beyond deterministic rules.');
  if (want('security') && all.length) add('seneed:security-reviewer', ['security'], all, 'Security review of all changed files.');
  if (want('performance') && source.length) add('seneed:performance-reviewer', ['performance', 'resource_management', 'concurrency'], source.map((f) => f.path), 'Source files changed.');

  const documented = businessDocumented(projectRoot);
  if (want('business')) {
    if (documented || filters.includes('business')) add('seneed:business-reviewer', ['business'], source.map((f) => f.path), documented ? 'Approved business knowledge exists.' : 'Business review requested without documented rules: the agent reports clarification needs only.');
    else notes.push('Business review skipped: no approved business knowledge in .seneed/context (business.md is not provided). Document rules to enable it.');
  }

  if (want('api')) {
    const apiFiles = source.filter((f) => NETWORK_HINT.test(f.path)).map((f) => f.path);
    if (filters.includes('api') ? source.length : apiFiles.length) add('seneed:api-analyzer', ['api'], filters.includes('api') ? source.map((f) => f.path) : apiFiles, 'Networking/API integration code changed.');
  }

  // Platform-specific reviewers: technology reasoning (lifecycle, concurrency, framework misuse, tests).
  for (const t of techs) {
    const files = source.filter((f) => f.technology === t).map((f) => f.path);
    if (!files.length) continue;
    const focus = noFilter ? ['lifecycle', 'error_handling', 'localization', 'accessibility', 'tests', 'framework_usage'] : filters.filter((f) => ['architecture', 'performance', 'tests', 'api'].includes(f));
    if (!focus.length) continue;
    const tech = registry.technology(t);
    const agentFile = (tech.agents ?? [])[0];
    const name = `seneed:${t}-reviewer`;
    const bundled = fs.existsSync(path.join(registry.technology(t).dir, '..', '..', '..', 'agents', `${t}-reviewer.md`));
    add(bundled ? name : 'general-purpose', focus, files, `${tech.name} files changed.`, { promptFile: bundled ? null : agentFile });
  }
  if (want('tests') && !techs.length && source.length) notes.push('Test review needs a technology adapter; none matched the changed files.');

  // One reviewer with all the subjects. A single specialist stays: its instructions fit better.
  if (!deep && new Set(agents.map(roleName)).size > 1) {
    const focus = [...new Set(agents.flatMap((a) => a.focus))];
    const files = new Set(agents.flatMap((a) => a.files));
    agents = [];
    add('seneed:code-reviewer', focus, all.filter((p) => files.has(p)), 'One reviewer checks every subject in one pass. --deep uses one specialist for each subject.', { maxFiles: MAX_FILES_ONE_REVIEWER });
  }

  if (agents.length) agents.push({ agent: 'seneed:findings-validator', focus: ['validation'], files: [], reason: 'Checks only the critical, high and uncertain findings, after Seneed validated all of them.' });
  return { agents, notes, businessDocumented: documented };
}
