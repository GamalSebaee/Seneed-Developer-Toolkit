// Conventions measured the same way for every native technology: file suffix per role, folder per
// role, layer rules and features. Adapters supply the classified files and the candidates.
import { matchAny } from './glob.mjs';

const MIN_FILES = 2;

/** files: [{ path, role }], suffixes: { role: ["ViewModel.kt"] } -> { suffixes, provenance, evidence } */
export function measureSuffixes(files, candidates) {
  const out = { suffixes: {}, provenance: {}, evidence: {} };
  for (const [role, options] of Object.entries(candidates)) {
    const own = files.filter((f) => f.role === role);
    if (own.length < MIN_FILES) continue;
    const ends = (f, s) => f.path.replace(/Impl(\.\w+)$/, '$1').endsWith(s);
    const best = options.map((s) => ({ s, n: own.filter((f) => ends(f, s)).length })).sort((a, b) => b.n - a.n)[0];
    if (best.n < MIN_FILES || best.n / own.length < 0.8) continue;
    out.suffixes[role] = best.s;
    out.provenance[`naming.suffixes.${role}`] = 'detected';
    out.evidence[`naming.suffixes.${role}`] = `${best.n} of ${own.length} ${role} files end with ${best.s}`;
  }
  return out;
}

/** Proposes a folder for a role only when at least 80% of 3 or more files already share it. */
export function measurePlacement(files, candidates) {
  const out = { placement: {}, provenance: {}, evidence: {} };
  for (const [role, globs] of Object.entries(candidates)) {
    const own = files.filter((f) => f.role === role);
    if (own.length < 3) continue;
    for (const glob of globs) {
      const n = own.filter((f) => matchAny([glob], f.path)).length;
      if (n / own.length < 0.8) continue;
      out.placement[role] = [glob];
      out.provenance[`structure.placement.${role}`] = 'detected';
      out.evidence[`structure.placement.${role}`] = `${n} of ${own.length} ${role} files match ${glob}`;
      break;
    }
  }
  return out;
}

const inLayer = (p, names) => p.split('/').some((s) => names.includes(s));

/**
 * Keeps the layer rules that the code already follows. A rule that more than 10% of the layer's files
 * break is a different architecture, not a violation (Google's guide lets domain use data, for example).
 * files: [{ path, imports: [{ raw, target, external }] }]; rules: [{ from, to, reason }]
 */
export function measureLayerRules(files, layers, rules) {
  const kept = [];
  const evidence = [];
  for (const rule of rules) {
    const from = files.filter((f) => inLayer(f.path, layers[rule.from] ?? []));
    if (!from.length) continue;
    const prefix = rule.to.startsWith('module:') ? null : rule.to;
    const breaks = (i) => (rule.to.startsWith('module:') ? i.raw.split('.')[0] === rule.to.slice(7) : layers[rule.to] ? !i.external && inLayer(i.target, layers[rule.to]) : i.raw.startsWith(prefix));
    const broken = from.filter((f) => f.imports.some(breaks)).length;
    if (broken / from.length > 0.1) evidence.push(`${rule.from} -> ${rule.to} not proposed: ${broken} of ${from.length} files already depend on it`);
    else {
      kept.push(rule);
      evidence.push(`${rule.from} -> ${rule.to}: ${from.length - broken} of ${from.length} files comply`);
    }
  }
  return { rules: kept, evidence };
}

/** Folders that hold infrastructure, not a feature, in native projects. Compared in lower case. */
export const NON_FEATURES = new Set('app application base common commons components component composables config configuration constants core data database db debug delegate delegates designsystem design di domain entity entities extensions extension ext features feature fonts generated helper helpers home_widget impl api infrastructure injection interfaces l10n layers local localization main manager managers model models modules navigation navigator network networking platform presentation preview previews remote repositories repository resources root router routing scenes screen screens service services shared sources state storage store stores style styles support supporting test tests testing theme theming tools ui usecase usecases util utilities utils view views viewcontroller viewcontrollers viewmodel viewmodels widget widgets'.split(' '));

/**
 * Features of a project without feature folders or modules: folders that hold a screen or its view model.
 * The same folder name in another layer (data/orders next to ui/orders) belongs to the same feature.
 */
export function inferFeatures(files, uiRoles) {
  const parents = (p) => p.split('/').slice(0, -1);
  const found = new Map();
  const add = (id, dir) => found.set(id, (found.get(id) ?? new Set()).add(dir));
  const siblings = new Map();
  for (const f of files) {
    if (!uiRoles.has(f.role)) continue;
    const dirs = parents(f.path);
    // The closest folder that is not a layer or a kind of file: ui/orders/components -> orders.
    let i = dirs.length - 1;
    while (i > 0 && NON_FEATURES.has(dirs[i].toLowerCase())) i--;
    if (i < 1) continue;
    const dir = dirs.slice(0, i + 1).join('/');
    const parent = dirs.slice(0, i).join('/');
    if (dirs.slice(0, i).some((d) => /^(?:ui|presentation|screens?|views?|scenes|flows|pages)$/i.test(d))) add(dirs[i], dir);
    else siblings.set(parent, (siblings.get(parent) ?? new Map()).set(dir, dirs[i]));
  }
  // Without a ui folder, one such folder may just be the app itself (com/acme/shop); two side by side are features.
  for (const group of siblings.values()) if (group.size > 1) for (const [dir, id] of group) add(id, dir);
  for (const [id, paths] of found) {
    for (const f of files) {
      const dirs = parents(f.path);
      const i = dirs.lastIndexOf(id);
      if (i > 0 && /^(?:data|domain|ui|presentation|repository|repositories|network|usecases?)$/i.test(dirs[i - 1])) paths.add(dirs.slice(0, i + 1).join('/'));
    }
  }
  return [...found].map(([id, paths]) => ({ id, paths: [...paths].sort() }));
}
