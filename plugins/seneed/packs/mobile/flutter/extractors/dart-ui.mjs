// Flutter UI facts: design tokens, themes, screens and navigation, read from Dart source and pubspec.yaml.
import { YAML } from '../../../../scripts/vendor/deps.mjs';
import { scanDart } from '../adapter/dart-source.mjs';
import { UiFacts, Source, addTo, constructed, describeStyle, dimensionKind, fromArgb, normalizeRoute, numberOf, rgba, unquote } from '../../../../core/utilities/ui.mjs';

const MATERIAL = { red: 'F44336', pink: 'E91E63', purple: '9C27B0', deepPurple: '673AB7', indigo: '3F51B5', blue: '2196F3', lightBlue: '03A9F4', cyan: '00BCD4', teal: '009688', green: '4CAF50', lightGreen: '8BC34A', lime: 'CDDC39', yellow: 'FFEB3B', amber: 'FFC107', orange: 'FF9800', deepOrange: 'FF5722', brown: '795548', grey: '9E9E9E', blueGrey: '607D8B', black: '000000', white: 'FFFFFF' };
const MATERIAL_ALPHA = { black87: 'DD000000', black54: '8A000000', black45: '73000000', black38: '61000000', black26: '42000000', black12: '1F000000', white70: 'B3FFFFFF', white60: '99FFFFFF', white54: '8AFFFFFF', white38: '62FFFFFF', white30: '4DFFFFFF', white24: '3DFFFFFF', white12: '1FFFFFFF', white10: '1AFFFFFF', transparent: '00000000' };

const COLOR = String.raw`(?:Color\s*\(\s*0x([0-9A-Fa-f]{1,8})\s*\)|Color\.fromARGB\s*\(([^)]*)\)|Color\.fromRGBO\s*\(([^)]*)\)|(?:Cupertino)?Colors\.(\w+)(?:\.shade(\d+)|\[(\d+)\])?)`;
const COLOR_RE = new RegExp(String.raw`(?<![\w.$])${COLOR}`, 'g');
const COLOR_ARG = new RegExp(String.raw`^(?:const\s+)?${COLOR}`);
const ELEMENTS = new Set('AppBar SliverAppBar CupertinoNavigationBar BottomNavigationBar NavigationBar NavigationRail BottomAppBar TabBar TabBarView Drawer ListView GridView CustomScrollView SingleChildScrollView PageView ReorderableListView Table DataTable Card ListTile ExpansionTile Stepper Form TextField TextFormField CupertinoTextField SearchBar Checkbox CheckboxListTile Radio RadioListTile Switch SwitchListTile Slider DropdownButton DropdownButtonFormField DropdownMenu PopupMenuButton ElevatedButton FilledButton TextButton OutlinedButton IconButton FloatingActionButton CupertinoButton InkWell GestureDetector Image SvgPicture CachedNetworkImage Icon CircleAvatar Chip ChoiceChip FilterChip Badge Tooltip CircularProgressIndicator LinearProgressIndicator RefreshIndicator AlertDialog SimpleDialog Dialog SnackBar BottomSheet Divider WebView GoogleMap'.split(' '));
const PUSH_NAMED = /\b(?:pushNamed|pushReplacementNamed|popAndPushNamed|pushNamedAndRemoveUntil|goNamed|toNamed|offNamed|offAllNamed)\s*(?:<[^()]*>)?\s*\(/;
const PUSH_PATH = /(?:\bcontext|\b_?router|\b(?:GoRouter|AutoRouter)\.of\s*\(\s*\w+\s*\))\s*\.\s*(?:router\s*\.\s*)?(?:go|push|pushReplacement|replace)\s*(?:<[^()]*>)?\s*\(/;

function parseColor(m) {
  if (m[1]) return { value: fromArgb(m[1]) };
  const args = m[2] ?? m[3];
  if (args !== undefined) {
    const n = args.split(',').map((x) => x.trim()).filter(Boolean).map((x) => (/^0x/i.test(x) ? parseInt(x, 16) : Number(x)));
    if (n.length < 4 || n.some(Number.isNaN)) return { value: null, label: m[0].replace(/^const\s+/, '') };
    return { value: m[2] !== undefined ? rgba(n[1], n[2], n[3], n[0] / 255) : rgba(...n) };
  }
  const shade = m[5] ?? m[6];
  const label = `Colors.${m[4]}${shade ? `.shade${shade}` : ''}`;
  if (MATERIAL_ALPHA[m[4]]) return { value: fromArgb(MATERIAL_ALPHA[m[4]]), label };
  return { value: MATERIAL[m[4]] && (!shade || shade === '500') ? `#${MATERIAL[m[4]]}` : null, label };
}

/** openSans -> Open Sans */
const spaced = (camel) => camel.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

/** A TextStyle(...) or GoogleFonts.x(...) call as plain values. */
function parseTextStyle(src, open, googleFont) {
  const out = googleFont ? { font: spaced(googleFont) } : {};
  for (const a of src.args(src.span(open))) {
    const value = numberOf(a.text) ?? a.text;
    if (a.name === 'fontSize') out.size = value;
    else if (a.name === 'fontWeight') out.weight = a.text.replace(/^FontWeight\./, '');
    else if (a.name === 'fontFamily') out.font = unquote(a.text) ?? a.text;
    else if (a.name === 'height') out.line_height = value;
    else if (a.name === 'letterSpacing') out.letter_spacing = value;
    else if (a.name === 'fontStyle' && /italic/.test(a.text)) out.italic = true;
    else if (a.name === 'color') {
      const m = a.text.match(COLOR_ARG);
      out.color = m ? parseColor(m).value ?? parseColor(m).label : a.text;
    }
  }
  return out;
}

export function extractDartUi(ctx, comp, files) {
  const facts = new UiFacts('flutter');
  const strings = new Map();
  const sources = files.map((rel) => {
    const { code, noComments } = scanDart(ctx.read(rel) ?? '');
    return describeFile(new Source(rel, code, noComments), strings);
  });
  readPubspec(ctx, comp, facts);
  for (const src of sources) collectStyle(src, facts);
  linkNamedValues(sources, facts);
  for (const src of sources) {
    collectTypes(src, facts, strings);
    collectRoutes(src, facts, strings);
  }
  const prefix = comp.root === '.' ? '' : `${comp.root}/`;
  for (const i of facts.images) i.missing = !i.dynamic && /^(assets|images)\//.test(i.name) && !ctx.exists(prefix + i.name);
  return facts;
}

/** Finds the classes and route constants of a file, and which values it names. */
function describeFile(src, strings) {
  src.classes = [];
  src.each(/\b(?:class|mixin|enum|extension)\s+(\w+)([^{;]*)\{/, (m, index, open) => {
    const state = m[2].match(/\bextends\s+\w*State\s*<\s*(\w+)/)?.[1];
    src.classes.push({ name: m[1], owner: state ?? m[1], header: m[2], index, ...src.span(open) });
  });
  src.classAt = (i) => src.classes.find((c) => i > c.start && i < c.end) ?? null;
  src.ownerAt = (i) => src.classAt(i)?.owner ?? null;
  for (const m of src.raw.matchAll(/\b(?:static\s+)?const\s+(?:String\s+)?(\w+)\s*=\s*(['"])([^'"\n]*)\2/g)) {
    const cls = src.classAt(m.index);
    strings.set(cls ? `${cls.name}.${m[1]}` : m[1], m[3]);
  }
  // A value is named when it is a public member of the file or a class, not a local variable.
  src.nameAt = (i) => {
    const before = src.code.slice(Math.max(0, i - 220), i);
    const m = before.match(/(?:^|[;{}])\s*(?:(?:static|const|final|late)\s+)+(?:[A-Za-z]\w*(?:<[^>]*>)?\??\s+)?(\w+)\s*=\s*(?:const\s+)?$/) ?? before.match(/\bget\s+(\w+)\s*=>\s*(?:const\s+)?$/);
    if (!m || m[1].startsWith('_')) return null;
    const cls = src.classAt(i);
    let depth = 0;
    for (const c of src.code.slice(cls ? cls.start : 0, i)) depth += c === '{' ? 1 : c === '}' ? -1 : 0;
    return depth > 0 ? null : cls ? `${cls.name}.${m[1]}` : m[1];
  };
  return src;
}

function readPubspec(ctx, comp, facts) {
  const prefix = comp.root === '.' ? '' : `${comp.root}/`;
  const rel = `${prefix}pubspec.yaml`;
  let doc = null;
  try {
    doc = YAML.parse(ctx.read(rel) ?? '');
  } catch {
    facts.note(`${rel} cannot be parsed, so its fonts and assets are missing.`);
  }
  for (const f of doc?.flutter?.fonts ?? []) {
    const files = f.fonts ?? [];
    facts.font(f.family, 'bundled', { file: rel, line: null }, { files: files.map((x) => x.asset).filter(Boolean), weights: [...new Set(files.map((x) => x.weight).filter(Boolean).map(String))] });
  }
  const declared = (doc?.flutter?.assets ?? []).map((a) => prefix + String(a?.path ?? a));
  facts.image_files = ctx.files.filter((f) => /\.(png|jpe?g|svg|webp|gif)$/i.test(f) && declared.some((d) => (d.endsWith('/') ? f.startsWith(d) : f === d))).map((f) => f.slice(prefix.length));
}

/** Reads a theme object: every named argument becomes a value such as theme.colorScheme.primary. */
function collectTheme(src, facts, range, prefix, theme) {
  for (const a of src.args(range)) {
    if (!a.name) continue;
    const path = [...prefix, a.name];
    const name = `theme.${path.join('.')}`;
    const at = src.at(a.start);
    const color = a.text.match(COLOR_ARG);
    if (color && !/^\s*\./.test(a.text.slice(color[0].length))) {
      const c = parseColor(color);
      facts.token('color', name, c.value, at, { theme, ...(c.label ? { label: c.label } : {}) });
      continue;
    }
    const code = src.code.slice(a.start, a.end);
    const style = code.match(/^(?:const\s+)?(?:TextStyle|GoogleFonts\.(\w+))\s*\(/);
    const call = code.match(/^(?:const\s+)?[A-Z]\w*(?:\.\w+)*\s*\(/);
    if (style) {
      const details = parseTextStyle(src, a.start + style[0].length - 1, style[1]);
      facts.token('text_style', name, null, at, { theme, details });
    } else if (a.name === 'fontFamily') facts.font(unquote(a.text), 'theme', at);
    else if (call) collectTheme(src, facts, src.span(a.start + call[0].length - 1), path, theme);
    else if (/^[A-Za-z_]\w*(\.\w+)?$/.test(a.text) && !/^(true|false|null)$/.test(a.text)) facts.token('reference', name, null, at, { theme, reference: a.text });
  }
}

function collectStyle(src, facts) {
  const themes = [];
  const within = (ranges, i) => ranges.some((r) => i >= r.start && i < r.end);

  src.each(/(?<![\w.])(ThemeData|CupertinoThemeData|ColorScheme|TextTheme)(\.\w+)?\s*\(/, (m, index, open) => {
    if (within(themes, index)) return;
    const range = src.span(open);
    themes.push(range);
    const before = src.code.slice(Math.max(0, index - 160), index);
    const dark = /\.dark/.test(m[2] ?? '') || /Brightness\.dark/.test(src.code.slice(range.start, range.end)) || /dark\w*\s*(?:\([^)]*\)\s*)?(?:=>|=|:|\{\s*return)\s*(?:const\s+)?$/i.test(before);
    const mode = dark ? 'dark' : 'light';
    if (/ThemeData$/.test(m[1])) facts.themes.push({ name: src.nameAt(index) ?? src.ownerAt(index) ?? m[1], mode, ...src.at(index) });
    collectTheme(src, facts, range, m[1] === 'ColorScheme' ? ['colorScheme'] : m[1] === 'TextTheme' ? ['textTheme'] : [], mode);
  });

  // Text styles come before colors: a color inside a named style belongs to that style.
  const named = [];
  src.each(/(?<![\w.])(?:TextStyle|GoogleFonts\.(\w+))\s*\(/, (m, index, open) => {
    const at = src.at(index);
    if (m[1]?.endsWith('TextTheme')) return facts.font(spaced(m[1].replace(/TextTheme$/, '')), 'google_fonts', at);
    const details = parseTextStyle(src, open, m[1]);
    facts.font(details.font, m[1] ? 'google_fonts' : 'text_style', at, { weights: details.weight ? [details.weight] : [] });
    if (within(themes, index)) return;
    const name = src.nameAt(index);
    if (name) {
      facts.token('text_style', name, null, at, { details });
      named.push(src.span(open));
    } else if (details.size !== undefined || details.weight || details.font) facts.use('text_style', { value: describeStyle(details), details }, src.ownerAt(index), at);
  });

  const addColor = (c, index) => {
    const at = src.at(index);
    const name = src.nameAt(index);
    const shade = src.code.slice(Math.max(0, index - 40), index).match(/(?<!\w)(\d{2,3})\s*:\s*(?:const\s+)?$/);
    if (name) return facts.token('color', name, c.value, at, c.label ? { label: c.label } : {});
    if (shade) {
      // MaterialColor(0xFF..., { 50: Color(...), ... })
      const swatch = src.nameAt(src.code.lastIndexOf('MaterialColor', index));
      if (swatch) return facts.token('color', `${swatch}.${shade[1]}`, c.value, at);
    }
    if (within(named, index) || c.label === 'Colors.transparent') return undefined;
    return facts.use('color', { value: c.value ?? c.label, ...(c.label ? { label: c.label } : {}) }, src.ownerAt(index), at);
  };
  for (const m of src.code.matchAll(COLOR_RE)) if (!within(themes, m.index)) addColor(parseColor(m), m.index);
  src.each(/(?<![\w.])MaterialColor\s*\(\s*0x([0-9A-Fa-f]{8})/, (m, index) => src.nameAt(index) && facts.token('color', src.nameAt(index), fromArgb(m[1]), src.at(index)));
  src.each(/\b(colorScheme|textTheme)\s*\.\s*(\w+)/, (m, index) => facts.use(m[1] === 'colorScheme' ? 'color' : 'text_style', { token: `theme.${m[1]}.${m[2]}` }, src.ownerAt(index), src.at(index)));

  // Spacing, radius, elevation and shadows.
  const number = (kind, index, value) => {
    if (!value || within(themes, index)) return;
    const name = src.nameAt(index);
    if (name) facts.token(kind, name, value, src.at(index));
    else facts.use(kind, { value }, src.ownerAt(index), src.at(index));
  };
  src.each(/\bEdgeInsets(?:Directional)?\.(?:all|symmetric|only|fromLTRB|fromSTEB)\s*\(/, (m, index, open) => src.args(src.span(open)).forEach((a) => number('spacing', index, numberOf(a.text))));
  src.each(/(?<![\w.])(?:SizedBox|Gap|SliverGap)\s*\(/, (m, index, open) => {
    const args = src.args(src.span(open));
    if (args.some((a) => a.name === 'child')) return;
    for (const a of args) if (!a.name || a.name === 'height' || a.name === 'width') number('spacing', index, numberOf(a.text));
  });
  src.each(/\b(?:BorderRadius|Radius)\.circular\s*\(/, (m, index, open) => number('radius', index, numberOf(src.raw.slice(open + 1, src.span(open).end))));
  src.each(/\belevation\s*:\s*(\d+(?:\.\d+)?)/, (m, index) => number('elevation', index, Number(m[1])));
  src.each(/(?<![\w.])BoxShadow\s*\(/, (m, index, open) => {
    const a = src.named(src.span(open));
    const offset = a.offset?.text.replace(/^(?:const\s+)?Offset\(|\)$/g, '');
    facts.use('shadow', { value: [`blur ${a.blurRadius?.text ?? 0}`, a.spreadRadius ? `spread ${a.spreadRadius.text}` : null, offset ? `offset ${offset}` : null].filter(Boolean).join(', ') }, src.ownerAt(index), src.at(index));
  });
  src.each(/(?<=[;{}]\s*)(?:(?:static|const|final)\s+)+(?:(?:double|int|num)\s+)?(\w+)\s*=\s*(\d+(?:\.\d+)?)\s*;/, (m, index) => {
    const name = src.nameAt(index + m[0].lastIndexOf(m[2]));
    const kind = name ? dimensionKind(m[1], src.classAt(index)?.name) : null;
    if (kind) facts.token(kind, name, Number(m[2]), src.at(index));
  });

  src.each(/(?<![\w.])(Icons|CupertinoIcons|FontAwesomeIcons)\.(\w+)/, (m, index) => facts.icons.push({ name: `${m[1]}.${m[2]}`, owner: src.ownerAt(index), ...src.at(index) }));
  for (const m of src.raw.matchAll(/(['"])([^'"\n]+\.(?:png|jpe?g|svg|webp|gif))\1/gi)) facts.images.push({ name: m[2], dynamic: m[2].includes('$') || /^https?:/.test(m[2]), owner: src.ownerAt(m.index), ...src.at(m.index) });
}

/** Resolves theme values that point to a named value, and counts the places that read named values. */
function linkNamedValues(sources, facts) {
  const named = new Map(facts.tokens.filter((t) => !t.name.startsWith('theme.')).map((t) => [t.name, t]));
  facts.tokens = facts.tokens.flatMap((t) => {
    if (t.kind !== 'reference') return [t];
    const target = named.get(t.reference);
    return target ? [{ ...t, kind: target.kind, value: target.value, ...(target.details ? { details: target.details } : {}) }] : [];
  });
  for (const src of sources) {
    src.each(/(?<![\w.$])([A-Za-z_]\w*)(?:\.(\w+))?/, (m, index) => {
      const t = (m[2] && named.get(`${m[1]}.${m[2]}`)) || named.get(m[1]);
      const at = src.at(index);
      if (t && !(at.file === t.file && at.line === t.line)) facts.use(t.kind, { token: t.name }, src.ownerAt(index), at);
    });
  }
}

/** A route written as text or as a constant; null when it is only known at run time. */
function routeOf(expr, strings) {
  const text = String(expr ?? '').replace(/^const\s+/, '').trim();
  const literal = unquote(text);
  if (literal !== null) return normalizeRoute(literal.replace(/\$\{?([A-Za-z_]\w*\.\w+)\}?/g, (all, key) => strings.get(key) ?? all));
  return strings.has(text) ? normalizeRoute(strings.get(text)) : null;
}

function collectTypes(src, facts, strings) {
  for (const cls of src.classes) {
    const widget = /\bextends\s+\w*Widget\b/.test(cls.header);
    if (!widget && cls.owner === cls.name) continue;
    const at = src.at(cls.index);
    // A State class describes its widget, which is usually declared just above it.
    const type = facts.types.find((t) => t.name === cls.owner && (!widget || t.file === at.file)) ?? facts.type({ name: cls.owner, kind: 'widget', ...at });
    if (/(Screen|Page)$/.test(cls.owner)) type.screen = { confidence: 'high', evidence: 'class name' };
    else if (!type.screen) {
      const body = src.code.slice(cls.start, cls.end);
      if (/\b\w*Scaffold\s*\(/.test(body) && !/\b(?:Material|Cupertino|Widgets)App\b/.test(body)) type.screen = { confidence: 'medium', evidence: 'builds a Scaffold' };
    }
    for (const name of constructed(src, cls)) {
      addTo(type.calls, name);
      if (ELEMENTS.has(name)) addTo(type.elements, name);
    }
    const open = (fields, index) => type.opens.push({ ...fields, line: src.at(index).line });
    const direct = (how) => (m, index, o) => open({ how: typeof how === 'string' ? how : how(m), targets: constructed(src, src.span(o)) }, index);
    src.each(/(?<![\w.])(?:MaterialPageRoute|CupertinoPageRoute|PageRouteBuilder)\s*(?:<[^()]*>)?\s*\(/, direct('push'), cls);
    src.each(/\bGet\.(?:to|off|offAll)\s*(?:<[^()]*>)?\s*\(/, direct('push'), cls);
    src.each(/(?<![\w.])show(Dialog|CupertinoDialog|GeneralDialog|ModalBottomSheet|CupertinoModalPopup|BottomSheet)\s*(?:<[^()]*>)?\s*\(/, direct((m) => (/Sheet|Popup/.test(m[1]) ? 'sheet' : 'dialog')), cls);
    const byRoute = (m, index, o) => {
      const first = src.args(src.span(o)).find((a) => !a.name && a.text !== 'context');
      if (!first || /PageRoute/.test(first.text)) return;
      if (/^(?:const\s+)?[A-Z]\w*Route\s*\(/.test(first.text)) return open({ how: 'push', targets: constructed(src, first) }, index);
      const route = routeOf(first.text, strings);
      return open(route === null ? { how: 'push', unresolved: first.text.slice(0, 80) } : { how: 'push', route }, index);
    };
    src.each(PUSH_NAMED, byRoute, cls);
    src.each(PUSH_PATH, byRoute, cls);
    for (const m of src.raw.slice(cls.start, cls.end).matchAll(/(?:\bText\s*\(\s*|\b(?:labelText|hintText|tooltip|semanticLabel|title|label)\s*:\s*)(?:const\s+)?(['"])((?:(?!\1)[^\n\\]|\\.)+)\1/g)) addTo(type.texts, m[2], 40);
  }
}

function collectRoutes(src, facts, strings) {
  const unread = (expr, index) => facts.note(`${src.rel}:${src.at(index).line}: the route "${expr.slice(0, 60)}" is built at run time and could not be read.`);
  const add = (expr, range, index, extra = {}) => {
    const route = routeOf(expr, strings);
    const targets = constructed(src, range);
    if (route === null) unread(expr, index);
    if (targets.length) facts.routes.push({ route, targets, ...extra, ...src.at(index) });
  };
  // MaterialApp(home: ..., routes: { '/orders': (context) => ... })
  src.each(/(?<![\w.])\w*App(?:\.router)?\s*\(/, (m, index, open) => {
    const { home } = src.named(src.span(open));
    if (home) facts.start.push({ targets: constructed(src, home), ...src.at(home.start) });
  });
  src.each(/\{/, (m, index) => {
    const before = src.code.slice(Math.max(0, index - 120), index);
    if (!/(?:\broutes\b\s*(?::|=>|=)\s*|\bWidgetBuilder\s*>[^;]*(?:=>|=|return)\s*)(?:const\s+)?(?:<[^{}]*>\s*)?$/.test(before)) return;
    for (const a of src.args(src.span(index))) {
      const colon = a.name ? -1 : src.code.slice(a.start, a.end).indexOf(':');
      if (colon > 0) add(src.raw.slice(a.start, a.start + colon), { start: a.start + colon, end: a.end }, a.start);
    }
  });
  src.each(/\b(?:initialRoute|initialLocation)\s*:\s*/, (m, index) => {
    const route = routeOf(src.raw.slice(index + m[0].length).match(/^(?:(['"])[^'"\n]*\1|[\w.]+)/)?.[0], strings);
    if (route) facts.start.push({ route, targets: [], ...src.at(index) });
  });
  // go_router: a nested path is relative to its parent.
  const go = [];
  src.each(/(?<![\w.])GoRoute\s*\(/, (m, index, open) => {
    const range = src.span(open);
    const args = src.named(range);
    go.push({ index, ...range, args, path: routeOf(args.path?.text, strings) });
  });
  for (const g of go) {
    const builder = g.args.builder ?? g.args.pageBuilder;
    if (!builder || !g.args.path) continue;
    if (g.path === null) unread(g.args.path.text, g.index);
    const parents = go.filter((p) => p.index < g.index && p.end > g.end).map((p) => p.path ?? '');
    const route = g.path === null || g.path.startsWith('/') ? g.path : [...parents, g.path].join('/').replace(/\/{2,}/g, '/');
    facts.routes.push({ route, name: routeOf(g.args.name?.text, strings), targets: constructed(src, builder), ...src.at(g.index) });
  }
  // GetX, and onGenerateRoute with a switch.
  src.each(/(?<![\w.])GetPage\s*(?:<[^()]*>)?\s*\(/, (m, index, open) => {
    const args = src.named(src.span(open));
    if (args.name && args.page) add(args.name.text, args.page, index);
  });
  src.each(/\bcase\s/, (m, index) => {
    const head = src.raw.slice(index, index + 200).match(/^case\s+((['"])[^'"\n]*\2|[\w.]+)\s*:/);
    if (!head) return;
    const start = index + head[0].length;
    const stop = src.code.slice(start).search(/\bcase\s|\bdefault\s*:/);
    const range = { start, end: stop < 0 ? Math.min(src.code.length, start + 1500) : start + stop };
    if (/PageRoute/.test(src.code.slice(range.start, range.end))) add(head[1], range, index);
  });
}
