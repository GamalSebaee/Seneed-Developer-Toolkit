// Deterministic AI-agent selection. Only agents relevant to the scope,
// technologies, changed files, filters and configuration are planned:
// never every agent for every review. By default one reviewer does all of it in one pass, because every extra
// reviewer reads the same code again; --deep plans one specialist for each subject. Risky code, such as locks, streams and
// encryption, also gets a specialist that reads only those files; --fast leaves it out.
import fs from 'node:fs';
import path from 'node:path';
import { stripCLike } from '../../core/utilities/source.mjs';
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
  return hit ? { label: label(hit), agent: hit.prompt_file ? roleName(hit) : hit.agent, entry: hit } : null;
}

export const missingReviewers = (planned, completed) => [...new Set(planned.filter((a) => a.agent !== 'seneed:findings-validator').map(label))].filter((x) => !completed.includes(x));

/** An agent of a technology: registered with Claude Code, or (in an external pack) a prompt for a general one. */
function platformAgent(tech, name, file) {
  const bundled = fs.existsSync(path.join(tech.dir, '..', '..', '..', 'agents', `${name}.md`));
  return { agent: bundled ? `seneed:${name}` : 'general-purpose', promptFile: bundled ? null : file };
}

/** The specialists of a technology whose signs are in the changed app code: [{ specialist, files }], files with their changed tests. */
function riskyCode(tech, files, { changedCode, contentOf }) {
  const isTest = (p) => tech.adapter?.isTestFile?.(p) ?? false;
  const code = new Map();
  const codeOf = (p) => {
    // Line by line: a changed line can open a comment or a text that its end is not part of the change.
    if (!code.has(p)) code.set(p, changedCode(p).split('\n').filter((l) => !/^\s*\*/.test(l)).map((l) => stripCLike(l)).join('\n'));
    return code.get(p);
  };
  return (tech.descriptor.review_specialists ?? []).flatMap((specialist) => {
    const signs = specialist.changed_code.map((x) => new RegExp(x));
    // Test doubles often use these signs harmlessly, so tests do not start it.
    const risky = files.filter((p) => !isTest(p) && signs.some((s) => s.test(codeOf(p))));
    const names = risky.map((p) => path.posix.basename(p, path.posix.extname(p)));
    const tests = risky.length ? files.filter((p) => isTest(p) && names.some((n) => p.includes(n) || contentOf(p).includes(n))) : [];
    return risky.length ? [{ specialist, files: [...risky, ...tests], risky: risky.length }] : [];
  });
}

export function selectAgents({ registry, techs, categories, filters, reviewable, config, projectRoot, deep = false, fast = false, sizeOf = () => 0, changedCode = () => '', contentOf = () => '' }) {
  const notes = [];
  let agents = [];
  const source = reviewable.filter((f) => f.technology && (registry.technology(f.technology)?.descriptor.source_extensions ?? []).some((e) => f.path.endsWith(e)));
  const all = reviewable.map((f) => f.path);
  const want = (c) => categories.includes(c);
  const noFilter = filters.length === 0;
  const add = (agent, focus, files, reason, { promptFile = null, maxFiles = MAX_FILES_PER_AGENT, specialist = null } = {}) => {
    const batches = batch(files, sizeOf, maxFiles);
    batches.forEach((b, i) => {
      const a = { agent, focus, files: b, reason, batch: batches.length > 1 ? `${i + 1}/${batches.length}` : null, ...(promptFile ? { prompt_file: promptFile } : {}), ...(specialist ? { specialist } : {}) };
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
    const focus = noFilter ? ['lifecycle', 'error_handling', 'localization', 'accessibility', 'tests', 'documentation', 'framework_usage'] : filters.filter((f) => ['architecture', 'performance', 'tests', 'api'].includes(f));
    if (!focus.length) continue;
    const tech = registry.technology(t);
    const { agent, promptFile } = platformAgent(tech, `${t}-reviewer`, (tech.agents ?? [])[0]);
    add(agent, focus, files, `${tech.name} files changed.`, { promptFile });
  }
  if (want('tests') && !techs.length && source.length) notes.push('Test review needs a technology adapter; none matched the changed files.');

  // With --deep the specialists for each subject already read this code.
  const wantSpecialist = agents.length && !deep;

  // One reviewer with all the subjects. A single specialist stays: its instructions fit better.
  if (!deep && new Set(agents.map(roleName)).size > 1) {
    const focus = [...new Set(agents.flatMap((a) => a.focus))];
    const files = new Set(agents.flatMap((a) => a.files));
    agents = [];
    add('seneed:code-reviewer', focus, all.filter((p) => files.has(p)), 'One reviewer checks every subject in one pass. --deep uses one specialist for each subject.', { maxFiles: MAX_FILES_ONE_REVIEWER });
  }

  // Two technologies, such as Flutter and its Android folder, can need the same specialist: then one reads the files of both.
  const extra = new Map();
  for (const t of wantSpecialist ? techs : []) {
    const tech = registry.technology(t);
    for (const { specialist: s, files, risky } of riskyCode(tech, source.filter((f) => f.technology === t).map((f) => f.path), { changedCode, contentOf })) {
      if (!noFilter && !filters.includes(s.filter)) continue;
      const file = path.join(tech.dir, s.agent);
      const who = s.agent.startsWith('seneed:') ? { agent: s.agent, promptFile: null } : platformAgent(tech, path.basename(file, '.md'), file);
      const role = roleName({ agent: who.agent, prompt_file: who.promptFile });
      // "review security" already has the security reviewer, with all files.
      if (agents.some((a) => roleName(a) === role)) continue;
      const same = extra.get(role) ?? { ...who, id: s.id, focus: [], files: [], risky: 0 };
      extra.set(role, { ...same, focus: [...new Set([...same.focus, ...s.focus])], files: [...same.files, ...files], risky: same.risky + risky });
    }
  }
  for (const { agent, promptFile, id, focus, files, risky } of extra.values()) {
    if (fast) notes.push(`--fast: the ${id} reviewer was left out, although ${risky} changed file(s) have risky ${id} code.`);
    else add(agent, focus, files, `${risky} changed file(s) have risky ${id} code. Reads only those and their changed tests.`, { promptFile, specialist: id });
  }

  if (agents.length) agents.push({ agent: 'seneed:findings-validator', focus: ['validation'], files: [], reason: 'Checks only the critical, high and uncertain findings, after Seneed validated all of them.' });
  return { agents, notes, businessDocumented: documented };
}
