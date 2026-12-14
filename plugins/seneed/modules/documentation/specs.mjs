// Document catalogue. Each document has sections that are either
//  - deterministic: rendered from facts here, with the source files they rely on, or
//  - ai: written by the documentation-writer agent from a brief and listed sources.
// Business content is always labelled Approved / Observed / Inferred / Unknown.
import { featureFiles, importGraph, implementsEdges, flowRolesOnly, roleRank } from './facts.mjs';
import { getPath } from '../../core/configuration/config.mjs';

const code = (lang, text) => '```' + lang + '\n' + text + '\n```';
const tick = (s) => '`' + s + '`';
const mid = (s) => s.replace(/[^A-Za-z0-9_]/g, '_');
const table = (head, rows) => (rows.length ? [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map((c) => String(c ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ')).join(' | ')} |`)].join('\n') : '_None found._');
// Embedded hosts (android/ and ios/ of a Flutter app) are built by the main technology: no separate setup.
const plat = (facts) => Object.values(facts.platform).filter((p) => p.component.role !== 'embedded_host');
const mainPlat = (facts) => plat(facts).find((p) => p.component.role !== 'embedded_host') ?? plat(facts)[0] ?? null;
const sec = (id, title, render) => ({ id, title, kind: 'deterministic', render });
const ai = (id, title, brief, sources, opts = {}) => ({ id, title, kind: 'ai', brief, sources, ...opts });
const LABELS = 'Label every statement as **Approved** (only when it comes from .seneed/context), **Observed** (implemented in code you cite), **Inferred** (likely, not confirmed) or **Unknown**. Never present Observed or Inferred behaviour as a requirement.';

function sourcesOfFeature(facts, id) {
  return featureFiles(facts, id).map((f) => f.path);
}

function libsRows(facts) {
  return facts.dependencies.flatMap((d) => Object.entries(d.categories ?? {}).map(([cat, v]) => [cat.replace(/_/g, ' '), v.join(', '), d.technology]));
}

function tree(facts, depth = 4) {
  const roots = facts.components.filter((c) => c.role !== 'embedded_host');
  const paths = Object.keys(facts.files).filter((p) => !facts.files[p].generated);
  const dirs = new Set();
  for (const p of paths) {
    const parts = p.split('/').slice(0, -1);
    for (let i = 1; i <= Math.min(parts.length, depth); i++) dirs.add(parts.slice(0, i).join('/'));
  }
  const hosts = new Set(facts.components.filter((c) => c.role === 'embedded_host').map((c) => c.root));
  const lines = [];
  const sorted = [...dirs].filter((d) => ![...hosts].some((h) => d.startsWith(h + '/'))).sort();
  for (const d of sorted) {
    const parts = d.split('/');
    const count = paths.filter((p) => p.startsWith(d + '/') && p.split('/').length === parts.length + 1).length;
    lines.push(`${'  '.repeat(parts.length - 1)}${parts.at(-1)}/${count ? `  (${count} file${count > 1 ? 's' : ''})` : ''}${hosts.has(d) ? '  [native host]' : ''}`);
  }
  return { text: lines.join('\n') || '(empty)', sources: roots.map((r) => (r.root === '.' ? 'pubspec.yaml' : r.root)) };
}

function standardsMd(facts) {
  const out = [];
  const status = facts.standardsStatus;
  out.push(status === 'approved' ? '_Source: approved `.seneed/standards.yaml`._' : `> ⚠️ The project standards are **${status}** (not approved). Below are the toolkit and pack defaults currently enforced. See \`.seneed/standards.yaml\`.`);
  for (const t of facts.techs) {
    const s = facts.standards.forTechnology(t);
    out.push('', `### ${facts.registry.technology(t).name}`);
    const n = s.naming ?? {};
    out.push(table(['Element', 'Convention'], [['Files', n.files], ['Directories', n.directories], ['Types', n.classes], ['Methods', n.methods], ['Variables', n.variables]].filter((r) => r[1])));
    if (n.suffixes && Object.keys(n.suffixes).length) out.push('', '**Required suffixes**', '', table(['Component', 'File must end with'], Object.entries(n.suffixes).map(([k, v]) => [k, tick(v)])));
    if (n.forbidden_suffixes?.length) out.push('', `**Forbidden suffixes:** ${n.forbidden_suffixes.map(tick).join(', ')}`);
    const pl = s.structure?.placement ?? {};
    if (Object.keys(pl).length) out.push('', '**Where components live**', '', table(['Component', 'Location'], Object.entries(pl).map(([k, v]) => [k, v.map(tick).join(' or ')])));
    const fd = s.architecture?.forbidden_dependencies ?? [];
    if (fd.length) out.push('', '**Dependency rules**', '', table(['From', 'Must not depend on', 'Why'], fd.map((d) => [d.from, d.to, d.reason ?? ''])));
  }
  const rules = facts.registry.rulesFor(facts.techs).filter((r) => r.enforcement === 'deterministic');
  out.push('', `Seneed DevKit checks ${rules.length} of these rules automatically on every \`/seneed:review\`.`);
  return out.join('\n');
}

function layerDiagram(facts) {
  const t = facts.main?.technology;
  const arch = t ? facts.standards.forTechnology(t).architecture ?? {} : {};
  const layers = Object.keys(arch.layers ?? {});
  if (!layers.length) return null;
  const forb = arch.forbidden_dependencies ?? [];
  const lines = ['flowchart TB'];
  for (const l of layers) lines.push(`  ${mid(l)}["${l}"]`);
  const order = ['presentation', 'domain', 'data', 'data_sources'];
  const present = order.filter((l) => layers.includes(l));
  if (present.includes('presentation') && present.includes('domain')) lines.push('  presentation --> domain');
  if (present.includes('data') && present.includes('domain')) lines.push('  data -->|implements| domain');
  if (present.includes('data') && present.includes('data_sources')) lines.push('  data --> data_sources');
  for (const f of forb) if (layers.includes(f.to)) lines.push(`  ${mid(f.from)} -. "not allowed" .-x ${mid(f.to)}`);
  return code('mermaid', lines.join('\n'));
}

function featureFlow(facts, id) {
  const list = flowRolesOnly(featureFiles(facts, id));
  if (list.length < 2) return null;
  const inFeat = new Set(list.map((f) => f.path));
  const edges = [...importGraph(facts).filter((e) => inFeat.has(e.from) && inFeat.has(e.to)), ...implementsEdges(facts, list)];
  if (!edges.length) return null;
  const name = (p) => {
    const f = list.find((x) => x.path === p);
    const d = f.declarations?.find((x) => x.role === f.role) ?? f.declarations?.[0];
    return `${d?.name ?? p.split('/').pop()}\<br/>(${f.role})`;
  };
  const lines = ['flowchart LR'];
  for (const f of list.sort((a, b) => roleRank(a.role) - roleRank(b.role))) lines.push(`  ${mid(f.path)}["${name(f.path)}"]`);
  const seen = new Set();
  for (const e of edges) {
    const k = `${e.from}>${e.to}`;
    if (seen.has(k)) continue;
    seen.add(k);
    lines.push(`  ${mid(e.from)} ${e.kind === 'implements' ? '-. implements .->' : '-->'} ${mid(e.to)}`);
  }
  return code('mermaid', lines.join('\n'));
}

function featureDeps(facts, id) {
  const own = new Set(sourcesOfFeature(facts, id));
  const deps = new Map();
  for (const e of importGraph(facts)) {
    if (!own.has(e.from) || own.has(e.to)) continue;
    const other = facts.files[e.to]?.feature ?? `shared: ${e.to.split('/').slice(0, -1).join('/')}`;
    if (!deps.has(other)) deps.set(other, new Set());
    deps.get(other).add(e.to);
  }
  return deps;
}

function apisOfFeature(facts, id) {
  return (facts.api?.endpoints ?? []).filter((e) => e.feature === id);
}

function apiTable(eps) {
  return table(['Method', 'Path', 'Request', 'Response', 'Source'], eps.map((e) => [e.method, tick(e.path), e.request_model ?? '', e.response_model ?? '', e.source ? `${e.source.file}:${e.source.line ?? ''}` : '']));
}

function commandsMd(p) {
  return p.commands.map((c) => `**${c.purpose}**\n\n${code('bash', c.command)}`).join('\n\n');
}

// ---------------------------------------------------------------- documents
function developerDocs(facts) {
  const p = mainPlat(facts);
  const allPlat = plat(facts);
  return [
    {
      id: 'developer/overview',
      file: 'developer/overview.md',
      title: 'Project overview',
      sections: [
        sec('summary', 'Summary', () => ({
          content: [
            '## Summary',
            '',
            table(['', ''], [['Project', facts.config.project?.name ?? p?.name], ['Description', p?.description ?? '_not set in the manifest_'], ['Domain', facts.config.project?.domain], ['Technologies', facts.techs.map((t) => facts.registry.technology(t).name).join(', ')], ['Architecture', `${facts.config.architecture?.pattern ?? 'unknown'} (${facts.config.architecture?.organization ?? 'unknown'})`], ['Features', facts.features.map((f) => f.id).join(', ') || '_none detected_']]),
            '',
            '### Main libraries',
            '',
            table(['Concern', 'Library', 'Technology'], libsRows(facts)),
          ].join('\n'),
          sources: allPlat.flatMap((x) => x.sources ?? []),
        })),
        ai('purpose', 'What the application does', `Explain in 1–3 short paragraphs what this application does for its users, based on its features (${facts.features.map((f) => f.id).join(', ')}), screens and API calls. ${LABELS}`, facts.features.flatMap((f) => sourcesOfFeature(facts, f.id).filter((x) => /page|screen|view/i.test(x))).slice(0, 40)),
        sec('docs-map', 'Documentation map', () => ({
          content: ['## Documentation map', '', '- [Setup](setup.md) · [Architecture](architecture.md) · [Project structure](structure.md) · [Coding standards](standards.md) · [Implementing a feature](new-feature.md)', '- [Onboarding guide](../onboarding/guide.md) · [Technical docs](../technical/architecture.md) · [Business docs](../business/overview.md)', ...facts.features.map((f) => `- Feature: [${f.id}](../features/${f.id}.md)`)].join('\n'),
          sources: [],
        })),
      ],
    },
    {
      id: 'developer/setup',
      file: 'developer/setup.md',
      title: 'Setup and daily commands',
      sections: [
        sec('prerequisites', 'Prerequisites', () => ({ content: ['## Prerequisites', '', ...allPlat.flatMap((x) => x.prerequisites.map((r) => `- ${r}`)), '- git'].join('\n'), sources: allPlat.flatMap((x) => x.sources ?? []) })),
        sec('environment', 'Environment configuration', () => {
          const env = allPlat.flatMap((x) => x.environment ?? []);
          return {
            content: ['## Environment configuration', '', env.length ? 'The code reads these compile-time values. Pass them with `--dart-define` (or `--dart-define-from-file`). Never commit real secrets.\n\n' + table(['Name', 'Type', 'Read in'], env.map((e) => [tick(e.name), e.type, tick(e.source)])) : '_No compile-time environment values were found in the code._'].join('\n'),
            sources: env.map((e) => e.source.split(':')[0]),
          };
        }),
        sec('commands', 'Commands', () => ({ content: ['## Commands', '', ...allPlat.map((x) => (allPlat.length > 1 ? `### ${facts.registry.technology(x.technology).name} (\`${x.component.root}\`)\n\n` : '') + commandsMd(x))].join('\n'), sources: allPlat.flatMap((x) => x.sources ?? []) })),
        sec('debugging', 'Debugging', () => ({ content: ['## Debugging', '', ...allPlat.flatMap((x) => x.debugging.map((d) => `- ${d}`))].join('\n'), sources: allPlat.flatMap((x) => x.sources ?? []) })),
      ],
    },
    {
      id: 'developer/architecture',
      file: 'developer/architecture.md',
      title: 'Architecture',
      sections: [
        sec('pattern', 'Pattern', () => {
          const t = facts.main?.technology;
          const tc = facts.config.technology_config?.[t] ?? {};
          const d = layerDiagram(facts);
          return {
            content: ['## Pattern', '', `**${facts.config.architecture?.pattern ?? 'unknown'}**, organised **${facts.config.architecture?.organization ?? 'unknown'}**${facts.architectureApproved ? ' (approved in `.seneed/context/architecture.md`)' : ' (detected; not yet confirmed in `.seneed/context/architecture.md`)'}.`, '', Object.keys(tc).length ? table(['Concern', 'Choice'], Object.entries(tc).map(([k, v]) => [k.replace(/_/g, ' '), v])) : '', d ? `\n### Layers\n\n${d}` : ''].join('\n'),
            sources: ['.seneed/config.yaml', '.seneed/standards.yaml'],
          };
        }),
        ai('request-flow', 'How a request flows', 'Using one representative feature, explain step by step how a user action travels through the layers (UI → state management → use case → repository → data source → API) and back, naming the real classes and citing their files. Describe only what the code does.', facts.features.slice(0, 2).flatMap((f) => sourcesOfFeature(facts, f.id)).slice(0, 40)),
        sec('state-di', 'State management and dependency injection', () => {
          const t = facts.main?.technology;
          const tc = facts.config.technology_config?.[t] ?? {};
          const comps = Object.entries(facts.files).filter(([, e]) => ['bloc', 'cubit', 'notifier', 'viewmodel'].includes(e.role));
          return { content: ['## State management and dependency injection', '', `State management: **${tc.state_management ?? 'not detected'}** · Dependency injection: **${tc.dependency_injection ?? 'not detected'}**`, '', table(['Component', 'Kind', 'File'], comps.map(([p, e]) => [e.declarations?.[0]?.name ?? '', e.role, tick(p)]))].join('\n'), sources: comps.map(([p]) => p) };
        }),
      ],
    },
    {
      id: 'developer/structure',
      file: 'developer/structure.md',
      title: 'Project structure',
      sections: [
        sec('tree', 'Folder structure', () => {
          const t = tree(facts);
          return { content: ['## Folder structure', '', code('text', t.text), '', 'Generated files are excluded. Native host folders belong to the main application.'].join('\n'), sources: t.sources };
        }),
        sec('features', 'Features', () => ({ content: ['## Features', '', table(['Feature', 'Location', 'Files', 'Components'], facts.features.map((f) => [`[${f.id}](../features/${f.id}.md)`, f.paths.map(tick).join(', '), f.files ?? '', Object.entries(f.roles ?? {}).map(([r, n]) => `${n} ${r}`).join(', ')]))].join('\n'), sources: ['.seneed/index/features.json'] })),
      ],
    },
    {
      id: 'developer/standards',
      file: 'developer/standards.md',
      title: 'Coding standards',
      sections: [sec('standards', 'Standards', () => ({ content: ['## Standards', '', standardsMd(facts)].join('\n'), sources: ['.seneed/standards.yaml'] }))],
    },
    {
      id: 'developer/new-feature',
      file: 'developer/new-feature.md',
      title: 'Implementing a new feature',
      sections: [
        sec('steps', 'Steps', () => {
          const t = facts.main?.technology;
          const s = t ? facts.standards.forTechnology(t) : {};
          const sx = s.naming?.suffixes ?? {};
          const example = facts.features[0];
          const base = example ? example.paths[0].replace(/[^/]+$/, '') : 'lib/features/';
          const fileFor = (role, name) => (sx[role] ? `${name}${sx[role]}` : null);
          const pl = s.structure?.placement ?? {};
          const rows = ['entity', 'repository', 'usecase', 'model', 'datasource', 'bloc', 'cubit', 'screen']
            .filter((r) => sx[r] || pl[r])
            .map((r) => [r, fileFor(r, 'payment') ? tick(fileFor(r, 'payment')) : '', (pl[r] ?? []).map(tick).join(' or ')]);
          const ex = example ? `Use \`${example.paths[0]}\` as the reference implementation.` : '';
          return {
            content: [
              '## Steps',
              '',
              `1. Create the feature folder: \`${base}<feature_name>/\`. ${ex}`,
              `2. Add the files for each component, following the approved names and locations (example feature: \`payment\`):`,
              '',
              rows.length ? table(['Component', 'File name', 'Location'], rows) : '_No component conventions are approved yet._',
              '',
              '3. Respect the dependency rules in [standards](standards.md#standards). Presentation depends on domain abstractions, never on data sources.',
              '4. Register dependencies in the DI setup and add routes for new screens.',
              '5. Add tests next to the existing ones (`test/` mirrors `lib/`).',
              '6. Run `/seneed:review` before opening a pull request.',
            ].join('\n'),
            sources: ['.seneed/standards.yaml', '.seneed/index/features.json'],
          };
        }),
      ],
    },
  ];
}

function onboardingDocs(facts) {
  const p = mainPlat(facts);
  const base = facts.config.git?.base_branch ?? 'main';
  return [
    {
      id: 'onboarding/guide',
      file: 'onboarding/guide.md',
      title: 'Onboarding guide',
      sections: [
        sec('day-one', 'Day one', () => ({
          content: [
            '## Day one',
            '',
            '1. **Install prerequisites**:',
            ...plat(facts).flatMap((x) => x.prerequisites.map((r) => `   - ${r}`)),
            '2. **Clone and set up**:',
            '',
            code('bash', ['git clone <repository-url>', 'cd <repository>', ...(p?.commands ?? []).filter((c) => /Install|Generate/.test(c.purpose)).map((c) => c.command)].join('\n')),
            '',
            `3. **Run the app**: ${tick(p?.commands.find((c) => c.purpose === 'Run the app')?.command ?? 'see setup')}. See [environment configuration](../developer/setup.md#environment-configuration) for required values.`,
            `4. **Run the tests**: ${tick(p?.commands.find((c) => /tests/.test(c.purpose))?.command ?? 'see setup')}.`,
          ].join('\n'),
          sources: plat(facts).flatMap((x) => x.sources ?? []),
        })),
        sec('orientation', 'Find your way around', () => ({
          content: [
            '## Find your way around',
            '',
            `- Architecture: **${facts.config.architecture?.pattern ?? 'unknown'}**. Read [architecture](../developer/architecture.md) first.`,
            `- Features live in ${facts.features.length ? [...new Set(facts.features.map((f) => tick(f.paths[0].replace(/[^/]+$/, ''))))].join(', ') : 'the source folders'}: ${facts.features.map((f) => `[${f.id}](../features/${f.id}.md)`).join(', ') || 'none detected'}.`,
            '- Naming and folder rules: [coding standards](../developer/standards.md). They are checked automatically.',
            '- Adding a feature: [step by step](../developer/new-feature.md).',
          ].join('\n'),
          sources: ['.seneed/index/features.json'],
        })),
        ai('key-concepts', 'Key concepts', 'List the 5–8 concepts a new developer must understand first in this codebase (core abstractions, base classes, shared widgets/services, error handling and navigation conventions). For each, give a one-line explanation and the file where it lives. Describe only what the code shows.', Object.keys(facts.files).filter((p) => /\/(core|common|shared)\//.test(p)).slice(0, 40)),
        sec('workflow', 'Workflow', () => ({
          content: [
            '## Workflow',
            '',
            `1. Branch from \`${base}\`.`,
            '2. Make your change and add tests.',
            '3. Run `/seneed:review` in Claude Code (or `/seneed:review style` for a quick naming and structure check) and fix what it reports.',
            `4. Open a pull request against \`${base}\`. Reviewers can run \`/seneed:review pr <number>\`.`,
            '',
            'Useful Seneed DevKit commands: `/seneed:help`, `/seneed:review`, `/seneed:docs feature <name>`, `/seneed:api swagger`.',
          ].join('\n'),
          sources: ['.seneed/config.yaml'],
        })),
      ],
    },
  ];
}

function technicalDocs(facts) {
  const docs = [
    {
      id: 'technical/architecture',
      file: 'technical/architecture.md',
      title: 'System architecture',
      sections: [
        sec('components', 'Components', () => {
          const lines = ['flowchart LR', '  user(["User"])'];
          for (const c of facts.components) lines.push(`  ${mid(c.technology + c.root)}["${facts.registry.technology(c.technology).name}${c.role === 'embedded_host' ? ' host' : ''}<br/>${c.root}"]`);
          const app = facts.components.find((c) => c.role !== 'embedded_host');
          if (app) {
            lines.push(`  user --> ${mid(app.technology + app.root)}`);
            for (const c of facts.components.filter((x) => x.host_of)) lines.push(`  ${mid(c.technology + c.root)} -. hosts .-> ${mid(app.technology + app.root)}`);
            const hosts = [...new Set((facts.api?.base_urls ?? []).map((b) => b.value))];
            hosts.forEach((h, i) => lines.push(`  api${i}[("API ${h.replace(/"/g, '')}")]`, `  ${mid(app.technology + app.root)} -->|HTTP| api${i}`));
            if (!hosts.length && (facts.api?.endpoints?.length ?? 0) > 0) lines.push('  backend[("Backend API")]', `  ${mid(app.technology + app.root)} -->|HTTP| backend`);
          }
          return { content: ['## Components', '', code('mermaid', lines.join('\n'))].join('\n'), sources: ['.seneed/index/project.json'] };
        }),
        sec('feature-dependencies', 'Feature dependencies', () => {
          const lines = ['flowchart LR'];
          let n = 0;
          for (const f of facts.features) {
            lines.push(`  ${mid(f.id)}["${f.id}"]`);
            for (const [other] of featureDeps(facts, f.id)) {
              if (other.startsWith('shared:')) continue;
              lines.push(`  ${mid(f.id)} --> ${mid(other)}`);
              n++;
            }
          }
          return { content: ['## Feature dependencies', '', n ? code('mermaid', lines.join('\n')) : 'Features do not import each other directly (they share only core/common code).'].join('\n'), sources: facts.features.flatMap((f) => sourcesOfFeature(facts, f.id)) };
        }),
      ],
    },
    {
      id: 'technical/data-flow',
      file: 'technical/data-flow.md',
      title: 'Data flow',
      sections: facts.features.map((f) =>
        sec(`flow-${f.id}`, f.id, () => {
          const d = featureFlow(facts, f.id);
          return { content: [`## ${f.id}`, '', d ?? '_Not enough connected components to draw a flow._', '', `Details: [feature ${f.id}](../features/${f.id}.md).`].join('\n'), sources: sourcesOfFeature(facts, f.id) };
        }),
      ),
    },
    {
      id: 'technical/integrations',
      file: 'technical/integrations.md',
      title: 'Integrations',
      sections: [
        sec('libraries', 'Libraries by concern', () => ({ content: ['## Libraries by concern', '', table(['Concern', 'Library', 'Technology'], libsRows(facts))].join('\n'), sources: plat(facts).flatMap((x) => x.sources ?? []) })),
        sec('apis', 'APIs', () => ({
          content: ['## APIs', '', facts.api ? `${facts.api.endpoints.length} endpoint(s) observed in client code (not an authoritative backend contract). Full reference: [API docs](../api/README.md).\n\n${apiTable(facts.api.endpoints)}` : '_API index not generated yet. Run `/seneed:api scan`._'].join('\n'),
          sources: ['.seneed/index/api.json'],
        })),
        ai('security-storage', 'Authentication, storage and security', 'Describe how the app authenticates (token acquisition, storage, attachment to requests, refresh), what it stores locally and where (secure storage vs plain preferences/files), and the main security considerations visible in the code. Cite files. Mark anything you cannot confirm as Inferred or Unknown.', Object.keys(facts.files).filter((p) => /(auth|token|session|storage|secure|interceptor|network|api_client)/i.test(p)).slice(0, 40)),
      ],
    },
  ];
  return docs;
}

function businessDocs(facts) {
  const b = facts.business;
  const approved = (name) => {
    const key = Object.keys(b.sections).find((k) => k.includes(name));
    return key ? b.sections[key] : null;
  };
  const docs = [
    {
      id: 'business/overview',
      file: 'business/overview.md',
      title: 'Business overview',
      sections: [
        sec('status', 'Sources', () => ({
          content: ['## Sources', '', b.provided ? '**Approved** statements come from `.seneed/context/business.md` and `.seneed/context/features/*.md`.' : '> No approved business documentation exists yet (`.seneed/context/business.md` is not provided). Everything below is **Observed** in code or **Inferred** and must be confirmed by the product owner.', '', 'Labels: **Approved** (documented and approved) · **Observed** (implemented in code) · **Inferred** (likely, unconfirmed) · **Unknown**.'].join('\n'),
          sources: ['.seneed/context/business.md'],
        })),
        ai('overview', 'Overview', `Summarise the business domain of this application: who uses it and which problems it solves, based on approved knowledge first and features/screens second. ${LABELS}`, ['.seneed/context/business.md', ...facts.features.flatMap((f) => sourcesOfFeature(facts, f.id).filter((x) => /page|screen|view|usecase/i.test(x)))].slice(0, 40), { labels: true }),
      ],
    },
    {
      id: 'business/features',
      file: 'business/features.md',
      title: 'Features',
      sections: [
        sec('catalogue', 'Feature catalogue', () => ({ content: ['## Feature catalogue', '', table(['Feature', 'Approved documentation', 'Screens', 'Details'], facts.features.map((f) => [f.id, facts.featureKnowledge[f.id]?.provided ? `**Approved**: \`.seneed/context/features/${f.id}.md\`` : '**Unknown**: not documented', featureFiles(facts, f.id).filter((x) => x.role === 'screen').length, `[${f.id}](../features/${f.id}.md)`]))].join('\n'), sources: ['.seneed/index/features.json'] })),
        ai('descriptions', 'What each feature does', `For each feature (${facts.features.map((f) => f.id).join(', ')}), describe in 2–4 bullets what a user can do and the main business rules visible in validation/conditions. ${LABELS}`, facts.features.flatMap((f) => sourcesOfFeature(facts, f.id)).slice(0, 60), { labels: true }),
      ],
    },
    {
      id: 'business/roles',
      file: 'business/roles.md',
      title: 'Roles and permissions',
      sections: [
        sec('approved', 'Approved roles and permissions', () => ({ content: ['## Approved roles and permissions', '', approved('role') ?? approved('permission') ?? '**Unknown**: no roles or permissions are documented in `.seneed/context/business.md`.'].join('\n'), sources: ['.seneed/context/business.md'] })),
        ai('observed', 'Observed in code', `List role, permission and authorization checks implemented in the code (who can see or do what), citing files. ${LABELS}`, Object.keys(facts.files).filter((p) => /(role|permission|auth|guard|access|admin|user)/i.test(p)).slice(0, 40), { labels: true }),
      ],
    },
  ];
  for (const f of facts.features) {
    const fk = facts.featureKnowledge[f.id];
    docs.push({
      id: `business/workflows/${f.id}`,
      file: `business/workflows/${f.id}.md`,
      title: `${f.id}: workflows and rules`,
      sections: [
        sec('approved-rules', 'Approved rules', () => ({ content: ['## Approved rules', '', fk?.provided ? fk.text.replace(/^#.*\n/, '').trim() : (approved('business rules') ? `From \`.seneed/context/business.md\` (all features):\n\n${approved('business rules')}` : `**Unknown**: no approved rules for ${f.id}. Add them to \`.seneed/context/features/${f.id}.md\`.`)].join('\n'), sources: [`.seneed/context/features/${f.id}.md`, '.seneed/context/business.md'] })),
        ai('workflows', 'User journeys, status transitions and edge cases', `Describe the user journeys of the ${f.id} feature, status transitions (as a mermaid stateDiagram-v2 when statuses exist in code), validations and edge cases. ${LABELS}`, sourcesOfFeature(facts, f.id).slice(0, 40), { labels: true }),
      ],
    });
  }
  return docs;
}

export function featureDoc(facts, id) {
  const f = facts.features.find((x) => x.id === id);
  const files = featureFiles(facts, id);
  const fk = facts.featureKnowledge[id];
  const byRole = (roles) => files.filter((x) => roles.includes(x.role));
  return {
    id: `features/${id}`,
    file: `features/${id}.md`,
    title: `Feature: ${id}`,
    sections: [
      ai('overview', 'Overview', `In one short paragraph, explain what the ${id} feature does for the user and how it fits the app. ${LABELS}`, files.map((x) => x.path).slice(0, 30), { labels: true }),
      sec('business-purpose', 'Business purpose and rules', () => ({ content: ['## Business purpose and rules', '', fk?.provided ? `**Approved** (\`.seneed/context/features/${id}.md\`):\n\n${fk.text.replace(/^#.*\n/, '').trim()}` : `**Unknown**: not documented. Add approved rules to \`.seneed/context/features/${id}.md\`; see [workflows](../business/workflows/${id}.md) for behaviour observed in code.`].join('\n'), sources: [`.seneed/context/features/${id}.md`] })),
      sec('components', 'Components', () => ({ content: ['## Components', '', table(['Component', 'Kind', 'File'], files.filter((x) => x.role).map((x) => [(x.declarations?.find((d) => d.role === x.role) ?? x.declarations?.[0])?.name ?? '', x.role, tick(x.path)])), '', featureFlow(facts, id) ? `### Data flow\n\n${featureFlow(facts, id)}` : ''].join('\n'), sources: files.map((x) => x.path) })),
      sec('screens', 'Screens', () => ({ content: ['## Screens', '', table(['Screen', 'File'], byRole(['screen', 'view_controller', 'view', 'activity', 'fragment']).map((x) => [x.declarations?.[0]?.name, tick(x.path)]))].join('\n'), sources: byRole(['screen']).map((x) => x.path) })),
      sec('state', 'State management', () => ({ content: ['## State management', '', table(['Component', 'Kind', 'File'], byRole(['bloc', 'cubit', 'notifier', 'viewmodel', 'event', 'state']).flatMap((x) => (x.declarations ?? []).filter((d) => d.role).map((d) => [d.name, d.role, tick(x.path)])))].join('\n'), sources: byRole(['bloc', 'cubit', 'notifier', 'viewmodel', 'event', 'state']).map((x) => x.path) })),
      sec('apis', 'APIs', () => {
        const eps = apisOfFeature(facts, id);
        return { content: ['## APIs', '', facts.api ? (eps.length ? apiTable(eps) : '_No endpoints are associated with this feature._') : '_Run `/seneed:api scan` to list this feature\'s endpoints._'].join('\n'), sources: ['.seneed/index/api.json'] };
      }),
      sec('models', 'Models', () => ({ content: ['## Models', '', table(['Model', 'Kind', 'File'], byRole(['model', 'entity']).flatMap((x) => (x.declarations ?? []).map((d) => [d.name, x.role, tick(x.path)])))].join('\n'), sources: byRole(['model', 'entity']).map((x) => x.path) })),
      sec('dependencies', 'Dependencies', () => {
        const deps = featureDeps(facts, id);
        return { content: ['## Dependencies', '', deps.size ? table(['Depends on', 'Files'], [...deps.entries()].map(([k, v]) => [k, [...v].map(tick).join(', ')])) : '_No dependencies outside the feature._'].join('\n'), sources: files.map((x) => x.path) };
      }),
      sec('files', 'Related files', () => ({ content: ['## Related files', '', ...(f?.paths ?? []).map((p) => `- \`${p}/\``), '', `${files.length} source file(s); tests: ${files.filter((x) => /(^|\/)(test|integration_test)\//.test(x.path)).length}.`].join('\n'), sources: files.map((x) => x.path) })),
      ai('errors-validation', 'Validation, permissions and error handling', `Describe validation rules, permission checks and error handling in the ${id} feature (what the user sees on failure), citing files. ${LABELS}`, files.map((x) => x.path).slice(0, 30), { labels: true }),
      ai('test-scenarios', 'Test scenarios', `Propose the test scenarios this feature needs (happy paths, edge cases, failures), marking which already exist in its test files and which are missing. Cite test files.`, files.map((x) => x.path).slice(0, 30)),
    ],
  };
}

/** Documents for an operation: dev | business | tech | onboarding | feature | all */
export function docsFor(facts, operation, params = {}) {
  switch (operation) {
    case 'dev':
      return developerDocs(facts);
    case 'business':
      return businessDocs(facts);
    case 'tech':
      return technicalDocs(facts);
    case 'onboarding':
      return onboardingDocs(facts);
    case 'feature': {
      const f = facts.features.find((x) => x.id === params.name || x.name === params.name);
      if (!f) {
        const e = new Error(`Unknown feature "${params.name}". Known features: ${facts.features.map((x) => x.id).join(', ') || 'none (run /seneed:scan)'}.`);
        e.code = 'E_SCOPE';
        throw e;
      }
      return [featureDoc(facts, f.id)];
    }
    case 'all':
      return [...developerDocs(facts), ...onboardingDocs(facts), ...technicalDocs(facts), ...businessDocs(facts), ...facts.features.map((f) => featureDoc(facts, f.id))];
    default:
      throw new Error(`Unknown documentation operation ${operation}`);
  }
}

export { getPath };
