// Generated-section markers. Seneed only ever rewrites content between its own
// markers; everything outside them is manually maintained and preserved.
//
//   <!-- seneed:doc id=developer/setup toolkit=0.2.0 generated=2026-12-14T10:00:00Z -->
//   # Setup
//   <!-- seneed:begin prerequisites hash=1a2b3c4d -->
//   ...generated content...
//   <!-- seneed:end prerequisites -->
//
// `hash` is the hash of the content Seneed wrote. If the content between the
// markers no longer matches it, a developer edited it: the block is preserved
// (reported as a conflict) unless --force is used. Add `locked` to a begin
// marker to keep a block forever.
import { sha256 } from '../../core/utilities/fs.mjs';

const BEGIN = /<!-- seneed:begin ([a-z0-9_-]+)((?: [a-z_]+(?:=[^\s>]+)?)*) -->\r?\n?/g;
const HEADER = /^<!-- seneed:doc ([^>]*)-->\r?\n?/;

export function contentHash(text) {
  return sha256(normalize(text)).slice(0, 12);
}

function normalize(text) {
  return String(text).replace(/\r\n/g, '\n').trim();
}

function attrs(s) {
  const out = {};
  for (const m of s.trim().split(/\s+/).filter(Boolean)) {
    const [k, v] = m.split('=');
    out[k] = v ?? true;
  }
  return out;
}

/** Removes anything that looks like a Seneed marker from untrusted (AI or source) content. */
export function sanitize(content) {
  return String(content).replace(/<!--\s*seneed:[^>]*-->/g, '').trim();
}

export function parseDocument(text) {
  const header = text.match(HEADER);
  const blocks = [];
  BEGIN.lastIndex = 0;
  let m;
  while ((m = BEGIN.exec(text)) !== null) {
    const id = m[1];
    const endTag = `<!-- seneed:end ${id} -->`;
    const contentStart = m.index + m[0].length;
    const endIdx = text.indexOf(endTag, contentStart);
    if (endIdx < 0) continue;
    const a = attrs(m[2] ?? '');
    const content = text.slice(contentStart, endIdx);
    blocks.push({ id, attrs: a, content, start: m.index, end: endIdx + endTag.length, edited: a.hash ? contentHash(content) !== a.hash : false });
    BEGIN.lastIndex = endIdx + endTag.length;
  }
  return { header: header ? attrs(header[1]) : null, blocks, hasMarkers: Boolean(header) || blocks.length > 0 };
}

export function renderBlock(id, content) {
  const c = normalize(sanitize(content));
  return `<!-- seneed:begin ${id} hash=${contentHash(c)} -->\n${c}\n<!-- seneed:end ${id} -->`;
}

export function renderHeader(docId, meta) {
  return `<!-- seneed:doc id=${docId} toolkit=${meta.toolkit} generated=${meta.generated} -->`;
}

/**
 * Builds or merges a document.
 * sections: [{ id, content }] in template order (content null = leave untouched / skip).
 * Returns { text, written: [...ids], preserved: [...ids edited by hand], kept: [...] }.
 */
export function mergeDocument(existing, { docId, title, sections, meta, force = false }) {
  const written = [];
  const preserved = [];
  if (!existing) {
    const parts = [renderHeader(docId, meta), `# ${title}`, ''];
    for (const s of sections) {
      if (s.content == null) continue;
      parts.push(renderBlock(s.id, s.content), '');
      written.push(s.id);
    }
    return { text: parts.join('\n').replace(/\n{3,}/g, '\n\n'), written, preserved, kept: [] };
  }
  const doc = parseDocument(existing);
  let text = existing;
  // Replace existing blocks from the end so offsets stay valid.
  const byId = new Map(sections.map((s) => [s.id, s]));
  for (const b of [...doc.blocks].reverse()) {
    const s = byId.get(b.id);
    if (!s || s.content == null) continue;
    if (b.attrs.locked || (b.edited && !force)) {
      preserved.push(b.id);
      continue;
    }
    text = text.slice(0, b.start) + renderBlock(b.id, s.content) + text.slice(b.end);
    written.push(b.id);
  }
  // Append sections that do not exist yet after the last Seneed block.
  const present = new Set(doc.blocks.map((b) => b.id));
  const missing = sections.filter((s) => !present.has(s.id) && s.content != null);
  if (missing.length) {
    const after = parseDocument(text).blocks.at(-1);
    const insertAt = after ? after.end : text.length;
    const add = missing.map((s) => renderBlock(s.id, s.content)).join('\n\n');
    text = text.slice(0, insertAt) + '\n\n' + add + text.slice(insertAt);
    written.push(...missing.map((s) => s.id));
  }
  // Refresh the header timestamp.
  text = HEADER.test(text) ? text.replace(HEADER, renderHeader(docId, meta) + '\n') : renderHeader(docId, meta) + '\n' + text;
  return { text: text.replace(/\n{3,}/g, '\n\n'), written, preserved, kept: doc.blocks.filter((b) => !byId.has(b.id)).map((b) => b.id) };
}
