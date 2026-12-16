// What a planner must know about the whole project before asking the first question.
//
// Flutter, Android and iOS parts come from Seneed's own analysis. For any other part, such as a
// backend or a website, Seneed only knows that it is there: `read_yourself` names it, so the AI
// agent reads it instead of planning as if it did not exist.
import path from 'node:path';
import { fsReader, loadStandardsDoc, STANDARDS_PATH } from '../../core/configuration/config.mjs';
import { exists, readJson, walk } from '../../core/utilities/fs.mjs';
import { KNOWLEDGE_DIR } from '../../core/utilities/toolkit.mjs';
import { syncProject } from '../project-intelligence/scan.mjs';
import { scanApi } from '../api/index.mjs';
import { buildUi } from '../ui/index.mjs';

const MANIFESTS = { 'package.json': 'Node.js', 'go.mod': 'Go', 'pom.xml': 'Java (Maven)', 'build.gradle': 'Gradle', 'build.gradle.kts': 'Gradle', 'composer.json': 'PHP', 'requirements.txt': 'Python', 'pyproject.toml': 'Python', Gemfile: 'Ruby', 'Cargo.toml': 'Rust', 'mix.exs': 'Elixir' };
const SOURCE = /\.(dart|kts?|java|swift|m|mm|[cm]?[jt]sx?|vue|svelte|py|go|rb|php|cs|fs|rs|scala|ex|exs|sql|graphql|proto)$/i;
const SKIP = ['**/node_modules/**', '**/vendor/**', '**/build/**', '**/dist/**', '**/target/**', '**/.venv/**', '**/venv/**', '**/bin/**', '**/obj/**'];
const within = (root, file) => root === '.' || file.startsWith(`${root}/`);

export const hasSource = (projectRoot) => walk(projectRoot, { ignore: SKIP }).some((f) => SOURCE.test(f));

export async function projectContext({ projectRoot, registry, config, plan, op }) {
  await syncProject({ projectRoot, registry, config, op });
  const index = (name) => {
    try {
      return readJson(path.join(projectRoot, KNOWLEDGE_DIR, 'index', name));
    } catch {
      return null;
    }
  };
  // Seneed reads the routes of a Node.js backend, but not its logic: the agent still has to read that part itself.
  const analysed = (index('project.json')?.technologies ?? []).filter((t) => registry.technology(t.technology)?.domain !== 'backend');
  const notes = [];
  const attempt = async (what, fn) => {
    if (!analysed.length) return null;
    try {
      return await fn();
    } catch (e) {
      notes.push(`Seneed could not read the ${what}: ${e.message}`);
      return null;
    }
  };
  const api = await attempt('API calls', () => scanApi({ projectRoot, registry, op, write: false }));
  const ui = await attempt('screens', () => buildUi({ projectRoot, registry, op }));

  const files = walk(projectRoot, { ignore: SKIP });
  const roots = analysed.map((t) => t.root);
  const parts = new Map();
  for (const f of files) {
    const name = f.split('/').pop();
    const technology = MANIFESTS[name] ?? (/\.(csproj|fsproj)$/.test(name) ? '.NET' : null);
    const root = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '.';
    if (technology && !roots.some((r) => within(r, f)) && !parts.has(root)) parts.set(root, { root, technology, manifest: f });
  }
  const owned = (f) => roots.some((r) => within(r, f)) || [...parts.keys()].some((r) => within(r, f));
  const loose = [...new Set(files.filter((f) => SOURCE.test(f) && !owned(f)).map((f) => (f.includes('/') ? f.split('/')[0] : '.')))];
  for (const root of loose) parts.set(root, { root, technology: null, manifest: null });
  const others = [...parts.values()].map((p) => ({ ...p, source_files: files.filter((f) => SOURCE.test(f) && within(p.root, f)).length }));

  const stem = (w) => w.toLowerCase().replace(/(?:ies|es|s)$/, '');
  const split = (text) => String(text).replace(/([a-z])([A-Z])/g, '$1 $2').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2).map(stem);
  const words = new Set(split(`${plan.feature} ${plan.description ?? ''}`));
  const features = index('features.json')?.features ?? [];
  const related = features.filter((f) => split(f.id).some((w) => words.has(w)));
  const ids = new Set(related.map((f) => f.id));
  const standards = loadStandardsDoc(fsReader(projectRoot), STANDARDS_PATH).doc?.approval?.status ?? 'missing';
  const knowledge = ['context/project.md', 'context/architecture.md', 'context/business.md', ...[...ids].map((i) => `context/features/${i}.md`)].map((f) => `${KNOWLEDGE_DIR}/${f}`).filter((f) => exists(path.join(projectRoot, f)));
  if (analysed.length && standards !== 'approved') notes.push('The project standards are not approved. Run /seneed:init and /seneed:config approve first, so the plan follows rules your team agreed on.');

  return {
    analysed: analysed.map((t) => ({ technology: t.technology, root: t.root, role: t.role, architecture: t.architecture?.pattern ?? null })),
    read_yourself: others,
    features: features.map((f) => f.id),
    screens: (ui?.apps ?? []).flatMap((a) => a.screens.map((s) => ({ name: s.name, feature: s.feature, file: s.file }))).slice(0, 150),
    endpoints: (api?.endpoints ?? []).map((e) => e.id).slice(0, 150),
    related_features: related.map((f) => ({ id: f.id, paths: f.paths })),
    related_components: (index('components.json')?.components ?? []).filter((c) => ids.has(c.feature) && c.role).map((c) => ({ name: c.name, role: c.role, file: c.file })).slice(0, 60),
    related_endpoints: (api?.endpoints ?? []).filter((e) => ids.has(e.feature)).map((e) => e.id),
    documents: files.filter((f) => /(^|\/)(readme|architecture|contributing)[^/]*\.md$/i.test(f) || /(^|\/)(openapi|swagger)[^/]*\.(json|ya?ml)$/i.test(f)).slice(0, 30),
    knowledge,
    standards,
    notes,
  };
}
