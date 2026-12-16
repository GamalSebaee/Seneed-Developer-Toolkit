// Check boxes that survive a new run. Each box ends with a hidden marker, seneed:<key>#<hash>#<kind>: the key says
// which point it is, and the hash changes when the point itself changes.
import { createHash } from 'node:crypto';

const MARK = /^\s*- \[([ xX])\] (.*?) ?<!-- seneed:([\w.:/-]+)#(\w*)#([\w-]*) -->\s*$/;
const BOX = /^(\s*- \[)[xX](\])/gm;

export const hashOf = (...parts) => createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 8);
const keyOf = (key) => String(key).replace(/[^\w.:/-]+/g, '_').replace(/-{2,}/g, '-');

/** One check box. `text` must be a single line. */
export const box = ({ key, hash = '', kind = '', checked = false, text }) => `- [${checked ? 'x' : ' '}] ${text} <!-- seneed:${keyOf(key)}#${hash}#${kind} -->`;

/** Every marked box of a document: key -> { checked, hash, kind, text } */
export function readBoxes(markdown) {
  const out = new Map();
  for (const line of String(markdown ?? '').split(/\r?\n/)) {
    const m = line.match(MARK);
    if (m) out.set(m[3], { checked: m[1] !== ' ', text: m[2], hash: m[4], kind: m[5] });
  }
  return { get: (key) => out.get(keyOf(key)), has: (key) => out.has(keyOf(key)), entries: () => [...out.entries()], size: out.size };
}

/** The document as Seneed wrote it: ticking a box is not an edit. */
export const untick = (markdown) => String(markdown).replace(BOX, '$1 $2');
