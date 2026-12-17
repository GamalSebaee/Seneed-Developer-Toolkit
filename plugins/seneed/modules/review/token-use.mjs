// What reviews really cost here. Only some AI tools say how many tokens a reviewer used. When they do, the next estimate is
// made from the last reviews of this project in place of a guess. Only numbers are kept, in the cache that git ignores.
import fs from 'node:fs';
import path from 'node:path';
import { writeInside } from '../../core/utilities/fs.mjs';
import { KNOWLEDGE_DIR } from '../../core/utilities/toolkit.mjs';
import { usualTokens } from './material.mjs';

const FILE = `${KNOWLEDGE_DIR}/cache/token-use.json`;
const KEEP = 30;
const USE = 8;
const ENOUGH = 3;

/** --deep reads the same code several times, so it is measured apart. */
const modeOf = (planned) => (new Set(planned.filter((a) => a.brief && !a.specialist).map((a) => a.agent)).size > 1 ? 'deep' : 'normal');

function load(projectRoot) {
  try {
    const rows = JSON.parse(fs.readFileSync(path.join(projectRoot, FILE), 'utf8')).reviews;
    return rows.filter((r) => r.usual > 0 && r.actual > 0);
  } catch {
    return [];
  }
}

/** { low, high, reviews }: how the last reviews compare with the usual number. Null until there are enough. */
export function learnedUse(projectRoot, planned) {
  const ratios = load(projectRoot).filter((r) => r.mode === modeOf(planned)).slice(-USE).map((r) => r.actual / r.usual);
  return ratios.length >= ENOUGH ? { low: Math.min(...ratios), high: Math.max(...ratios), reviews: ratios.length } : null;
}

/** A step without a number makes its part unknown (null): half a total would make the next estimate too low. */
const add = (sum, n) => (sum === null || n == null ? null : (sum ?? 0) + n);

/**
 * Adds the tokens of one step. The review is remembered for later estimates when every step, also the second check, has a number.
 * `waiting`: a second check still has to come.
 */
export function recordTokens(projectRoot, report, tokens, { secondCheck = false, waiting = false } = {}) {
  const ai = report.ai_review;
  const use = (ai.token_use ??= {});
  const part = secondCheck ? 'second_check' : 'reviewers';
  use[part] = add(use[part], tokens);
  remember(projectRoot, report, waiting);
}

/** Some tools show the tokens of the second check only after its answer was applied. */
export function addSecondCheckTokens(projectRoot, report, tokens) {
  const use = report.ai_review.token_use;
  if (!use?.reviewers || use.second_check !== null) return false;
  use.second_check = tokens;
  remember(projectRoot, report, false);
  return true;
}

function remember(projectRoot, report, waiting) {
  const ai = report.ai_review;
  const { reviewers, second_check: check } = ai.token_use;
  ai.actual_tokens = reviewers == null || check === null ? null : reviewers + (check ?? 0);
  const others = load(projectRoot).filter((r) => r.review !== report.review_id);
  const known = ai.actual_tokens && ai.estimated_tokens && ai.status === 'completed' && !waiting;
  if (!known && others.length === load(projectRoot).length) return;
  const row = { review: report.review_id, mode: modeOf(ai.agents_planned), usual: usualTokens(ai.estimated_tokens, ai.agents_planned.filter((a) => a.brief).length), actual: ai.actual_tokens };
  writeInside(projectRoot, FILE, JSON.stringify({ reviews: [...others, ...(known ? [row] : [])].slice(-KEEP) }, null, 2) + '\n');
}
