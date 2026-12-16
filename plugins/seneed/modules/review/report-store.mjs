// Where review reports are kept: one folder for each pull request, branch or commit, one set of files a day.
//
//   .seneed/reports/reviews/pr-42/REV-20261216-report.md          the first review of that day
//   .seneed/reports/reviews/pr-42/REV-20261216-140530-report.md   a new version, with its time
//
// A review id is "<folder>.<file>", for example pr-42.REV-20261216. Ids without a dot are from before the folders.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { currentBranch, hasHead, repoRoot, revParse } from '../../core/git/git.mjs';
import { KNOWLEDGE_DIR } from '../../core/utilities/toolkit.mjs';

export const REPORT_DIR = `${KNOWLEDGE_DIR}/reports/reviews`;
const ID = /^[\w-]+(\.[\w-]+)?$/;
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const two = (n) => String(n).padStart(2, '0');

const base = (id) => {
  if (!ID.test(id)) throw Object.assign(new Error(`Invalid report id "${id}".`), { code: 'E_ARGS' });
  return `${REPORT_DIR}/${id.replace('.', '/')}`;
};

/** Paths of one review, relative to the project. `human` is the report for people. */
export function reportPaths(id) {
  const b = base(id);
  return { json: `${b}.json`, markdown: `${b}.md`, human: `${b}-report.md` };
}

/** feature/login -> feature-login. A name that cannot be kept readable gets a short code, so two never share a folder. */
function slug(name) {
  const s = String(name).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (s && s.length <= 40 && !/[^\x20-\x7e]/.test(name) && !WINDOWS_DEVICE.test(s)) return s;
  return [s.slice(0, 40).replace(/-+$/, '') || 'branch', createHash('sha1').update(String(name)).digest('hex').slice(0, 6)].join('-');
}

/** The folder of a review: what was reviewed, in a name people recognise. */
export function reportFolder(projectRoot, { scope, details = {} }) {
  if (details.pr) return `pr-${details.pr.number}`;
  if (scope === 'commit') return `commit-${details.commit.slice(0, 7)}`;
  if (scope === 'project') return 'whole-project';
  if (scope === 'file' || scope === 'directory') return `${scope === 'file' ? 'file' : 'folder'}-${slug(details.path)}`;
  if (scope === 'feature') return `app-feature-${slug(details.feature)}`;
  if (details.branch) return slug(details.branch);
  if (details.to && details.to !== 'HEAD') return slug(details.to);
  const g = repoRoot(projectRoot);
  const branch = g ? currentBranch(g) : null;
  if (branch) return slug(branch);
  return g && hasHead(g) ? `commit-${revParse(g, 'HEAD').slice(0, 7)}` : 'other';
}

/** The day and time where the developer is: "today" must mean their day. */
function stamp(now = new Date()) {
  return { day: `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`, time: `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}` };
}

const jsonFiles = (dir) => {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  } catch {
    return [];
  }
};

/** The newest review of this folder from today, or null. */
export function todaysReview(projectRoot, folder) {
  const { day } = stamp();
  const name = jsonFiles(path.join(projectRoot, REPORT_DIR, folder))
    .map((f) => f.slice(0, -5))
    .filter((f) => f === `REV-${day}` || f.startsWith(`REV-${day}-`))
    .sort()
    .at(-1);
  return name ? `${folder}.${name}` : null;
}

/** An id for a new set of files. The first of a day has only the date; the next ones also have the time. */
export function newReviewId(projectRoot, folder) {
  const { day, time } = stamp();
  const free = (id) => !fs.existsSync(path.join(projectRoot, reportPaths(id).json));
  const first = `${folder}.REV-${day}`;
  if (!todaysReview(projectRoot, folder) && free(first)) return first;
  let id = `${first}-${time}`;
  for (let n = 2; !free(id); n++) id = `${first}-${time}-${n}`;
  return id;
}

/**
 * The id that a person means: an id, its path (pr-42/REV-20261216), a folder (pr-42: its newest review), or
 * "latest": the last review that was written. Null when there is none.
 */
export function findReview(projectRoot, name = 'latest') {
  const root = path.join(projectRoot, REPORT_DIR);
  const id = name.replace(/[\\/]/, '.');
  if (id !== 'latest') {
    if (!ID.test(id)) throw Object.assign(new Error(`Invalid report id "${name}".`), { code: 'E_ARGS' });
    if (fs.existsSync(path.join(projectRoot, reportPaths(id).json))) return id;
    if (id.includes('.')) return null;
  }
  const all = [];
  const add = (dir, prefix) => {
    for (const f of jsonFiles(dir)) if (f !== 'latest.json' && ID.test(prefix + f.slice(0, -5))) all.push({ id: prefix + f.slice(0, -5), at: fs.statSync(path.join(dir, f)).mtimeMs });
  };
  if (id === 'latest') {
    add(root, '');
    for (const d of fs.existsSync(root) ? fs.readdirSync(root, { withFileTypes: true }) : []) if (d.isDirectory()) add(path.join(root, d.name), `${d.name}.`);
  } else add(path.join(root, id), `${id}.`);
  return all.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id)).at(-1)?.id ?? null;
}

/** Earlier versions also wrote copies of the last review as latest.*. Removes them when the review itself is there. */
export function removeOldCopies(projectRoot) {
  const root = path.join(projectRoot, REPORT_DIR);
  try {
    const { review_id: id } = JSON.parse(fs.readFileSync(path.join(root, 'latest.json'), 'utf8'));
    if (!fs.existsSync(path.join(projectRoot, reportPaths(id).json))) return;
    for (const f of ['latest.json', 'latest.md', 'latest-report.md']) fs.rmSync(path.join(root, f), { force: true });
  } catch {
    /* no copies, or not ours */
  }
}
