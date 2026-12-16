// /seneed:ui: the project's UI, read from its source: colors, fonts, text styles, spacing, themes,
// icons, images, and every screen with the components it uses and the screens it opens.
//
// Platform adapters return raw facts (core/utilities/ui.mjs). This module is platform neutral: it
// groups the facts, connects screens, and lists problems. It never runs the app.
import { makeProjectContext, detectComponents } from '../../core/project/project.mjs';
import { loadConfig, fsReader } from '../../core/configuration/config.mjs';
import { resolveOutput } from '../../core/project/output.mjs';
import path from 'node:path';
import { exists, readText, writeInside } from '../../core/utilities/fs.mjs';
import { addTo, describeStyle, nearlySame, sameRoute } from '../../core/utilities/ui.mjs';
import { closest } from '../../core/utilities/naming.mjs';
import { redact } from '../../core/utilities/redact.mjs';
import { KNOWLEDGE_DIR, nowIso, toolkitVersion } from '../../core/utilities/toolkit.mjs';
import { loadFeatures, syncProject } from '../project-intelligence/scan.mjs';
import { readDesign, compareDesign, compareText } from './compare.mjs';
import { guideMarkdown, screensMarkdown, tokensJson, visualPage } from './report.mjs';

const INDEX = `${KNOWLEDGE_DIR}/index/ui.json`;
const FILES = { guide: 'design-guide.md', screens: 'screens.md', tokens: 'design-tokens.json', page: 'index.html' };

const place = (x) => `${x.file}${x.line ? `:${x.line}` : ''}`;
const byUse = (a, b) => b.uses - a.uses || String(a.name ?? a.value).localeCompare(String(b.name ?? b.value));

/** Groups uses that have no name by value: [{ value, uses, places }] */
function literals(facts, kind) {
  const out = new Map();
  for (const u of facts.uses) {
    if (u.kind !== kind || u.value === undefined) continue;
    if (!out.has(u.value)) out.set(u.value, { value: u.value, ...(u.label ? { label: u.label } : {}), ...(u.details ? { details: u.details } : {}), uses: 0, places: [] });
    const g = out.get(u.value);
    g.uses++;
    g.places.push(place(u));
  }
  return [...out.values()].sort(byUse);
}

function namedValues(facts, kind) {
  return facts.tokens.filter((t) => t.kind === kind).map((t) => {
    const uses = facts.uses.filter((u) => u.kind === kind && u.token === t.name).length;
    return { name: t.name, value: t.value ?? (t.details ? describeStyle(t.details) : null), ...(t.label ? { label: t.label } : {}), ...(t.details ? { details: t.details } : {}), ...(t.theme ? { theme: t.theme } : {}), ...(t.reference ? { reference: t.reference } : {}), uses, source: place(t), technology: facts.technology };
  }).sort(byUse);
}

const isColor = (v) => typeof v === 'string' && v.startsWith('#');

function findProblems(facts, style) {
  const problems = [];
  const add = (type, message, places) => problems.push({ type, message, places: places.slice(0, 20), count: places.length });
  const named = style.colors.named.filter((c) => isColor(c.value));
  for (const c of style.colors.hard_coded) {
    const same = named.find((n) => n.value === c.value);
    const near = isColor(c.value) ? named.find((n) => nearlySame(n.value, c.value)) : null;
    const shown = c.label ? `${c.label}${isColor(c.value) ? ` (${c.value})` : ''}` : c.value;
    if (same) add('hard_coded_color', `${shown} is written directly. Use ${same.name}.`, c.places);
    else if (near) add('similar_color', `${shown} is almost the same as ${near.name} (${near.value}).`, c.places);
    else if (named.length) add('hard_coded_color', `${shown} is written directly and has no name in the project.`, c.places);
  }
  if (!named.length && style.colors.hard_coded.length) add('no_named_colors', `The project names none of its colors: ${style.colors.hard_coded.length} value(s) are written directly.`, style.colors.hard_coded.flatMap((c) => c.places));
  named.forEach((a, i) => {
    for (const b of named.slice(i + 1)) if ((a.theme ?? null) === (b.theme ?? null) && nearlySame(a.value, b.value)) add('similar_color', `${a.name} (${a.value}) and ${b.name} (${b.value}) are almost the same.`, [a.source, b.source]);
  });
  for (const c of style.colors.named) {
    const aliased = style.colors.named.some((x) => x.reference === c.name || x.name.startsWith(`${c.name}.`) || c.name.startsWith(`${x.name}.`));
    if (!c.uses && !aliased && !c.reference && !c.name.startsWith('theme.')) add('unused_color', `${c.name} is never used.`, [c.source]);
  }
  if (style.text_styles.named.length) for (const s of style.text_styles.hard_coded) add('inline_text_style', `The text style "${s.value}" is written directly instead of using a named style.`, s.places);
  const missing = new Map();
  for (const i of facts.images.filter((x) => x.missing)) missing.set(i.name, [...(missing.get(i.name) ?? []), place(i)]);
  for (const [name, places] of missing) add('missing_image', `The image ${name} does not exist in the project.`, places);
  return problems;
}

function styleOf(facts) {
  const group = (kind) => ({ named: namedValues(facts, kind), hard_coded: literals(facts, kind) });
  const fonts = new Map();
  for (const f of facts.fonts) {
    const g = fonts.get(f.family) ?? { family: f.family, sources: [], weights: [], files: [], places: [] };
    addTo(g.sources, f.source);
    f.weights.forEach((w) => addTo(g.weights, w));
    f.files.forEach((x) => addTo(g.files, x));
    addTo(g.places, place(f), 20);
    fonts.set(f.family, g);
  }
  const count = (list) => {
    const out = new Map();
    for (const x of list) out.set(x.name, { name: x.name, uses: (out.get(x.name)?.uses ?? 0) + 1 });
    return [...out.values()].sort(byUse);
  };
  const used = count(facts.images.filter((i) => !i.missing));
  const style = { colors: group('color'), text_styles: group('text_style'), spacing: group('spacing'), radius: group('radius'), elevation: group('elevation'), shadows: literals(facts, 'shadow'), fonts: [...fonts.values()], themes: facts.themes.map((t) => ({ name: t.name, mode: t.mode, source: place(t) })), icons: count(facts.icons), images: used };
  style.unreferenced_images = facts.image_files.filter((f) => !used.some((u) => u.name === f || f.endsWith(`/${u.name}`)));
  style.problems = findProblems(facts, style);
  return style;
}

/** Connects routes, navigation calls and components into screens. */
export function connectScreens(facts, featureOf) {
  const types = new Map(facts.types.map((t) => [t.name, t]));
  // auto_route navigates to OrderDetailsRoute, which opens OrderDetailsPage or OrderDetailsScreen.
  const find = (name) => types.get(name) ?? (name.endsWith('Route') ? ['Page', 'Screen', 'View', ''].map((s) => types.get(name.slice(0, -5) + s)).find(Boolean) : undefined) ?? null;
  // A screen may be wrapped (BlocProvider(child: OrderListPage())): the wrapper is not a project type.
  const pick = (targets) => {
    const found = (targets ?? []).map(find).filter(Boolean);
    return found.find((t) => t.screen) ?? found[0] ?? null;
  };
  const promote = (t, evidence) => {
    if (t && t.screen?.confidence !== 'high') t.screen = { confidence: 'high', evidence };
  };
  for (const r of facts.routes) promote(pick(r.targets), `route ${r.route ?? ''}`.trim());
  const startOf = (s) => pick(s.targets) ?? (s.route ? pick(facts.routes.find((r) => r.route && sameRoute(s.route, r.route))?.targets) : null);
  for (const s of facts.start) promote(startOf(s), 'first screen of the app');
  for (const t of facts.types) for (const o of t.opens) if (o.how === 'push' && o.targets) promote(pick(o.targets), `opened by ${t.name}`);

  const starts = new Set(facts.start.map((s) => startOf(s)?.name).filter(Boolean));
  const startRoute = facts.routes.find((r) => r.route === '/');
  const root = startRoute && pick(startRoute.targets);
  if (!starts.size && root) starts.add(root.name);

  const screens = facts.types.filter((t) => t.screen).map((t) => {
    const parts = new Map([[t.name, t]]);
    const contains = [];
    const queue = [t];
    while (queue.length) {
      for (const name of queue.shift().calls) {
        const c = types.get(name);
        if (!c || parts.has(name)) continue;
        if (c.screen) addTo(contains, name);
        else {
          parts.set(name, c);
          queue.push(c);
        }
      }
    }
    const opens = [];
    const unresolved = [];
    for (const part of parts.values()) {
      for (const o of part.opens) {
        const via = part === t ? {} : { via: part.name };
        const at = `${part.file}:${o.line}`;
        if (o.unresolved) {
          unresolved.push({ target: o.unresolved, source: at });
          continue;
        }
        const declared = o.route !== undefined ? facts.routes.find((r) => (r.route !== null && sameRoute(o.route, r.route)) || r.name === o.route) : null;
        const target = o.targets ? pick(o.targets) : pick(declared?.targets);
        if (target) {
          if (!opens.some((x) => x.screen === target.name && x.how === o.how)) opens.push({ screen: target.name, how: o.how, ...(o.route ? { route: o.route } : {}), ...via, source: at });
        } else if (o.route !== undefined) unresolved.push({ target: `route "${o.route}" is not declared in the code Seneed reads`, source: at });
        else if (o.how === 'push') unresolved.push({ target: o.targets?.[0] ?? 'screen chosen at run time', source: at });
        else opens.push({ screen: null, how: o.how, element: o.targets?.[0] ?? null, ...via, source: at });
      }
    }
    const opened = new Set(opens.map((o) => o.screen));
    const own = facts.uses.filter((u) => parts.has(u.owner));
    const styleUsed = (kind) => [...new Set(own.filter((u) => u.kind === kind).map((u) => u.token ?? u.value))];
    const names = (list) => [...new Set(list.filter((i) => parts.has(i.owner)).map((i) => i.name))];
    const gather = (key, max) => {
      const out = [];
      for (const p of parts.values()) p[key].forEach((x) => addTo(out, x, max));
      return out;
    };
    return {
      name: t.name,
      technology: facts.technology,
      kind: t.kind,
      feature: featureOf(t.file),
      file: t.file,
      line: t.line,
      first_screen: starts.has(t.name),
      confidence: t.screen.confidence,
      evidence: t.screen.evidence,
      routes: [...new Set(facts.routes.filter((r) => pick(r.targets) === t).map((r) => r.route).filter(Boolean))],
      components: [...parts.values()].filter((p) => p !== t).map((p) => ({ name: p.name, source: place(p) })),
      contains: contains.filter((n) => !opened.has(n)),
      opens,
      opened_by: [],
      elements: gather('elements', 60),
      texts: gather('texts', 40).map((x) => redact(x)),
      colors: styleUsed('color'),
      text_styles: styleUsed('text_style'),
      spacing: styleUsed('spacing'),
      icons: names(facts.icons),
      images: names(facts.images),
      unresolved,
    };
  });
  for (const s of screens) for (const o of s.opens) addTo(screens.find((x) => x.name === o.screen)?.opened_by ?? [], s.name);
  return screens.sort((a, b) => Number(b.first_screen) - Number(a.first_screen) || (a.feature ?? '~').localeCompare(b.feature ?? '~') || a.name.localeCompare(b.name));
}

/** Reads the UI of every app in the project. */
export async function buildUi({ projectRoot, registry, op }) {
  const { config } = loadConfig(fsReader(projectRoot));
  await op.step('Refresh project index', async () => syncProject({ projectRoot, registry, config, op }));
  const features = (loadFeatures(projectRoot) ?? []).flatMap((f) => f.paths.map((p) => ({ p, id: f.id }))).sort((a, b) => b.p.length - a.p.length);
  const featureOf = (file) => features.find((f) => file === f.p || file.startsWith(`${f.p}/`))?.id ?? null;
  const ctx = makeProjectContext(projectRoot);
  const { components } = await detectComponents(registry, ctx);
  const apps = [];
  const notes = [];
  await op.step('Read UI from source code', async (detail) => {
    for (const c of components.filter((x) => x.role !== 'embedded_host')) {
      // A backend next to the app has no screens: nothing to report about it.
      if (c.domain === 'backend' && components.some((x) => x.domain !== 'backend')) continue;
      const r = await registry.invoke(c.technology, 'extractUi', ctx, c);
      if (r.status !== 'ok') {
        notes.push(`${c.technology} at ${c.root}: ${r.reason}`);
        continue;
      }
      if (registry.capabilityStatus(c.technology, 'ui_extraction') === 'partial') notes.push(`${registry.technology(c.technology).name} UI extraction is partial: code it does not recognise is not listed.`);
      notes.push(...r.result.notes);
      apps.push({ name: c.name ?? c.root, technology: c.technology, root: c.root, ...styleOf(r.result), screens: connectScreens(r.result, featureOf) });
    }
    detail(`${apps.length} app(s), ${apps.reduce((n, a) => n + a.screens.length, 0)} screen(s)`);
  });
  return {
    schema_version: 1,
    metadata: { generated_at: nowIso(), toolkit_version: toolkitVersion(), project: config.project?.name ?? null, source: 'source_code', notes: [...new Set(notes)] },
    apps,
  };
}

const screenLine = (s) => ({ name: s.name, feature: s.feature, file: `${s.file}:${s.line}`, routes: s.routes, first_screen: s.first_screen, opens: s.opens.map((o) => o.screen ?? `${o.how}${o.element ? ` (${o.element})` : ''}`), contains: s.contains, confidence: s.confidence, unresolved: s.unresolved.length });
const top = (list, n) => ({ total: list.length, items: list.slice(0, n), more: Math.max(0, list.length - n) });

export async function uiCommand({ projectRoot, registry, op, operation, params, flags }) {
  const { config } = loadConfig(fsReader(projectRoot));
  // Refuse a location problem before doing the work.
  const out = operation === 'report' ? resolveOutput({ projectRoot, config, kind: 'ui', flags }) : null;
  out?.assertWritable(Object.values(FILES));

  const design = operation === 'compare' ? loadDesign(projectRoot, params.file) : null;
  const ui = await buildUi({ projectRoot, registry, op });
  if (!ui.apps.length) return { status: 'skipped', message: ui.metadata.notes[0] ?? 'No supported app was found in this project.' };
  writeInside(projectRoot, INDEX, JSON.stringify(ui, null, 2) + '\n');
  op.output(INDEX);
  const notes = ui.metadata.notes;

  if (operation === 'compare') {
    // With several apps, the one that shares the most names with the design is the one it was made for.
    const best = ui.apps.map((a) => ({ app: a.name, ...compareDesign(design, a) })).sort((a, b) => b.summary.same + b.summary.different - a.summary.same - a.summary.different)[0];
    return { status: 'completed', ...best, results: best.results.filter((r) => r.status !== 'same'), notes: [...notes, 'Values were compared, not the look of the screens.', ...(ui.apps.length > 1 ? [`The project has ${ui.apps.length} apps; ${best.app} fits this design best.`] : [])], file: INDEX };
  }
  if (operation === 'screens') return { status: 'completed', screens: ui.apps.flatMap((a) => a.screens.map(screenLine)), notes, file: INDEX };
  if (operation === 'screen') {
    const all = ui.apps.flatMap((a) => a.screens);
    const wanted = params.name.toLowerCase().replace(/[\s_-]/g, '');
    const key = (s) => s.name.toLowerCase();
    const bare = (s) => key(s).replace(/(page|screen|view|fragment|activity|viewcontroller)$/, '');
    const exact = all.filter((s) => key(s) === wanted);
    const hits = exact.length ? exact : all.filter((s) => bare(s) === wanted.replace(/(page|screen|view|fragment|activity|viewcontroller)$/, ''));
    if (hits.length) return { status: 'completed', screens: hits, notes, file: INDEX };
    const near = closest(wanted, all.map(key));
    return { status: 'not_found', message: `No screen named "${params.name}".`, suggestion: all.find((s) => key(s) === near)?.name ?? null, screens: all.map((s) => s.name) };
  }
  if (operation === 'report') {
    const contents = { [FILES.guide]: guideMarkdown(ui, FILES), [FILES.screens]: screensMarkdown(ui), [FILES.tokens]: tokensJson(ui), [FILES.page]: visualPage(ui, { projectRoot, folder: out.abs('.') }) };
    await op.step('Write UI report', async () => Object.entries(contents).forEach(([f, text]) => out.write(f, text, op)));
    out.remember(Object.keys(contents));
    return { status: 'completed', output: out.label, files: Object.keys(contents).map((f) => out.rel(f)), open: out.rel(FILES.page), screens: ui.apps.reduce((n, a) => n + a.screens.length, 0), problems: ui.apps.reduce((n, a) => n + a.problems.length, 0), notes };
  }
  return {
    status: 'completed',
    apps: ui.apps.map((a) => ({
      name: a.name,
      technology: a.technology,
      root: a.root,
      colors: { named: top(a.colors.named, 40), hard_coded: top(a.colors.hard_coded, 20) },
      fonts: a.fonts,
      text_styles: { named: top(a.text_styles.named, 30), hard_coded: top(a.text_styles.hard_coded, 15) },
      spacing: { named: top(a.spacing.named, 20), values: a.spacing.hard_coded.slice(0, 15).map(({ value, uses }) => ({ value, uses })) },
      radius: { named: top(a.radius.named, 10), values: a.radius.hard_coded.slice(0, 10).map(({ value, uses }) => ({ value, uses })) },
      themes: a.themes,
      icons: a.icons.length,
      images: { used: a.images.length, not_referenced: top(a.unreferenced_images, 10) },
      screens: a.screens.length,
      problems: top(a.problems, 30),
    })),
    notes,
    file: INDEX,
  };
}

function loadDesign(projectRoot, file) {
  const argument = (message) => Object.assign(new Error(message), { code: 'E_ARGS' });
  const abs = path.resolve(projectRoot, file);
  if (!exists(abs)) throw argument(`File not found: ${file}`);
  let design;
  try {
    design = readDesign(JSON.parse(readText(abs)));
  } catch (e) {
    throw argument(`${file} could not be read as a design file: ${e.message}`);
  }
  if (!design.length) throw argument(`${file} has no colors, text styles, spacing or corners that Seneed recognises. Use design tokens, a Figma variables export, or a JSON object of names and values.`);
  return design;
}

/** Terminal output. */
export function uiText(operation, res) {
  if (res.status === 'skipped') return `ui: ${res.message}`;
  if (operation === 'compare') return compareText(res);
  if (res.status === 'not_found') return [res.message, res.suggestion ? `Did you mean: ${res.suggestion}` : '', `Screens: ${res.screens.join(', ') || 'none found'}`].filter(Boolean).join('\n');
  const L = [];
  if (operation === 'report') L.push(`UI report: ${res.screens} screen(s), ${res.problems} problem(s)`, ...res.files.map((f) => `  ${f}`), `Open ${res.open} in a browser to see colors and styles.`);
  if (operation === 'screens') {
    L.push(`${res.screens.length} screen(s)`);
    for (const s of res.screens) L.push(`  ${s.name.padEnd(28)} ${(s.feature ?? '-').padEnd(14)} ${(s.routes.join(', ') || '-').padEnd(20)} ${s.file}${s.first_screen ? '  [first screen]' : ''}${s.opens.length ? `\n      opens: ${s.opens.join(', ')}` : ''}`);
  }
  if (operation === 'screen') {
    for (const s of res.screens) {
      const row = (label, list) => list.length && L.push(`  ${label.padEnd(12)} ${list.join(', ')}`);
      L.push(s.name);
      row('File', [`${s.file}:${s.line}`]);
      row('Feature', s.feature ? [s.feature] : []);
      row('Route', s.routes);
      row('Components', s.components.map((c) => c.name));
      row('Contains', s.contains);
      row('Elements', s.elements);
      row('Colors', s.colors);
      row('Text styles', s.text_styles);
      row('Texts', s.texts.map((t) => `"${t}"`));
      row('Images', s.images);
      row('Icons', s.icons);
      row('Opens', s.opens.map((o) => `${o.screen ?? o.element ?? 'custom content'}${o.how === 'push' ? '' : ` (${o.how})`}${o.via ? ` via ${o.via}` : ''}`));
      row('Opened by', s.opened_by);
      row('Unresolved', s.unresolved.map((u) => `${u.target} (${u.source})`));
    }
  }
  if (operation === 'scan') {
    for (const a of res.apps) {
      L.push(`${a.name} (${a.technology})`);
      const group = (label, named, coded) => L.push(`  ${label.padEnd(12)} ${named.total} named, ${coded.total} written directly`, ...named.items.slice(0, 8).map((c) => `      ${c.name} ${c.value ?? c.label ?? ''}${c.theme ? ` [${c.theme}]` : ''}  used ${c.uses}x`));
      group('Colors', a.colors.named, a.colors.hard_coded);
      group('Text styles', a.text_styles.named, a.text_styles.hard_coded);
      L.push(`  ${'Fonts'.padEnd(12)} ${a.fonts.map((f) => f.family).join(', ') || 'platform default'}`);
      L.push(`  ${'Themes'.padEnd(12)} ${a.themes.map((t) => `${t.name} [${t.mode}]`).join(', ') || 'none found'}`);
      if (a.spacing.values.length) L.push(`  ${'Spacing'.padEnd(12)} ${a.spacing.values.map((v) => `${v.value} (${v.uses}x)`).join(', ')}`);
      L.push(`  ${'Screens'.padEnd(12)} ${a.screens}`, `  ${'Problems'.padEnd(12)} ${a.problems.total}`, ...a.problems.items.map((p) => `      ${p.message} ${p.places[0]}${p.count > 1 ? ` and ${p.count - 1} more` : ''}`));
    }
  }
  for (const n of res.notes ?? []) L.push(`note: ${n}`);
  return L.join('\n');
}
