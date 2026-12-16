// Reports that are kept by day: PREFIX-20261216-report.md, then PREFIX-20261216-140530-report.md for a new version.
// A second report of the same thing on the same day is never overwritten without asking the developer.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const WINDOWS_DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)$/i;
const two = (n) => String(n).padStart(2, '0');
const sha = (s, n) => createHash('sha1').update(String(s)).digest('hex').slice(0, n);

/** The day and time where the developer is: "today" must mean their day. */
export function stamp(now = new Date()) {
  return { day: `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}`, time: `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}` };
}

/** 20261216 -> 2026-12-16, from a name such as REL-20261216-140530 */
export const dayOf = (stem) => String(stem).replace(/^.*?-(\d{4})(\d{2})(\d{2})(?:-.*)?$/, '$1-$2-$3');

/** feature/login -> feature-login. A name that cannot be kept readable gets a short code, so two never share a folder. */
export function slug(name, fallback = 'branch') {
  const s = String(name).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (s && s.length <= 40 && !/[^\x20-\x7e]/.test(name) && !WINDOWS_DEVICE.test(s)) return s;
  return [s.slice(0, 40).replace(/-+$/, '') || fallback, sha(name, 6)].join('-');
}

/** Nobody can answer in a pipeline: there, an earlier report is always kept. */
export const canAsk = (flags) => !flags['fail-on'] && !/^(1|true)$/i.test(process.env.CI ?? '');

/** Stops a command because the developer has to choose. The command line shows the options; nothing was written. */
export class AskDeveloper extends Error {
  constructor(choice) {
    super(choice.message);
    this.name = 'AskDeveloper';
    this.code = 'E_ASK';
    this.choice = { more: 0, notes: [], ...choice };
  }
}

export function existingReportChoice({ message, file, replaceDetail }) {
  return {
    kind: 'existing_report',
    message,
    existing: file,
    options: [
      { label: 'Make a new version', detail: 'Keeps the old report. The new file name also has the time.', flag: 'new-version' },
      { label: 'Replace the report', detail: replaceDetail, flag: 'replace' },
    ],
    more: 0,
    notes: [],
  };
}

/** Earlier reports of one kind in a folder, the newest last, without their suffix. */
export function datedStems(dir, prefix, suffix) {
  const name = new RegExp(`^${prefix}-\\d{8}(?:-\\d{6}(?:-\\d+)?)?$`);
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith(suffix)).map((f) => f.slice(0, -suffix.length)).filter((s) => name.test(s)).sort();
  } catch {
    return [];
  }
}

/**
 * The name for a new report, and the one before it. Throws AskDeveloper when one of today exists and the developer
 * did not say what to do with it. `dir` is absolute, `rel` is how the folder is shown.
 */
export function chooseStem({ dir, rel, prefix, suffix, what, flags = {} }) {
  const stems = datedStems(dir, prefix, suffix);
  const { day, time } = stamp();
  const today = stems.filter((s) => s.startsWith(`${prefix}-${day}`)).at(-1);
  const previous = stems.at(-1) ?? null;
  if (!today) return { stem: `${prefix}-${day}`, previous, replaced: false };
  if (flags.replace) return { stem: today, previous: today, replaced: true };
  if (!flags['new-version'] && canAsk(flags)) {
    throw new AskDeveloper(existingReportChoice({ message: `There is already a report of ${what} from today. Replace it, or keep it and make a new version?`, file: `${rel}/${today}${suffix}`, replaceDetail: `Overwrites ${today}${suffix}. Notes you wrote in it are lost.` }));
  }
  let stem = `${prefix}-${day}-${time}`;
  for (let n = 2; stems.includes(stem); n++) stem = `${prefix}-${day}-${time}-${n}`;
  return { stem, previous, replaced: false };
}
