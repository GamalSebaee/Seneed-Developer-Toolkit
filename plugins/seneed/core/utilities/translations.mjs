// Translation files: ARB (Flutter), strings.xml (Android), .strings and .xcstrings (Apple).
// Groups the files of one set of texts and lists what each language is missing.

const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** [{ kind, source, files: [{ path, language }] }]; `source` is the file of the main language. */
export function translationGroups(files) {
  const groups = new Map();
  const add = (key, kind, entry) => {
    if (!groups.has(key)) groups.set(key, { kind, files: [] });
    groups.get(key).files.push(entry);
  };
  for (const p of files) {
    let m = p.match(/(?:^|\/)(?:(.+?)_)?([a-z]{2,3}(?:_[A-Z][a-z]{3})?(?:_[A-Z]{2})?)\.arb$/);
    if (m) add(`arb:${dirOf(p)}/${m[1] ?? ''}`, 'arb', { path: p, language: m[2] });
    m = p.match(/^(.*\/(?:res|composeResources)\/values)(?:-([a-z]{2,3}(?:-r[A-Z]{2})?|b\+[\w+]+))?\/([^/]*strings?[^/]*\.xml)$/);
    if (m) add(`xml:${m[1]}/${m[3]}`, 'xml', { path: p, language: m[2] ?? null });
    m = p.match(/^(.*?)([^/]+)\.lproj\/([^/]+\.strings)$/);
    if (m && m[3] !== 'InfoPlist.strings') add(`strings:${m[1]}${m[3]}`, 'strings', { path: p, language: m[2] });
    if (p.endsWith('.xcstrings')) add(`xcstrings:${p}`, 'xcstrings', { path: p, language: null });
  }
  return [...groups.values()].filter((g) => g.kind === 'xcstrings' || g.files.length > 1).map((g) => {
    const main = g.kind === 'xml' ? g.files.find((f) => !f.language) : g.files.find((f) => f.language === 'Base') ?? g.files.find((f) => /^en/.test(f.language ?? '')) ?? g.files[0];
    return { ...g, source: main?.path ?? null };
  }).filter((g) => g.source);
}

function keysOf(kind, text) {
  if (text == null) return null;
  if (kind === 'arb') {
    try {
      return Object.keys(JSON.parse(text)).filter((k) => !k.startsWith('@'));
    } catch {
      return null;
    }
  }
  if (kind === 'xml') return [...text.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(?:string|plurals|string-array)\s+([^>]*)>/g)].filter((m) => !/translatable\s*=\s*"false"/.test(m[1])).map((m) => m[1].match(/\bname\s*=\s*"([^"]+)"/)?.[1]).filter(Boolean);
  return [...text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/^\s*"((?:[^"\\]|\\.)+)"\s*=/gm)].map((m) => m[1]);
}

/** [{ language, file, source, keys (missing), total }] */
export function translationGaps(group, read) {
  if (group.kind === 'xcstrings') {
    let doc;
    try {
      doc = JSON.parse(read(group.source));
    } catch {
      return [];
    }
    const texts = Object.entries(doc?.strings ?? {}).filter(([k, v]) => k.trim() && v.shouldTranslate !== false);
    const languages = [...new Set(texts.flatMap(([, v]) => Object.keys(v.localizations ?? {})))].filter((l) => l !== doc.sourceLanguage);
    return languages.map((language) => ({ language, file: group.source, source: group.source, total: texts.length, keys: texts.filter(([, v]) => !v.localizations?.[language] || v.localizations[language].stringUnit?.state === 'new').map(([k]) => k) })).filter((g) => g.keys.length);
  }
  const main = keysOf(group.kind, read(group.source));
  if (!main?.length) return [];
  return group.files.filter((f) => f.path !== group.source && f.language !== 'Base').flatMap((f) => {
    const own = keysOf(group.kind, read(f.path));
    if (!own) return [];
    // en-rGB or pt_BR may hold only what differs from en or pt.
    const region = f.language.match(/^([a-z]{2,3})[-_]/)?.[1];
    if (region && (group.files.some((x) => x.language === region) || (group.kind === 'xml' && region === 'en'))) return [];
    const keys = main.filter((k) => !own.includes(k));
    return keys.length ? [{ language: f.language, file: f.path, source: group.source, total: main.length, keys }] : [];
  });
}
