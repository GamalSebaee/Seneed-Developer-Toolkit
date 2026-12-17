#!/usr/bin/env node
// Scores a saved review against the known findings of the same change: found, missed, extra, tokens and time.
// The lists and reports belong to real projects, so this script refuses to write them where git could publish them.
//
//   node tests/evaluation/score-review.mjs init <report.json> [--name pr-242]     makes the list, for you to mark
//   node tests/evaluation/score-review.mjs <report.json> --known pr-242 [--tokens 130000] [--minutes 9] [--json]
//   ... --same K2=FIND-004      these two are the same problem (saved in the list)
//   ... --different K2=FIND-004 they are not
//
// Marks: "real", "not_important", "wrong", or null while nobody has decided.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const KNOWN_DIR = path.join(REPO_ROOT, 'tests/evaluation/results/known');
export const MARKS = ['real', 'not_important', 'wrong', null];

const NEAR = 10;
const SAME_TOPIC = 0.3;
const MAYBE_TOPIC = 0.15;
const STOP = new Set('a an and are as at be been but by can could do does for from has have if in into is it its may more no not of on one only or so some than that the their them then there this to too until when where which while will with without'.split(' '));

/** The words that say what a finding is about. Names such as AsyncStream also count as "async" and "stream". */
function topic(f) {
  const words = [f.title, f.problem ?? f.description].join(' ').replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().match(/[a-z][a-z\d]{2,}/g) ?? [];
  return new Set(words.filter((w) => !STOP.has(w)).map((w) => w.replace(/(ings?|ed|es|s)$/, '')).filter((w) => w.length > 2));
}

/** Share of the shorter text's words that the other one has too: descriptions differ a lot in length. */
function likeness(a, b) {
  const [x, y] = [topic(a), topic(b)];
  const smaller = Math.min(x.size, y.size);
  return smaller ? [...x].filter((w) => y.has(w)).length / smaller : 0;
}

/** Lines between two places. Null when one of them has no line. */
function distance(a, b) {
  if (a.line == null || b.line == null) return null;
  return Math.max(0, a.line - (b.end_line ?? b.line), b.line - (a.end_line ?? a.line));
}

/** 'same', 'unclear' or null, with a number to pick the best of several. */
function compare(known, found) {
  if ((known.file ?? null) !== (found.file ?? null)) return null;
  const like = likeness(known, found);
  const gap = distance(known, found);
  const near = gap !== null && gap <= NEAR;
  const score = like + (near ? 1 - gap / (NEAR * 2) : 0);
  if (near && like >= SAME_TOPIC) return { verdict: 'same', score };
  return near || like >= (gap === null ? MAYBE_TOPIC : SAME_TOPIC) ? { verdict: 'unclear', score } : null;
}

/** A decision names the text of the finding, because FIND numbers are used again in every review. */
const decided = (k, f) => (k.decisions ?? []).find((d) => d.file === (f.file ?? null) && d.title === f.title)?.same;

/**
 * known: { findings: [{ id, file, line, end_line, title, problem, mark, decisions }] }, report: a review report.
 * Every known finding gets at most one finding of the report. Only a decision of a person can give one to two of them.
 */
export function scoreReview(known, report) {
  const pairs = [];
  const unclear = [];
  const matched = new Map();
  const used = new Set();
  for (const k of known.findings) {
    for (const f of report.findings) {
      const said = decided(k, f);
      if (said === true && !matched.has(k.id)) {
        matched.set(k.id, f);
        used.add(f.id);
      } else if (said === undefined) {
        const c = compare(k, f);
        if (c) pairs.push({ k, f, ...c });
      }
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  for (const { k, f, verdict } of pairs) {
    if (verdict !== 'same' || matched.has(k.id) || used.has(f.id)) continue;
    matched.set(k.id, f);
    used.add(f.id);
  }
  for (const { k, f, score } of pairs) if (!matched.has(k.id) && !used.has(f.id)) unclear.push({ known: k.id, finding: f.id, known_title: k.title, title: f.title, file: f.file, known_line: k.line ?? null, line: f.line ?? null, likeness: +score.toFixed(2) });

  const row = (k) => ({ id: k.id, mark: k.mark ?? null, title: k.title, file: k.file, line: k.line ?? null, finding: matched.get(k.id)?.id ?? null });
  const of = (mark) => known.findings.filter((k) => (k.mark ?? null) === mark);
  const marked = known.findings.some((k) => k.mark);
  // Before anybody marks them, all known findings count. The result says so.
  const counted = marked ? of('real') : known.findings;
  const found = counted.filter((k) => matched.has(k.id));
  return {
    review_id: report.review_id,
    marked,
    unmarked: of(null).length,
    expected: counted.length,
    found: found.map(row),
    missed: counted.filter((k) => !matched.has(k.id)).map(row),
    recall: counted.length ? +(found.length / counted.length).toFixed(3) : null,
    wrong_again: of('wrong').filter((k) => matched.has(k.id)).map(row),
    not_important: of('not_important').filter((k) => matched.has(k.id)).map(row),
    extra: report.findings.filter((f) => !used.has(f.id)).map((f) => ({ id: f.id, severity: f.severity, source: f.source, title: f.title, file: f.file, line: f.line ?? null })),
    unclear,
  };
}

/** The list for people to mark, made from a report. */
export function knownFrom(report, name) {
  return {
    name,
    from: report.review_id,
    how_to: 'Set "mark" of each finding to "real", "not_important" or "wrong". Add problems that the review missed by hand, with a new id.',
    findings: report.findings.map((f, i) => ({ id: `K${i + 1}`, mark: null, title: f.title, file: f.file ?? null, line: f.line ?? null, end_line: f.end_line ?? null, severity: f.severity, problem: f.description ?? '' })),
  };
}

/** Throws when git could commit this file: known findings describe code that is not public. */
export function assertPrivate(file) {
  const dir = path.dirname(path.resolve(file));
  let at = dir;
  while (!fs.existsSync(at)) at = path.dirname(at);
  const git = (...args) => {
    try {
      return execFileSync('git', args, { cwd: at, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return null;
    }
  };
  if (git('rev-parse', '--show-toplevel') !== null && git('check-ignore', '--', path.resolve(file)) === null) throw new Error(`${file} is in a git repository that does not ignore it, so it could be published. Use the default folder, tests/evaluation/results/known.`);
}

function readJson(file, what) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${what} could not be read: ${file} (${e.message})`);
  }
}
function readReport(file) {
  if (!file) throw new Error('Name the .json file of a review report.');
  const report = readJson(file, 'The report');
  if (!Array.isArray(report.findings)) throw new Error(`${file} is not a review report: use the .json file, not the report for people.`);
  return report;
}
const save = (file, data) => {
  assertPrivate(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
};
const listFile = (name) => (/[\\/]|\.json$/.test(name) ? path.resolve(name) : path.join(KNOWN_DIR, `${name}.json`));

function number(value, name) {
  if (value === undefined) return null;
  const n = Number(String(value).replace(/[,_]/g, ''));
  if (!(n >= 0)) throw new Error(`--${name} needs a number.`);
  return n;
}

/** Saves what a person decided about unclear matches. */
function decide(known, report, answers) {
  for (const { same, value } of answers) {
    const [id, finding] = String(value).split('=');
    const k = known.findings.find((x) => x.id === id);
    const f = report.findings.find((x) => x.id === finding);
    if (!k || !f) throw new Error(`"${value}" does not name a known finding and a finding of this report, such as K2=FIND-004.`);
    k.decisions = [...(k.decisions ?? []).filter((d) => d.title !== f.title || d.file !== (f.file ?? null)), { file: f.file ?? null, title: f.title, same }];
  }
}

function text(s) {
  const place = (x) => `${x.file ?? '(project)'}${x.line ? `:${x.line}` : ''}`;
  const out = [`${s.review_id}: found ${s.found.length} of ${s.expected}${s.recall === null ? '' : ` (${Math.round(s.recall * 100)}%)`}, missed ${s.missed.length}, extra ${s.extra.length}, unclear ${s.unclear.length}`];
  out.push(`Tokens: ${s.tokens?.toLocaleString('en-US') ?? 'not given (--tokens)'} | Minutes: ${s.minutes ?? 'not given (--minutes)'}`);
  if (!s.marked) out.push('Nothing is marked yet, so every known finding counts as real.');
  else if (s.unmarked) out.push(`${s.unmarked} known finding(s) have no mark and are not counted.`);
  const part = (title, rows, line) => rows.length && out.push('', title, ...rows.map((x) => `  ${line(x)}`));
  part('Found', s.found, (x) => `${x.id} = ${x.finding}  ${x.title}`);
  part('Missed', s.missed, (x) => `${x.id}  ${x.title}  (${place(x)})`);
  part('Reported again, although marked wrong', s.wrong_again, (x) => `${x.id} = ${x.finding}  ${x.title}`);
  part('Reported again, marked not important', s.not_important, (x) => `${x.id} = ${x.finding}  ${x.title}`);
  part('Extra: not in the list. Real ones belong in it', s.extra, (x) => `${x.id}  ${x.severity}, ${x.source}  ${x.title}  (${place(x)})`);
  part('Unclear: decide with --same or --different', s.unclear, (x) => `${x.known}=${x.finding}  "${x.known_title}" (line ${x.known_line ?? '?'})  and  "${x.title}" (line ${x.line ?? '?'}) in ${x.file ?? '(project)'}`);
  return out.join('\n');
}

function main(argv) {
  const rest = [];
  const o = { answers: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json' || a === '--force') o[a.slice(2)] = true;
    else if (a === '--same' || a === '--different') o.answers.push({ same: a === '--same', value: argv[++i] });
    else if (['--known', '--name', '--tokens', '--minutes'].includes(a)) o[a.slice(2)] = argv[++i];
    else if (a.startsWith('--')) throw new Error(`Unknown option ${a}.`);
    else rest.push(a);
  }
  if (rest[0] === 'init') {
    const report = readReport(rest[1]);
    const name = o.name ?? report.review_id.split('.')[0];
    const file = listFile(name);
    if (fs.existsSync(file) && !o.force) throw new Error(`${file} exists and may have your marks. Use another --name, or --force to replace it.`);
    save(file, knownFrom(report, path.basename(name, '.json')));
    console.log(`${report.findings.length} finding(s) written to ${file}\nNow set "mark" of each one to "real", "not_important" or "wrong".`);
    return;
  }
  const report = readReport(rest[0]);
  if (!o.known) throw new Error('Name the list of known findings: --known pr-242');
  const file = listFile(o.known);
  const known = readJson(file, 'The list of known findings');
  const bad = known.findings.find((k) => !MARKS.includes(k.mark ?? null));
  if (bad) throw new Error(`${bad.id}: the mark "${bad.mark}" is not one of real, not_important, wrong.`);
  if (o.answers.length) {
    decide(known, report, o.answers);
    save(file, known);
  }
  const result = { ...scoreReview(known, report), tokens: number(o.tokens, 'tokens') ?? report.ai_review?.actual_tokens ?? null, minutes: number(o.minutes, 'minutes') };
  console.log(o.json ? JSON.stringify(result, null, 2) : text(result));
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
