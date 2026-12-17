// The coverage list: which changed code files a reviewer really read. A reviewer could write "checked" without looking, so it
// names functions or types that it followed, and the program looks for those names in the file. That is a sign, not a proof.
const MIN_NAME = 3;

/** "Feed.add(_:)", "func add" and "add()" all mean the name "add". */
const nameOf = (s) => String(s ?? '').replace(/[(<].*$/s, '').trim().split(/\s+|\.|::|#/).at(-1);

function isIn(name, source) {
  if (name.length < MIN_NAME || !/^[\p{L}_$][\p{L}\p{N}_$]*$/u.test(name)) return false;
  return new RegExp(`(?<![\\p{L}\\p{N}_$])${name.replace(/\$/g, '\\$')}(?![\\p{L}\\p{N}_$])`, 'u').test(source);
}

/** Notes which files of a planned reviewer have no confirmed entry. `cover` are the files it had to check. */
export function recordCoverage(report, { label, cover }, answers, read) {
  if (!cover?.length) return;
  const named = new Map();
  for (const c of answers ?? []) {
    const file = String(c.file).replace(/\\/g, '/').replace(/^\.\//, '');
    named.set(file, [...(named.get(file) ?? []), ...c.names.map(nameOf)]);
  }
  const missing = cover.filter((p) => {
    const source = named.has(p) ? read(p) ?? '' : '';
    return !(named.get(p) ?? []).some((n) => isIn(n, source));
  });
  const rows = (report.ai_review.coverage ?? []).filter((r) => r.reviewer !== label);
  report.ai_review.coverage = [...rows, { reviewer: label, files: cover.length, missing }];
}

/** For people: what nobody should take as checked. */
export function coverageGaps(report) {
  return (report.ai_review?.coverage ?? [])
    .filter((r) => r.missing.length)
    .map((r) => `${r.reviewer.replace(/^seneed:/, '')} did not show that it checked ${r.missing.length} of ${r.files} changed code files: ${r.missing.slice(0, 8).join(', ')}${r.missing.length > 8 ? ', ...' : ''}. Look at them yourself.`);
}
