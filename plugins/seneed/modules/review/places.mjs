// Compares the places and titles of findings: is this the same problem, and where is the quoted code now?
export const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Where the quoted code really is: the place nearest to the line the agent gave. Counting lines in a diff goes wrong easily. */
export function locate(lines, evidence, line) {
  const ev = norm(evidence);
  const n = evidence.trim().split(/\r?\n/).length;
  let best = null;
  for (let i = 0; i + n <= lines.length; i++) {
    if (best && Math.abs(i + 1 - line) >= Math.abs(best.line - line)) continue;
    if (norm(lines.slice(i, i + n).join('\n')).includes(ev)) best = { line: i + 1, end_line: i + n };
  }
  return best;
}

/** `gap`: how many lines apart two findings can be and still be at the same place. */
export function overlaps(a, b, gap = 2) {
  if (a.file !== b.file) return false;
  if (a.line == null || b.line == null) return a.line == null && b.line == null && a.category === b.category;
  const a2 = a.end_line ?? a.line;
  const b2 = b.end_line ?? b.line;
  return a.line <= b2 + gap && b.line <= a2 + gap;
}

export function similarTitle(a, b) {
  const wa = new Set(norm(a).toLowerCase().split(' '));
  const wb = new Set(norm(b).toLowerCase().split(' '));
  let common = 0;
  for (const w of wa) if (wb.has(w)) common++;
  return common / Math.max(wa.size, wb.size) >= 0.6;
}
