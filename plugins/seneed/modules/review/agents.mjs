// Deterministic AI-agent selection. Only agents relevant to the scope,
// technologies, changed files, filters and configuration are planned:
// never every agent for every review.
import fs from 'node:fs';
import path from 'node:path';
import { KNOWLEDGE_DIR } from '../../core/utilities/toolkit.mjs';

const MAX_FILES_PER_AGENT = 40;
const NETWORK_HINT = /(api|remote|network|client|http|dio|retrofit|service|datasource|data_source|endpoint|graphql)/i;

function businessDocumented(projectRoot) {
  const p = path.join(projectRoot, KNOWLEDGE_DIR, 'context', 'business.md');
  const featuresDir = path.join(projectRoot, KNOWLEDGE_DIR, 'context', 'features');
  const hasBusiness = fs.existsSync(p) && !/Status: \*\*not provided\*\*/.test(fs.readFileSync(p, 'utf8'));
  const hasFeatures = fs.existsSync(featuresDir) && fs.readdirSync(featuresDir).some((f) => f.endsWith('.md'));
  return hasBusiness || hasFeatures;
}

function batch(files) {
  const out = [];
  for (let i = 0; i < files.length; i += MAX_FILES_PER_AGENT) out.push(files.slice(i, i + MAX_FILES_PER_AGENT));
  return out;
}

export function selectAgents({ registry, techs, categories, filters, reviewable, config, projectRoot }) {
  const notes = [];
  const agents = [];
  const source = reviewable.filter((f) => f.technology && (registry.technology(f.technology)?.descriptor.source_extensions ?? []).some((e) => f.path.endsWith(e)));
  const all = reviewable.map((f) => f.path);
  const want = (c) => categories.includes(c);
  const noFilter = filters.length === 0;
  const add = (agent, focus, files, reason) => {
    const batches = batch(files);
    batches.forEach((b, i) => agents.push({ agent, focus, files: b, reason, batch: batches.length > 1 ? `${i + 1}/${batches.length}` : null }));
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
    add(bundled ? name : 'general-purpose', focus, files, `${tech.name} files changed.`);
    if (!bundled && agentFile) agents.at(-1).prompt_file = agentFile;
  }
  if (want('tests') && !techs.length && source.length) notes.push('Test review needs a technology adapter; none matched the changed files.');

  if (agents.length) agents.push({ agent: 'seneed:findings-validator', focus: ['validation'], files: [], reason: 'Validates every AI finding against the source before it is merged.' });
  return { agents, notes, businessDocumented: documented };
}
