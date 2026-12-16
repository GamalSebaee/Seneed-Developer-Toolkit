// iOS UI facts: asset catalogs, SwiftUI views, UIKit view controllers and storyboards.
// Partial: interfaces built at run time, and Objective-C code, are not read.
import { stripCLike } from '../../../../core/utilities/source.mjs';
import { UiFacts, Source, addTo, constructed, describeStyle, dimensionKind, fromWebHex, numberOf, rgba, unquote } from '../../../../core/utilities/ui.mjs';

const ELEMENTS = new Set('NavigationView NavigationStack NavigationSplitView TabView List ScrollView LazyVStack LazyHStack LazyVGrid LazyHGrid Grid Form Section Table Button NavigationLink Menu Link TextField SecureField TextEditor Toggle Picker DatePicker Slider Stepper Image AsyncImage Label ProgressView Gauge Map Alert UILabel UIButton UITextField UITextView UIImageView UITableView UICollectionView UISwitch UISlider UISegmentedControl UIScrollView UIStackView UIActivityIndicatorView WKWebView MKMapView Tab TabSection ContentUnavailableView GlassEffectContainer WebView Chart PhotosPicker ShareLink DisclosureGroup GroupBox ControlGroup LabeledContent ColorPicker MultiDatePicker TimelineView Canvas VideoPlayer RealityView SignInWithAppleButton ProductView SubscriptionStoreView OutlineGroup ViewThatFits LazyImage KFImage'.split(' '));
const SYSTEM_COLORS = 'red|orange|yellow|green|mint|teal|cyan|blue|indigo|purple|pink|brown|white|gray|black|clear|primary|secondary|accentColor';
const TEXT_STYLES = 'largeTitle|title|title2|title3|headline|subheadline|body|callout|footnote|caption|caption2';
const COLOR_MODIFIERS = 'foregroundColor|foregroundStyle|background|backgroundStyle|tint|accentColor|fill|stroke|border|listRowBackground';

export function extractSwiftUi(ctx, files) {
  const facts = new UiFacts('ios');
  readAssets(ctx, files, facts);
  readPlists(ctx, files, facts);
  const sources = files.filter((f) => f.endsWith('.swift')).map((rel) => {
    const text = ctx.read(rel) ?? '';
    return describeFile(new Source(rel, stripCLike(text, { charLiterals: false }), stripCLike(text, { charLiterals: false, keepStrings: true })));
  });
  for (const src of sources) collectStyle(src, facts);
  linkNamedValues(sources, facts);
  const named = routeTypes(sources);
  for (const src of sources) collectTypes(src, facts);
  for (const src of sources) collectDestinations(src, facts);
  for (const src of sources) collectValueLinks(src, facts, named);
  collectTabs(sources, facts);
  readStoryboards(ctx, files, facts);
  return facts;
}

// ---------------------------------------------------------------- resources
function readAssets(ctx, files, facts) {
  for (const rel of files.filter((f) => /\.colorset\/Contents\.json$/.test(f))) {
    const name = rel.match(/([^/]+)\.colorset\//)[1];
    let doc;
    try {
      doc = JSON.parse(ctx.read(rel) ?? '');
    } catch {
      facts.note(`${rel} is not valid JSON, so the color "${name}" is missing.`);
      continue;
    }
    for (const c of doc.colors ?? []) {
      const p = c.color?.components;
      const theme = c.appearances?.some((a) => a.value === 'dark') ? { theme: 'dark' } : {};
      if (c.appearances?.length && !theme.theme) continue;
      const part = (v) => (/^0x/i.test(v) ? parseInt(v, 16) : /\./.test(v) ? Number(v) * 255 : Number(v));
      const value = p && p.red !== undefined ? rgba(part(p.red), part(p.green), part(p.blue), Number(p.alpha ?? 1)) : p?.white !== undefined ? rgba(part(p.white), part(p.white), part(p.white), Number(p.alpha ?? 1)) : null;
      facts.token('color', `asset.${name}`, value, { file: rel, line: null }, theme);
    }
  }
  facts.image_files = files.filter((f) => /\.imageset\/Contents\.json$/.test(f)).map((f) => f.match(/([^/]+)\.imageset\//)[1]);
}

/** The name Xcode generates for an asset: "brand-primary" -> .brandPrimary */
const assetSymbol = (name) => {
  const s = name.split('/').pop().replace(/[^A-Za-z0-9]+(\w)?/g, (_, ch) => (ch ?? '').toUpperCase());
  return s.replace(/^[A-Z]+(?=[A-Z][a-z]|$)|^[A-Z]/, (x) => x.toLowerCase()).replace(/Color$/, '') || s;
};
const assetColor = (facts, symbol) => facts.tokens.find((t) => t.name.startsWith('asset.') && (assetSymbol(t.name.slice(6)) === symbol || assetSymbol(t.name.slice(6)) === symbol.replace(/Color$/, '')));

function readPlists(ctx, files, facts) {
  for (const rel of files.filter((f) => f.endsWith('Info.plist'))) {
    const list = (ctx.read(rel) ?? '').match(/<key>UIAppFonts<\/key>\s*<array>([\s\S]*?)<\/array>/)?.[1] ?? '';
    for (const m of list.matchAll(/<string>([^<]+)<\/string>/g)) {
      const file = m[1].split('/').pop();
      const [family, weight] = file.replace(/\.\w+$/, '').split('-');
      facts.font(family, 'bundled', { file: rel, line: null }, { files: files.filter((f) => f.endsWith(`/${file}`)), weights: weight ? [weight.toLowerCase()] : [] });
    }
  }
}

function readStoryboards(ctx, files, facts) {
  for (const rel of files.filter((f) => f.endsWith('.storyboard'))) {
    const xml = ctx.read(rel) ?? '';
    const src = new Source(rel, xml, xml);
    const initial = xml.match(/<document\b[^>]*initialViewController="([^"]+)"/)?.[1];
    const scenes = [...xml.matchAll(/<(viewController|tableViewController|collectionViewController|navigationController|tabBarController)\b([^>]*)>([\s\S]*?)<\/\1>/g)].map((m) => ({ id: m[2].match(/\bid="([^"]+)"/)?.[1], name: m[2].match(/\bcustomClass="([^"]+)"/)?.[1] ?? null, body: m[3], index: m.index }));
    const through = (id, depth = 0) => {
      const s = scenes.find((x) => x.id === id);
      // Navigation and tab controllers are containers: follow them to the screen they show.
      return s?.name || depth > 3 ? s?.name ?? null : through(s?.body.match(/<segue\b[^>]*destination="([^"]+)"[^>]*kind="relationship"/)?.[1], depth + 1);
    };
    for (const s of scenes) {
      if (!s.name) continue;
      const type = facts.types.find((t) => t.name === s.name) ?? facts.type({ name: s.name, kind: 'view_controller', ...src.at(s.index) });
      type.screen = { confidence: 'high', evidence: 'storyboard scene' };
      for (const m of s.body.matchAll(/<segue\b([^>]*)>/g)) {
        const kind = m[1].match(/\bkind="(\w+)"/)?.[1];
        const target = through(m[1].match(/\bdestination="([^"]+)"/)?.[1]);
        if (target && kind !== 'unwind') type.opens.push({ how: /present|popover/i.test(kind ?? '') ? 'sheet' : 'push', targets: [target], line: src.at(s.index).line });
      }
      for (const m of s.body.matchAll(/\b(?:text|title|placeholder)="([^"]+)"/g)) addTo(type.texts, m[1], 40);
    }
    const first = initial ? through(initial) : null;
    if (first) facts.start.push({ targets: [first], ...src.at(0) });
  }
}

// ---------------------------------------------------------------- code
function describeFile(src) {
  src.types = [];
  src.each(/\b(class|struct|enum|extension|actor)\s+([A-Z][\w.]*)([^{;]*)\{/, (m, index, open) => src.types.push({ keyword: m[1], name: m[2], header: m[3], index, ...src.span(open) }));
  const around = (i) => src.types.filter((t) => i >= t.start && i < t.end).sort((a, b) => a.start - b.start);
  src.ownerAt = (i) => around(i)[0]?.name ?? null;
  src.nameAt = (i) => {
    const m = src.code.slice(Math.max(0, i - 160), i).match(/(?:^|[\s;{}])((?:(?:public|internal|private|fileprivate|static|class|lazy)\s+)*)(?:let|var)\s+(\w+)(?:\s*:\s*[\w.]+)?\s*(?:=|\{\s*(?:return\s+)?)\s*$/);
    if (!m || /private/.test(m[1])) return null;
    const type = around(i).at(-1);
    // Only static members (or file constants) are shared values.
    if (type ? !/static|class/.test(m[1]) : false) return null;
    return type ? `${type.name}.${m[2]}` : m[2];
  };
  return src;
}

/** 0.5, 30/255 or 30 / 255.0 */
function channel(expr) {
  const m = String(expr ?? '').replace(/\s/g, '').match(/^(\d*\.?\d+)(?:\/(\d*\.?\d+))?$/);
  return m ? (m[2] ? Number(m[1]) / Number(m[2]) : Number(m[1])) : null;
}

function parseColorCall(src, open) {
  const range = src.span(open);
  const args = src.args(range);
  const by = src.named(range);
  if (by.red && by.green && by.blue) {
    const [r, g, b] = [by.red, by.green, by.blue].map((a) => channel(a.text));
    const alpha = by.opacity ?? by.alpha;
    return [r, g, b].includes(null) ? { value: null, label: src.raw.slice(range.start - 6, range.end + 1) } : { value: rgba(r * 255, g * 255, b * 255, alpha ? channel(alpha.text) ?? 1 : 1) };
  }
  const hex = by.hex ?? by.hexString ?? by.rgb;
  if (hex) return { value: fromWebHex(unquote(hex.text) ?? hex.text) };
  const asset = unquote((by.named ?? args.find((a) => !a.name))?.text);
  if (asset !== null) return { asset };
  // Color(.brandPrimary) and UIColor(resource: .brandPrimary) use the symbol Xcode generates
  const symbol = (by.resource ?? args.find((a) => !a.name))?.text.match(/^\.(\w+)$/)?.[1];
  return symbol && args.length === 1 ? { symbol } : null;
}

/** .system(size: 16, weight: .bold), .custom("Cairo", size: 16), UIFont(name:size:) */
function parseFont(src, open, how) {
  const range = src.span(open);
  const a = src.named(range);
  const out = {};
  if (how === 'custom' || how === 'UIFont') out.font = unquote((a.name ?? src.args(range).find((x) => !x.name))?.text) ?? undefined;
  const size = a.size ?? a.ofSize;
  if (size) out.size = numberOf(size.text) ?? size.text;
  // .system(.title2, design: .rounded, weight: .bold) follows the reader's text size
  const style = src.args(range).find((x) => !x.name)?.text.match(/^\.(\w+)$/)?.[1] ?? a.style?.text.match(/^\.(\w+)$/)?.[1];
  if (out.size === undefined && style) out.size = style;
  if (a.weight) out.weight = a.weight.text.replace(/^\.|^Font\.Weight\.|^UIFont\.Weight\./, '');
  if (how === 'boldSystemFont') out.weight = 'bold';
  return out;
}

function collectStyle(src, facts) {
  src.each(/(?<![\w.])(?:Color|UIColor)\s*\(/, (m, index, open) => {
    const c = parseColorCall(src, open);
    if (c?.symbol) {
      const t = assetColor(facts, c.symbol);
      if (!t) return;
      c.asset = t.name.slice(6);
    }
    if (!c) return;
    const at = src.at(index);
    const name = src.nameAt(index);
    if (c.asset !== undefined) {
      const token = `asset.${c.asset}`;
      const target = facts.tokens.find((t) => t.name === token);
      facts.use('color', { token }, src.ownerAt(index), at);
      if (name) facts.token('color', name, target?.value ?? null, at, { reference: token });
    } else if (name) facts.token('color', name, c.value, at, c.label ? { label: c.label } : {});
    else facts.use('color', { value: c.value ?? c.label, ...(c.label ? { label: c.label } : {}) }, src.ownerAt(index), at);
  });
  const system = (name, index) => {
    if (/^(clear|primary|secondary|accentColor)$/.test(name)) return;
    const label = `Color.${name}`;
    const alias = src.nameAt(index);
    if (alias) facts.token('color', alias, null, src.at(index), { label });
    else facts.use('color', { value: label, label }, src.ownerAt(index), src.at(index));
  };
  src.each(new RegExp(`(?<![\\w.])Color\\.(${SYSTEM_COLORS})\\b`), (m, index) => system(m[1], index));
  src.each(new RegExp(`\\.(?:${COLOR_MODIFIERS})\\s*\\(\\s*\\.(${SYSTEM_COLORS})\\b`), (m, index) => system(m[1], index));

  src.each(/(?:(?<![\w.])Font)?\.(system|custom)\s*\(|(?<![\w.])(UIFont)\s*\(|\bUIFont\.(systemFont|boldSystemFont)\s*\(/, (m, index, open) => {
    const details = parseFont(src, open, m[1] ?? m[2] ?? m[3]);
    if (details.size === undefined && !details.font) return;
    const at = src.at(index);
    facts.font(details.font, 'text_style', at);
    const name = src.nameAt(index);
    if (name) facts.token('text_style', name, null, at, { details });
    else facts.use('text_style', { value: describeStyle(details), details }, src.ownerAt(index), at);
  });
  src.each(new RegExp(`\\.font\\s*\\(\\s*\\.(${TEXT_STYLES})\\b`), (m, index) => facts.use('text_style', { token: `system.${m[1]}` }, src.ownerAt(index), src.at(index)));

  const number = (kind) => (m, index) => {
    if (Number(m[1])) facts.use(kind, { value: Number(m[1]) }, src.ownerAt(index), src.at(index));
  };
  src.each(/\.padding\s*\(\s*(?:(?:\.\w+|\[[^\]]*\])\s*,\s*)?(\d+(?:\.\d+)?)/, number('spacing'));
  src.each(/\bspacing\s*:\s*(\d+(?:\.\d+)?)/, number('spacing'));
  src.each(/\bcornerRadius\s*(?:\(|:|=)\s*(\d+(?:\.\d+)?)/, number('radius'));
  src.each(/\.shadow\s*\(/, (m, index, open) => {
    const a = src.named(src.span(open));
    if (a.radius) facts.use('shadow', { value: [`blur ${a.radius.text}`, a.x || a.y ? `offset ${a.x?.text ?? 0}, ${a.y?.text ?? 0}` : null].filter(Boolean).join(', ') }, src.ownerAt(index), src.at(index));
  });
  src.each(/\bstatic\s+let\s+(\w+)(?:\s*:\s*\w+)?\s*=\s*(\d+(?:\.\d+)?)(?![\w.])/, (m, index) => {
    const name = src.nameAt(index + m[0].lastIndexOf(m[2]));
    const kind = name ? dimensionKind(m[1], name) : null;
    if (kind) facts.token(kind, name, Number(m[2]), src.at(index));
  });
  // Image(.logo) uses the symbol Xcode generates for an image set
  src.each(/\b(?:Image|UIImage)\s*\(\s*(?:resource\s*:\s*)?\.(\w+)\s*\)/, (m, index) => {
    const name = facts.image_files.find((f) => assetSymbol(f) === m[1]);
    if (name) facts.images.push({ name, owner: src.ownerAt(index), ...src.at(index) });
  });
  for (const m of src.raw.matchAll(/\b(?:Image|UIImage)\s*\(\s*(?:(systemName|named|decorative)\s*:\s*)?"([^"\\\n]+)"/g)) {
    if (m[1] === 'systemName') facts.icons.push({ name: m[2], owner: src.ownerAt(m.index), ...src.at(m.index) });
    else facts.images.push({ name: m[2], owner: src.ownerAt(m.index), ...src.at(m.index) });
  }
}

function linkNamedValues(sources, facts) {
  const named = new Map(facts.tokens.filter((t) => !t.name.startsWith('asset.')).map((t) => [t.name, t]));
  for (const src of sources) {
    const use = (t, index) => {
      const at = src.at(index);
      if (!(at.file === t.file && at.line === t.line)) facts.use(t.kind, { token: t.name }, src.ownerAt(index), at);
    };
    src.each(/(?<![\w.])([A-Za-z_]\w*)(?:\.(\w+))?/, (m, index) => {
      const t = (m[2] && named.get(`${m[1]}.${m[2]}`)) || named.get(m[1]);
      if (t) use(t, index);
    });
    // Short form for values added to Color and Font: .foregroundColor(.brand), .font(.heading)
    src.each(new RegExp(`\\.(?:${COLOR_MODIFIERS}|font)\\s*\\(\\s*\\.(\\w+)`), (m, index) => {
      const t = ['Color', 'ShapeStyle', 'Font', 'UIColor'].map((x) => named.get(`${x}.${m[1]}`)).find(Boolean) ?? assetColor(facts, m[1]);
      if (t) use(t, index);
    });
    src.each(/(?<![\w.])Color\.(\w+)/, (m, index) => {
      const t = named.has(`Color.${m[1]}`) ? null : assetColor(facts, m[1]);
      if (t) use(t, index);
    });
  }
}

function collectTypes(src, facts) {
  for (const t of src.types) {
    const parents = t.header.replace(/^\s*(?:<[^>]*>)?\s*:/, '').split(',').map((s) => s.trim().split(/[<\s]/)[0]);
    const view = t.keyword === 'struct' && parents.includes('View');
    const controller = t.keyword === 'class' && (parents.some((p) => /ViewController$/.test(p)) || /ViewController$/.test(t.name));
    if (t.keyword === 'struct' && parents.includes('App')) {
      src.each(/\bWindowGroup\s*(?:\([^)]*\)\s*)?\{/, (m, index, open) => facts.start.push({ targets: constructed(src, src.span(open)), ...src.at(index) }), t);
      continue;
    }
    const extended = t.keyword === 'extension' ? facts.types.find((x) => x.name === t.name) : null;
    if (!view && !controller && !extended) continue;
    const type = extended ?? facts.type({ name: t.name, kind: view ? 'view' : 'view_controller', ...src.at(t.index) });
    const body = src.code.slice(t.start, t.end);
    if (controller) type.screen = { confidence: 'high', evidence: 'view controller' };
    else if (/(Screen|Page)$/.test(t.name)) type.screen = { confidence: 'high', evidence: 'view name' };
    else if (view && !type.screen && /\.navigation(?:Bar)?Title\s*\(|\bNavigation(?:View|Stack)\b/.test(body)) type.screen = { confidence: 'medium', evidence: 'has a navigation title' };
    for (const name of constructed(src, t)) addTo(type.calls, name);
    for (const m of body.matchAll(/(?<![\w.])([A-Z]\w*)\s*[({]/g)) if (ELEMENTS.has(m[1])) addTo(type.elements, m[1]);

    const open = (how, targets, index) => targets.length && type.opens.push({ how, targets, line: src.at(index).line });
    // The call's arguments plus its trailing closure: NavigationLink("Open") { DetailsView() }
    const reach = (openIndex) => {
      const first = src.span(openIndex);
      const closure = src.code[openIndex] === '(' ? src.code.slice(first.end + 1).match(/^\s*\{/) : null;
      return closure ? { start: first.start, end: src.span(first.end + closure[0].length).end } : first;
    };
    src.each(/(?<![\w.])NavigationLink\s*[({]/, (m, index, o) => {
      const named = src.code[o] === '(' ? src.named(src.span(o)) : {};
      // NavigationLink(value:) { label }: the closure is the label. The value names the screen (collectValueLinks).
      if (named.value) return;
      const destination = named.destination ?? null;
      open('push', constructed(src, destination ?? (src.code[o] === '{' ? src.span(o) : reach(o))), index);
    }, t);
    src.each(/\.(navigationDestination|sheet|fullScreenCover|popover)\s*\(/, (m, index, o) => {
      // navigationDestination(for:) declares what a value opens; it opens nothing by itself.
      if (m[1] === 'navigationDestination' && src.named(src.span(o)).for) return;
      open(m[1] === 'navigationDestination' ? 'push' : 'sheet', constructed(src, reach(o)), index);
    }, t);
    src.each(/\.?\b(pushViewController|present|show|setViewControllers)\s*\(/, (m, index, o) => {
      const first = src.args(src.span(o))[0];
      if (!first) return;
      let targets = constructed(src, first);
      const variable = first.text.match(/^\w+$/)?.[0];
      if (!targets.length && variable) targets = [...src.code.slice(t.start, index).matchAll(new RegExp(`\\blet\\s+${variable}\\s*=\\s*([A-Z]\\w*)\\s*\\(`, 'g'))].slice(-1).map((x) => x[1]);
      if (targets.length) open(m[1] === 'present' ? 'sheet' : 'push', targets, index);
      else if (m[1] === 'pushViewController') type.opens.push({ how: 'push', unresolved: first.text.slice(0, 80), line: src.at(index).line });
    }, t);
    for (const m of src.raw.slice(t.start, t.end).matchAll(/(?:\b(?:Text|Button|Label|TextField|SecureField|Toggle|Section|navigationTitle|navigationBarTitle)\s*\(\s*|\b(?:title|placeholder|text)\s*[:=]\s*)"((?:[^"\\\n]|\\.)+)"/g)) addTo(type.texts, m[1], 40);
  }
}

// ---------------------------------------------------------------- value-based navigation
/** Enum cases and types that navigation values use: { cases: Map(case -> [enum names]) } */
function routeTypes(sources) {
  const cases = new Map();
  for (const src of sources) {
    for (const t of src.types.filter((x) => x.keyword === 'enum')) {
      for (const m of src.code.slice(t.start, t.end).matchAll(/\bcase\s+([a-z]\w*(?:\s*\([^)]*\))?(?:\s*,\s*[a-z]\w*(?:\s*\([^)]*\))?)*)\s*(?:\n|;|$|\})/g)) {
        for (const name of m[1].replace(/\([^)]*\)/g, '').split(',')) cases.set(name.trim(), [...(cases.get(name.trim()) ?? []), t.name]);
      }
    }
  }
  return cases;
}

const closureAfter = (src, open) => {
  const first = src.span(open);
  const brace = src.code.slice(first.end + 1).match(/^\s*\{/);
  return brace ? src.span(first.end + brace[0].length) : null;
};

/** `case .order(let id): OrderDetailView(id: id)` inside a closure -> [{ name, range }] */
function switchCases(src, range) {
  const out = [];
  src.each(/(?<![\w.])case\s+(?:let\s+)?((?:[\w.]*\.\w+(?:\s*\([^)]*\))?\s*,?\s*)+)\s*:/, (m, index) => {
    const start = index + m[0].length;
    out.at(-1) && (out.at(-1).range.end = Math.min(out.at(-1).range.end, index));
    out.push({ names: [...m[1].replace(/\([^)]*\)/g, '').matchAll(/\.(\w+)/g)].map((x) => x[1]), index, range: { start, end: range.end } });
  }, range);
  return out;
}

/** navigationDestination(for: Route.self) { route in switch route { ... } } declares routes. */
function collectDestinations(src, facts) {
  const declare = (type, range) => {
    const cases = switchCases(src, range);
    for (const c of cases) {
      const targets = constructed(src, c.range);
      if (targets.length) for (const name of c.names) facts.routes.push({ route: `${type}.${name}`, targets, ...src.at(c.index) });
    }
    if (!cases.length) {
      const targets = constructed(src, range);
      if (targets.length) facts.routes.push({ route: type, targets, ...src.at(range.start) });
    }
    // The host shows these screens through values; it does not contain them.
    const host = facts.types.find((t) => t.name === src.ownerAt(range.start));
    const shown = constructed(src, range);
    if (host) host.calls = host.calls.filter((c) => !shown.includes(c));
  };
  src.each(/\.navigationDestination\s*\(/, (m, index, open) => {
    const type = src.named(src.span(open)).for?.text.match(/([\w.]+)\.self$/)?.[1].split('.').pop();
    const range = type && closureAfter(src, open);
    if (!range) return;
    // { $0.view } or { route in view(for: route) }: the switch is in a function or in the route type.
    declare(type, range);
  });
  // A coordinator or the route itself builds the view: func view(for route: Route) -> some View { switch route ... }
  src.each(/\bfunc\s+\w+\s*\((?:\w+\s+)?\w+\s*:\s*([A-Z]\w*)\s*\)\s*->\s*some\s+View\s*\{/, (m, index, open) => switchCases(src, src.span(open)).length && declare(m[1], src.span(open)));
  for (const t of src.types.filter((x) => x.keyword === 'enum' || x.keyword === 'extension')) {
    src.each(/\bvar\s+\w+\s*:\s*some\s+View\s*\{/, (m, index, open) => /\bswitch\s+self\b/.test(src.code.slice(open, open + 60)) && declare(t.name, src.span(open)), t);
  }
}

/** NavigationLink(value: Route.order(id)), path.append(.settings), router.open(.settings) -> the declared route. */
function collectValueLinks(src, facts, cases) {
  const routes = new Set(facts.routes.map((r) => r.route));
  const types = new Set([...routes].filter(Boolean).map((r) => r.split('.')[0]));
  if (!types.size) return;
  const routeOf = (text) => {
    const full = text.match(/^([A-Z]\w*)\.(\w+)/);
    if (full && types.has(full[1])) return `${full[1]}.${full[2]}`;
    const short = text.match(/^\.(\w+)/)?.[1];
    const owner = short && (cases.get(short) ?? []).filter((t) => routes.has(`${t}.${short}`));
    if (owner?.length) return `${owner[0]}.${short}`;
    const made = text.match(/^([A-Z]\w*)\s*\(/)?.[1];
    if (made && routes.has(made)) return made;
    // NavigationLink(value: order) for navigationDestination(for: Order.self)
    const variable = text.match(/^(?:\w+\.)*([a-z]\w*)$/)?.[1];
    return variable ? [...routes].find((r) => r && r.toLowerCase() === variable.toLowerCase()) ?? null : null;
  };
  const link = (text, index, sure) => {
    const type = facts.types.find((t) => t.name === src.ownerAt(index));
    if (!type) return;
    const route = routeOf(text);
    if (route) type.opens.push({ how: 'push', route, line: src.at(index).line });
    else if (sure) type.opens.push({ how: 'push', unresolved: text.slice(0, 80), line: src.at(index).line });
  };
  src.each(/(?<![\w.])NavigationLink\s*\(/, (m, index, open) => {
    const value = src.named(src.span(open)).value;
    if (value) link(value.text, index, true);
  });
  src.each(/\.\s*(append|push|open|navigate|go|goTo|show|route|present)\s*\(/, (m, index, open) => {
    const first = src.args(src.span(open))[0];
    if (first) link(first.text, index, false);
  });
}

/** Each Tab (and each view with .tabItem) shows a screen. */
function collectTabs(sources, facts) {
  const screen = (src, range) => {
    const first = constructed(src, range).map((n) => facts.types.find((t) => t.name === n)).find(Boolean);
    if (first && !first.screen) first.screen = { confidence: 'high', evidence: 'tab' };
  };
  for (const src of sources) {
    src.each(/(?<![\w.])Tab\s*(?=[({])/, (m, index) => {
      const open = index + m[0].length;
      const range = src.code[open] === '{' ? src.span(open) : closureAfter(src, open);
      if (range) screen(src, range);
    });
    src.each(/(?<![\w.])([A-Z]\w*)\s*\([^()]*\)\s*(?:\.\w+\s*\([^()]*\)\s*)*\.tabItem\b/, (m, index) => screen(src, { start: index, end: index + m[0].length }));
  }
}
