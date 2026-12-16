// Where generated files are saved. Precedence:
//   1. the location given for this run   (--output <folder>)
//   2. the project's configuration       (output.docs | api | ui | plans | tests | release in .seneed/config.yaml)
//   3. the built-in default              (DEFAULT_OUTPUT)
//
// A location outside the project, and an existing file Seneed did not write, both need the
// developer's explicit yes: --allow-outside and --overwrite. Seneed never adds them itself.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exists, isDir, sha256, writeInside } from '../utilities/fs.mjs';
import { isInside, normalizeRelative, relativeTo, toPosix } from '../utilities/paths.mjs';
import { KNOWLEDGE_DIR } from '../utilities/toolkit.mjs';
import { untick } from './ticks.mjs';

const WRITTEN = `${KNOWLEDGE_DIR}/index/outputs.json`;
const FILE_LIKE = /\.(md|markdown|html?|json|ya?ml|txt|pdf|docx?)$/i;

export const outputError = (message, code) => Object.assign(new Error(message), { code });

/** Content hash that ignores line endings, so a git checkout on Windows is not seen as an edit. */
export const textHash = (text) => sha256(String(text).replace(/\r\n/g, '\n')).slice(0, 16);

function readWritten(projectRoot) {
  try {
    return JSON.parse(fs.readFileSync(path.join(projectRoot, WRITTEN), 'utf8')).files ?? {};
  } catch {
    return {};
  }
}

/**
 * Resolves the folder for one kind of output.
 * kind: docs | api | ui | plans | tests | release. `allowFile` accepts a file name as the location (one-file outputs).
 */
export function resolveOutput({ projectRoot, config, kind, flags = {}, allowFile = false }) {
  const given = flags.output;
  if (given === undefined) return new OutputFolder({ projectRoot, base: normalizeRelative(config.output[kind]), overwrite: Boolean(flags.overwrite) });
  if (given === true || !String(given).trim()) throw outputError('--output needs a folder. Example: --output docs/design', 'E_ARGS');
  const raw = String(given).trim().replace(/^~(?=$|[\\/])/, () => os.homedir());
  const abs = path.resolve(projectRoot, raw);
  let dir = abs;
  let file = null;
  if (FILE_LIKE.test(abs) && !isDir(abs)) {
    if (!allowFile) throw outputError(`"${given}" is a file name, but this command writes several files. Give a folder, for example: ${toPosix(path.dirname(String(given)))}`, 'E_ARGS');
    if (!/\.(md|markdown)$/i.test(abs)) throw outputError(`This document is Markdown: the file name must end in .md (got "${given}").`, 'E_ARGS');
    dir = path.dirname(abs);
    file = path.basename(abs);
  }
  if (exists(dir) && !isDir(dir)) throw outputError(`"${given}" is an existing file, not a folder.`, 'E_ARGS');
  const inside = isInside(projectRoot, dir);
  if (!inside && !flags['allow-outside']) {
    throw outputError(`"${given}" is outside the project (${toPosix(dir)}). Ask the developer to confirm, then run again with --allow-outside.`, 'E_OUTSIDE');
  }
  const base = inside ? relativeTo(projectRoot, dir) : toPosix(dir);
  if (inside && /^(\.git|\.seneed)(\/|$)/i.test(base)) throw outputError(`"${given}" is reserved. Choose another folder.`, 'E_ARGS');
  return new OutputFolder({ projectRoot, base, file, outside: !inside, custom: true, overwrite: Boolean(flags.overwrite) });
}

export class OutputFolder {
  constructor({ projectRoot, base, file = null, outside = false, custom = false, overwrite = false }) {
    Object.assign(this, { projectRoot, base: base === '.' ? '' : base, file, outside, custom, overwrite });
  }

  /** How the folder is shown to the developer. */
  get label() {
    return this.base || '.';
  }

  /** Path used in reports: project-relative, or absolute when the folder is outside the project. */
  rel(file) {
    return this.base ? `${this.base}/${file}` : file;
  }

  abs(file) {
    return path.resolve(this.projectRoot, this.rel(file));
  }

  /**
   * Refuses to replace files Seneed did not write, or that were edited since. Call it with every
   * file name before writing the first one, so a refusal never leaves half of the files replaced.
   * With `ticks`, ticked check boxes are not an edit: the caller writes them again.
   */
  assertWritable(files, { ticks = false } = {}) {
    if (this.overwrite) return;
    const written = readWritten(this.projectRoot);
    const blocked = files.filter((f) => {
      if (!exists(this.abs(f))) return false;
      const text = fs.readFileSync(this.abs(f), 'utf8');
      const known = written[this.rel(f)];
      // Without a local record (fresh clone), Seneed's own files name Seneed in their text.
      return known ? known !== textHash(ticks ? untick(text) : text) : !/seneed/i.test(text);
    });
    if (blocked.length) {
      throw outputError(`These files already exist and were not written by Seneed, or were edited since: ${blocked.map((f) => this.rel(f)).join(', ')}. Choose another location, or run again with --overwrite once the developer agrees to replace them.`, 'E_EXISTS');
    }
  }

  write(file, content, op) {
    const abs = this.abs(file);
    writeInside(this.outside ? path.resolve(this.base) : this.projectRoot, abs, content);
    op?.output(this.rel(file));
    return this.rel(file);
  }

  /** Remembers what was written, so later runs can tell Seneed's files from the developer's. */
  remember(files, { ticks = false } = {}) {
    const all = readWritten(this.projectRoot);
    for (const f of files) {
      const text = fs.readFileSync(this.abs(f), 'utf8');
      all[this.rel(f)] = textHash(ticks ? untick(text) : text);
    }
    writeInside(this.projectRoot, WRITTEN, JSON.stringify({ schema_version: 1, files: all }, null, 2) + '\n');
  }
}
