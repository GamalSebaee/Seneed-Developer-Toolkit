// Android UI facts: resource files (colors, dimens, styles, layouts, navigation graphs), Jetpack
// Compose code, activities and fragments. Partial: layouts and navigation built at run time are not seen.
import { stripCLike } from '../../../../core/utilities/source.mjs';
import { UiFacts, Source, addTo, constructed, describeStyle, dimensionKind, fromArgb, fromResourceHex, normalizeRoute, numberOf, unquote } from '../../../../core/utilities/ui.mjs';

const ELEMENTS = new Set('Scaffold TopAppBar CenterAlignedTopAppBar LargeTopAppBar BottomAppBar NavigationBar NavigationRail TabRow LazyColumn LazyRow LazyVerticalGrid HorizontalPager Card ElevatedCard OutlinedCard ListItem TextField OutlinedTextField BasicTextField SearchBar Button OutlinedButton TextButton FilledTonalButton ElevatedButton IconButton FloatingActionButton ExtendedFloatingActionButton Checkbox RadioButton Switch Slider DropdownMenu AlertDialog ModalBottomSheet Snackbar Image AsyncImage Icon CircularProgressIndicator LinearProgressIndicator HorizontalDivider Divider AssistChip FilterChip Badge AndroidView'.split(' '));
const LAYOUT_ONLY = /^(?:LinearLayout|RelativeLayout|FrameLayout|ConstraintLayout|CoordinatorLayout|merge|include|data|layout|variable|import|requestFocus|fragment|FragmentContainerView|Space|Guideline|Barrier|Group)$/;
const THEME_COLOR = /\bMaterialTheme\s*\.\s*(colorScheme|colors|typography)\s*\.\s*(\w+)/;

const shortName = (n) => n.split('.').pop();
const layoutType = (name) => `@layout/${name}`;

export function extractAndroidUi(ctx, files) {
  const facts = new UiFacts('android');
  const strings = new Map();
  readValues(ctx, files, facts, strings);
  const graph = readNavigation(ctx, files, facts);
  readLayouts(ctx, files, facts, strings);
  const consts = new Map();
  const sources = files.filter((f) => /\.(kt|java)$/.test(f)).map((rel) => {
    const text = ctx.read(rel) ?? '';
    return describeFile(new Source(rel, stripCLike(text), stripCLike(text, { keepStrings: true })), consts);
  });
  for (const src of sources) collectCompose(src, facts);
  linkNamedValues(sources, facts);
  const hosts = sources.flatMap((src) => collectTypes(src, facts, { consts, strings, graph }));
  // A navigate() call inside a route's block belongs to the screen that the block shows.
  for (const h of hosts) {
    const type = h.targets.map((t) => facts.types.find((x) => x.name === t)).find(Boolean);
    if (type) h.navigation(type);
  }
  readManifest(ctx, files, facts);
  facts.image_files = files.filter((f) => /\/res\/(?:drawable|mipmap)[^/]*\/[^/]+\.(?:png|jpe?g|webp|xml|gif)$/.test(f)).map((f) => f.split('/').pop().replace(/(?:\.9)?\.\w+$/, '')).filter((n, i, all) => all.indexOf(n) === i);
  return facts;
}

// ---------------------------------------------------------------- resources
const attrs = (text) => Object.fromEntries([...text.matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]));
const xmlSource = (rel, text) => new Source(rel, text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' ')), text);

function readValues(ctx, files, facts, strings) {
  const values = files.filter((f) => /\/res\/values[^/]*\/[^/]+\.xml$/.test(f));
  for (const rel of values) {
    const folder = rel.match(/\/res\/values([^/]*)\//)[1];
    const src = xmlSource(rel, ctx.read(rel) ?? '');
    const theme = folder.includes('night') ? { theme: 'dark' } : {};
    if (!folder) for (const m of src.code.matchAll(/<string\s+[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/string>/g)) strings.set(m[1], m[2].trim());
    for (const m of src.code.matchAll(/<(?:color|item)\s+[^>]*name="([^"]+)"[^>]*>\s*([^<]+?)\s*<\/(?:color|item)>/g)) {
      if (!m[0].startsWith('<color') && !/type="color"/.test(m[0])) continue;
      const ref = m[2].match(/^@color\/(\w+)$/);
      facts.token('color', `@color/${m[1]}`, ref ? null : fromResourceHex(m[2]), src.at(m.index), { ...theme, ...(ref ? { reference: `@color/${ref[1]}` } : {}) });
    }
    if (!folder) {
      for (const m of src.code.matchAll(/<dimen\s+[^>]*name="([^"]+)"[^>]*>\s*([^<]+?)\s*<\/dimen>/g)) {
        const kind = dimensionKind(m[1]);
        if (kind && numberOf(m[2]) !== null) facts.token(kind, `@dimen/${m[1]}`, numberOf(m[2]), src.at(m.index));
      }
    }
    for (const m of src.code.matchAll(/<style\s+([^>]*)>([\s\S]*?)<\/style>/g)) {
      const a = attrs(m[1]);
      const items = [...m[2].matchAll(/<item\s+name="([^"]+)"[^>]*>\s*([^<]*?)\s*<\/item>/g)];
      const bodyAt = m.index + m[0].indexOf('>') + 1;
      if (/^Theme\.|Theme/.test(`${a.name} ${a.parent ?? ''}`) && !/^ThemeOverlay/.test(a.name)) {
        facts.themes.push({ name: a.name, mode: folder.includes('night') ? 'dark' : 'light', ...src.at(m.index) });
        for (const i of items) {
          const ref = i[2].match(/^@color\/\w+$/)?.[0];
          const value = fromResourceHex(i[2]);
          if (ref || value) facts.token('color', `theme.${i[1].replace(/^android:/, '')}`, value, src.at(bodyAt + i.index), { theme: folder.includes('night') ? 'dark' : 'light', ...(ref ? { reference: ref } : {}) });
        }
        continue;
      }
      const details = {};
      for (const [, name, value] of items) {
        if (/textSize$/.test(name)) details.size = numberOf(value) ?? value;
        if (/fontFamily$/.test(name)) details.font = value.replace(/^@font\//, '');
        if (/textStyle$/.test(name)) details.weight = value;
        if (/textColor$/.test(name)) details.color = fromResourceHex(value) ?? value;
      }
      if (Object.keys(details).length) facts.token('text_style', `@style/${a.name}`, null, src.at(m.index), { details });
    }
  }
  // Follow @color/a -> @color/b (a few steps, so a loop cannot hang). Plain values/ holds the light theme.
  const dark = (t) => t.theme === 'dark';
  const lookup = (t) => {
    const found = facts.tokens.filter((x) => x.name === t.reference);
    return found.find((x) => dark(x) === dark(t)) ?? found.find((x) => !dark(x));
  };
  for (let step = 0; step < 5; step++) for (const t of facts.tokens) if (t.reference && t.value === null) t.value = lookup(t)?.value ?? null;
  for (const t of facts.tokens) if (t.reference) facts.use('color', { token: t.reference }, null, { file: t.file, line: t.line });

  const families = new Map();
  for (const f of files.filter((x) => /\/res\/font\/[^/]+\.(?:ttf|otf)$/.test(x))) {
    const [, family, weight] = f.split('/').pop().match(/^(.+?)(?:[_-](thin|extralight|light|regular|medium|semibold|bold|extrabold|black|italic))*\.\w+$/);
    if (!families.has(family)) families.set(family, { files: [], weights: [], at: { file: f, line: null } });
    families.get(family).files.push(f);
    if (weight) addTo(families.get(family).weights, weight);
  }
  for (const [family, f] of families) facts.font(family, 'bundled', f.at, { files: f.files, weights: f.weights });
}

function readNavigation(ctx, files, facts) {
  const destinations = new Map();
  const actions = new Map();
  for (const rel of files.filter((f) => /\/res\/navigation\/[^/]+\.xml$/.test(f))) {
    const src = xmlSource(rel, ctx.read(rel) ?? '');
    const start = src.code.match(/app:startDestination="@\+?id\/(\w+)"/)?.[1];
    for (const m of src.code.matchAll(/<(fragment|activity|dialog)\b([^>]*)>/g)) {
      const a = attrs(m[2]);
      const id = a['android:id']?.replace(/^@\+?id\//, '');
      const name = a['android:name'] ? shortName(a['android:name']) : null;
      if (!id || !name) continue;
      destinations.set(id, { target: name, how: m[1] === 'dialog' ? 'dialog' : 'push' });
      if (m[1] !== 'dialog') facts.routes.push({ route: `@id/${id}`, targets: [name], ...src.at(m.index) });
      if (id === start) facts.start.push({ targets: [name], ...src.at(m.index) });
    }
    for (const m of src.code.matchAll(/<action\b([^>]*)>/g)) {
      const a = attrs(m[1]);
      const id = a['android:id']?.replace(/^@\+?id\//, '');
      const to = a['app:destination']?.replace(/^@\+?id\//, '');
      if (id && to) actions.set(id, to);
    }
  }
  return { resolve: (id) => destinations.get(actions.get(id) ?? id) ?? null };
}

function readLayouts(ctx, files, facts, strings) {
  for (const rel of files.filter((f) => /\/res\/layout\/[^/]+\.xml$/.test(f))) {
    const name = layoutType(rel.split('/').pop().replace(/\.xml$/, ''));
    const src = xmlSource(rel, ctx.read(rel) ?? '');
    const type = facts.type({ name, kind: 'layout', file: rel, line: 1 });
    for (const m of src.code.matchAll(/<([A-Za-z][\w.]*)([^>]*)>/g)) {
      const a = attrs(m[2]);
      const at = src.at(m.index);
      const tag = shortName(m[1]);
      if (m[1] === 'include' && a.layout) addTo(type.calls, a.layout);
      else if (/^(?:fragment|FragmentContainerView)$/.test(tag) && a['android:name'] && !/NavHostFragment$/.test(a['android:name'])) addTo(type.calls, shortName(a['android:name']));
      else if (!LAYOUT_ONLY.test(tag)) addTo(type.elements, tag, 60);
      if (m[1].includes('.') && !/^(?:androidx|android|com\.google)\./.test(m[1])) addTo(type.calls, tag);
      for (const [attr, value] of Object.entries(a)) {
        const color = fromResourceHex(value);
        if (color && !attr.startsWith('tools:')) facts.use('color', { value: color }, name, at);
        else if (/^@color\/\w+$/.test(value)) facts.use('color', { token: value }, name, at);
        else if (/^@dimen\/\w+$/.test(value)) facts.tokens.filter((t) => t.name === value).forEach((t) => facts.use(t.kind, { token: value }, name, at));
        else if (/^@style\/\w/.test(value)) facts.use('text_style', { token: value }, name, at);
        else if (/^\?(?:attr\/)?color\w+$/.test(value)) facts.use('color', { token: `theme.${value.replace(/^\?(?:attr\/)?/, '')}` }, name, at);
        else if (/^@(?:drawable|mipmap)\/\w+$/.test(value)) facts.images.push({ name: shortName(value.replace('/', '.')), owner: name, ...at });
        if (/:(?:text|hint|title|contentDescription)$/.test(attr) && value) addTo(type.texts, strings.get(value.replace(/^@string\//, '')) ?? (/^@/.test(value) ? null : value), 40);
        const n = numberOf(value);
        if (n && /:(?:padding|layout_margin)\w*$/.test(attr)) facts.use('spacing', { value: n }, name, at);
        if (n && /[cC]ornerRadius$/.test(attr)) facts.use('radius', { value: n }, name, at);
        if (n && /[eE]levation$/.test(attr)) facts.use('elevation', { value: n }, name, at);
      }
      const details = { ...(a['android:textSize'] ? { size: numberOf(a['android:textSize']) ?? a['android:textSize'] } : {}), ...(a['android:textStyle'] ? { weight: a['android:textStyle'] } : {}), ...(a['android:fontFamily'] ? { font: a['android:fontFamily'].replace(/^@font\//, '') } : {}) };
      if (Object.keys(details).length) facts.use('text_style', { value: describeStyle(details), details }, name, at);
    }
  }
}

function readManifest(ctx, files, facts) {
  for (const rel of files.filter((f) => f.endsWith('AndroidManifest.xml'))) {
    const src = xmlSource(rel, ctx.read(rel) ?? '');
    for (const m of src.code.matchAll(/<activity\b([^>]*[^/])>([\s\S]*?)<\/activity>/g)) {
      const name = attrs(m[1])['android:name'];
      if (name && /android\.intent\.category\.LAUNCHER/.test(m[2])) facts.start.push({ targets: [shortName(name)], ...src.at(m.index) });
    }
  }
}

// ---------------------------------------------------------------- code
function describeFile(src, consts) {
  src.blocks = [];
  src.each(/\b(?:class|object|interface)\s+([A-Z]\w*)/, (m, index) => {
    const rest = src.code.slice(index + m[0].length);
    const open = rest.search(/[{}]|\n\s*\n/);
    const has = open >= 0 && rest[open] === '{';
    const range = has ? src.span(index + m[0].length + open) : null;
    src.blocks.push({ kind: 'class', name: m[1], header: rest.slice(0, open < 0 ? 300 : open), index, start: range?.start ?? index, end: range?.end ?? index });
    // object Orders : Screen("orders") is read later as Screen.Orders.route
    const route = src.raw.slice(index + m[0].length).match(/^\s*:\s*\w+\s*\(\s*(?:route\s*=\s*)?"([^"\n]*)"/);
    if (route) for (const outer of ['', ...src.blocks.filter((b) => b.start < index && b.end > index).map((b) => `${b.name}.`)]) consts.set(`${outer}${m[1]}.route`, route[1]);
  });
  src.each(/@Composable\b/, (m, index) => {
    const f = src.code.slice(index, index + 600).match(/^@Composable(?:\s*@\w+(?:\([^)]*\))?)*\s*(?:(?:private|internal|public)\s+)?fun\s+(?:<[^>]*>\s*)?(?:\w+\.)?([A-Z]\w*)\s*\(/);
    if (!f || /@Preview/.test(src.code.slice(Math.max(0, index - 120), index + f[0].length).split(/\}\s*/).pop())) return;
    const params = src.span(index + f[0].length - 1);
    const after = src.code.slice(params.end + 1).match(/^\s*(?::\s*\w+\s*)?([{=])/);
    if (!after) return;
    const at = params.end + after[0].length;
    const range = after[1] === '{' ? src.span(at) : { start: at, end: at + Math.max(0, src.code.slice(at).search(/\n\s*\n|$/)) };
    src.blocks.push({ kind: 'composable', name: f[1], header: '', index, ...range });
  });
  for (const m of src.raw.matchAll(/\b(?:const\s+)?val\s+(\w+)(?:\s*:\s*String)?\s*=\s*"([^"\n]*)"/g)) {
    const owners = src.blocks.filter((b) => b.kind === 'class' && m.index > b.start && m.index < b.end && b.name !== 'Companion').map((b) => b.name);
    consts.set([...owners, m[1]].join('.'), m[2]);
    consts.set(m[1], m[2]);
    if (owners.length) consts.set(`${owners.at(-1)}.${m[1]}`, m[2]);
  }
  const inside = (i) => src.blocks.filter((b) => i >= b.start && i < b.end).sort((a, b) => b.start - a.start);
  src.ownerAt = (i) => (inside(i).find((b) => b.kind === 'composable') ?? inside(i).at(-1))?.name ?? null;
  src.nameAt = (i) => {
    const m = src.code.slice(Math.max(0, i - 160), i).match(/(?:^|[\s;{}])val\s+(\w+)(?:\s*:\s*[\w.]+)?\s*=\s*$/);
    if (!m || inside(i).some((b) => b.kind === 'composable')) return null;
    const cls = inside(i)[0];
    if (cls && src.code.slice(cls.start, i).split('{').length !== src.code.slice(cls.start, i).split('}').length) return null;
    return cls ? `${cls.name}.${m[1]}` : m[1];
  };
  return src;
}

function parseTextStyle(src, open) {
  const a = src.named(src.span(open), '=');
  const out = {};
  if (a.fontFamily) out.font = a.fontFamily.text.replace(/^FontFamily\./, '');
  if (a.fontSize) out.size = numberOf(a.fontSize.text) ?? a.fontSize.text;
  if (a.fontWeight) out.weight = a.fontWeight.text.replace(/^FontWeight\./, '');
  if (a.lineHeight) out.line_height = numberOf(a.lineHeight.text) ?? a.lineHeight.text;
  if (a.letterSpacing) out.letter_spacing = numberOf(a.letterSpacing.text) ?? a.letterSpacing.text;
  return out;
}

function collectCompose(src, facts) {
  const themes = [];
  const inTheme = (i) => themes.some((r) => i >= r.start && i < r.end);
  const COLOR = /(?<![\w.])Color\s*\(\s*0x([0-9A-Fa-f]{8})\s*\)|(?<![\w.])Color\.(Black|White|Red|Green|Blue|Gray|LightGray|DarkGray|Yellow|Cyan|Magenta)\b/;
  const NAMES = { Black: '#000000', White: '#FFFFFF', Red: '#FF0000', Green: '#00FF00', Blue: '#0000FF', Gray: '#888888', LightGray: '#CCCCCC', DarkGray: '#444444', Yellow: '#FFFF00', Cyan: '#00FFFF', Magenta: '#FF00FF' };
  const valueOf = (m) => (m[1] ? { value: fromArgb(m[1]) } : { value: NAMES[m[2]], label: `Color.${m[2]}` });

  src.each(/\b(light|dark)(?:ColorScheme|Colors)\s*\(/, (m, index, open) => {
    const range = src.span(open);
    themes.push(range);
    facts.themes.push({ name: src.nameAt(index) ?? `${m[1]}ColorScheme`, mode: m[1], ...src.at(index) });
    for (const a of src.args(range, '=')) {
      if (!a.name) continue;
      const c = a.text.match(COLOR);
      const at = src.at(a.start);
      if (c) facts.token('color', `theme.${a.name}`, valueOf(c).value, at, { theme: m[1] });
      else if (/^[\w.]+$/.test(a.text)) facts.token('reference', `theme.${a.name}`, null, at, { theme: m[1], reference: a.text });
    }
  });
  src.each(/(?<![\w.])Typography\s*\(/, (m, index, open) => {
    const range = src.span(open);
    themes.push(range);
    for (const a of src.args(range, '=')) {
      const call = a.name && src.code.slice(a.start, a.end).match(/^TextStyle\s*\(/);
      if (call) facts.token('text_style', `theme.typography.${a.name}`, null, src.at(a.start), { details: parseTextStyle(src, a.start + call[0].length - 1) });
    }
  });
  src.each(COLOR, (m, index) => {
    if (inTheme(index)) return;
    const c = valueOf(m);
    const name = src.nameAt(index);
    if (name) facts.token('color', name, c.value, src.at(index));
    else facts.use('color', c, src.ownerAt(index), src.at(index));
  });
  src.each(/(?<![\w.])(?:TextStyle|Text)\s*\(/, (m, index, open) => {
    if (inTheme(index)) return;
    const details = parseTextStyle(src, open);
    if (!Object.keys(details).length) return;
    const name = m[0].startsWith('TextStyle') ? src.nameAt(index) : null;
    if (name) facts.token('text_style', name, null, src.at(index), { details });
    else facts.use('text_style', { value: describeStyle(details), details }, src.ownerAt(index), src.at(index));
  });
  src.each(THEME_COLOR, (m, index) => {
    const color = m[1] !== 'typography';
    facts.use(color ? 'color' : 'text_style', { token: color ? `theme.${m[2]}` : `theme.typography.${m[2]}` }, src.ownerAt(index), src.at(index));
  });
  const dp = (kind) => (m, index) => facts.use(kind, { value: Number(m[1]) }, src.ownerAt(index), src.at(index));
  src.each(/\bpadding\s*\(([^()]*)\)/, (m, index) => [...m[1].matchAll(/(\d+(?:\.\d+)?)\.dp/g)].forEach((x) => dp('spacing')(x, index)));
  src.each(/\b(?:spacedBy|Spacer)\s*\((?:[^()]|\([^()]*\))*?(\d+(?:\.\d+)?)\.dp/, dp('spacing'));
  src.each(/\bRoundedCornerShape\s*\(\s*(\d+(?:\.\d+)?)\.dp/, dp('radius'));
  src.each(/\bval\s+(\w+)(?:\s*:\s*Dp)?\s*=\s*(\d+(?:\.\d+)?)\.dp/, (m, index) => {
    const name = src.nameAt(index + m[0].lastIndexOf(m[2]));
    const kind = name ? dimensionKind(m[1], name) : null;
    if (kind) facts.token(kind, name, Number(m[2]), src.at(index));
  });
  src.each(/(?<![\w.])Icons(?:\.\w+)*\.([A-Z]\w*)\.(\w+)/, (m, index) => facts.icons.push({ name: m[0], owner: src.ownerAt(index), ...src.at(index) }));
  src.each(/\bR\.(color|drawable|mipmap|style|dimen|font)\.(\w+)/, (m, index) => {
    const at = src.at(index);
    const owner = src.ownerAt(index);
    const token = `@${m[1]}/${m[2]}`;
    if (m[1] === 'drawable' || m[1] === 'mipmap') facts.images.push({ name: m[2], owner, ...at });
    else if (m[1] !== 'font') for (const kind of new Set(facts.tokens.filter((t) => t.name === token).map((t) => t.kind))) facts.use(kind, { token }, owner, at);
  });
}

function linkNamedValues(sources, facts) {
  const named = new Map(facts.tokens.filter((t) => !/^(?:theme\.|@)/.test(t.name)).map((t) => [t.name, t]));
  facts.tokens = facts.tokens.flatMap((t) => {
    if (t.kind !== 'reference') return [t];
    const target = named.get(t.reference) ?? [...named.values()].find((x) => x.name.endsWith(`.${t.reference}`));
    return target ? [{ ...t, kind: target.kind, value: target.value, reference: target.name }] : [];
  });
  for (const src of sources) {
    src.each(/(?<![\w.])([A-Za-z_]\w*)(?:\.(\w+))?/, (m, index) => {
      const t = (m[2] && named.get(`${m[1]}.${m[2]}`)) || named.get(m[1]);
      const at = src.at(index);
      if (t && !(at.file === t.file && at.line === t.line)) facts.use(t.kind, { token: t.name }, src.ownerAt(index), at);
    });
  }
}

function collectTypes(src, facts, { consts, strings, graph }) {
  const routeOf = (expr) => {
    const text = String(expr ?? '').trim();
    const literal = unquote(text);
    if (literal !== null) return normalizeRoute(literal.replace(/\$\{([\w.]+)\}/g, (all, key) => consts.get(key) ?? all));
    return consts.has(text) ? normalizeRoute(consts.get(text)) : null;
  };
  const navigation = (type, range) => {
    const at = (index) => src.at(index).line;
    src.each(/\.navigate\s*(?:<[^()]*>)?\s*\(/, (m, index, open) => {
      const first = src.args(src.span(open), '=')[0];
      if (!first) return;
      const id = first.text.match(/^R\.id\.(\w+)$/)?.[1];
      if (id) {
        const d = graph.resolve(id);
        type.opens.push(d ? { how: d.how, targets: [d.target], line: at(index) } : { how: 'push', unresolved: first.text, line: at(index) });
        return;
      }
      const route = routeOf(first.text);
      type.opens.push(route === null ? { how: 'push', unresolved: first.text.slice(0, 80), line: at(index) } : { how: 'push', route, line: at(index) });
    }, range);
    src.each(/\bIntent\s*\([^()]*?,\s*(\w+)(?:::class\.java|\.class)/, (m, index) => type.opens.push({ how: 'push', targets: [m[1]], line: at(index) }), range);
    src.each(/\.(?:replace|add)\s*\(\s*[\w.]+\s*,\s*([A-Z]\w*)/, (m, index) => type.opens.push({ how: 'push', targets: [m[1]], line: at(index) }), range);
    src.each(/(?<![\w.])([A-Z]\w*(?:Dialog|Sheet|Fragment))\s*\([^()]*\)\s*\.show\s*\(/, (m, index) => type.opens.push({ how: /Sheet/.test(m[1]) ? 'sheet' : 'dialog', targets: [m[1]], line: at(index) }), range);
  };

  // NavHost: composable("orders") { OrdersScreen(onOpen = { nav.navigate("orders/$id") }) }
  const hosts = [];
  src.each(/(?<![\w.])(?:composable|dialog|bottomSheet)\s*(?:<\s*([\w.]+)\s*>)?\s*[({]/, (m, index, open) => {
    let route = m[1] ?? null;
    let range = src.span(open);
    if (src.code[open] === '(') {
      const args = src.args(range, '=');
      const first = args.find((a) => a.name === 'route') ?? args.find((a) => !a.name);
      if (!route && first) {
        route = routeOf(first.text);
        if (route === null) facts.note(`${src.rel}:${src.at(index).line}: the route "${first.text.slice(0, 60)}" is built at run time and could not be read.`);
      }
      const brace = src.code.slice(range.end + 1).match(/^\s*\{/);
      if (!brace) return;
      range = src.span(range.end + brace[0].length);
    }
    const targets = constructed(src, range);
    if (!targets.length) return;
    facts.routes.push({ route, targets, ...src.at(index) });
    hosts.push({ targets, ...range });
  });
  src.each(/(?<![\w.])NavHost\s*\(/, (m, index, open) => {
    const start = src.named(src.span(open), '=').startDestination;
    if (start) facts.start.push({ route: routeOf(start.text), targets: [], ...src.at(index) });
  });

  for (const b of src.blocks) {
    const at = src.at(b.index);
    const isActivity = b.kind === 'class' && /[:\s]\s*(?:extends\s+)?\w*Activity\b/.test(b.header);
    const isFragment = b.kind === 'class' && /[:\s]\s*(?:extends\s+)?\w*Fragment\b/.test(b.header);
    if (b.kind !== 'composable' && !isActivity && !isFragment) continue;
    const dialog = /DialogFragment|BottomSheet/.test(b.header);
    const type = facts.type({ name: b.name, kind: b.kind === 'composable' ? 'composable' : isActivity ? 'activity' : 'fragment', ...at });
    if (isActivity) type.screen = { confidence: 'high', evidence: 'activity' };
    else if (isFragment && !dialog) type.screen = { confidence: 'high', evidence: 'fragment' };
    else if (/(Screen|Page)$/.test(b.name)) type.screen = { confidence: 'high', evidence: 'composable name' };
    for (const name of constructed(src, b)) {
      addTo(type.calls, name);
      if (ELEMENTS.has(name)) addTo(type.elements, name);
    }
    const scope = src.code.slice(b.index, b.end);
    for (const m of scope.matchAll(/\bR\.layout\.(\w+)/g)) addTo(type.calls, layoutType(m[1]));
    for (const m of scope.matchAll(/\b([A-Z]\w*)Binding\s*(?:\.inflate|\.bind|::inflate|::bind)/g)) addTo(type.calls, layoutType(m[1].replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()));
    for (const m of src.raw.slice(b.start, b.end).matchAll(/\bText\s*\(\s*(?:text\s*=\s*)?"((?:[^"\\\n]|\\.)+)"|\bR\.string\.(\w+)/g)) addTo(type.texts, m[1] ?? strings.get(m[2]), 40);
    if (!hosts.some((h) => h.start >= b.start && h.end <= b.end)) navigation(type, b);
    else {
      // The host shows its screens through routes; it does not contain them.
      type.calls = type.calls.filter((c) => !hosts.some((h) => h.targets.includes(c)));
    }
  }
  return hosts.map((h) => ({ targets: h.targets, navigation: (type) => navigation(type, h) }));
}
