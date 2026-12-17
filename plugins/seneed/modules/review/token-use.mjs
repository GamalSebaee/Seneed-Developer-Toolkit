// What reviews really cost here. Only some AI tools say how many tokens a reviewer used. When they do, the next estimate is
// made from the last reviews of this project in place of a guess. Only numbers are kept, in the cache that git ignores.
import fs from 'node:fs';
import path from 'node:path';
import { writeInside } from '../../core/utilities/fs.mjs';
import { KNOWLEDGE_DIR } from '../../core/utilities/toolkit.mjs';

const FILE = `${KNOWLEDGE_DIR}/cache/token-use.json`;
const KEEP = 30;
const USE = 8;
const ENOUGH = 3;

/** --deep reads the same code several times, so it is measured apart. */
const modeOf = (planned) => (new Set(planned.filter((a) => a.brief && !a.specialist).map((a) => a.agent)).size > 1 ? 'deep' : 'normal');

function load(projectRoot) {
  try {
    const rows = JSON.parse(fs.readFileSync(path.join(projectRoot, FILE), 'utf8')).reviews;
    return rows.filter((r) => r.estimated > 0 && r.actual > 0);
  } catch {
    return [];
  }
}

/** { low, high, reviews }: how many times the estimate the last reviews used. Null until there are enough. */
export function learnedUse(projectRoot, planned) {
  const ratios = load(projectRoot).filter((r) => r.mode === modeOf(planned)).slice(-USE).map((r) => r.actual / r.estimated);
  return ratios.length >= ENOUGH ? { low: Math.min(...ratios), high: Math.max(...ratios), reviews: ratios.length } : null;
}

/**
 * Adds the tokens of one step. When a step of the reviewers does not say its tokens, the total is unknown (null) and stays so:
 * half a number would make the next estimate too low.
 */
export function recordTokens(projectRoot, report, tokens, { secondCheck = false } = {}) {
  const ai = report.ai_review;
  if (ai.actual_tokens === null || (secondCheck && ai.actual_tokens === undefined)) return;
  if (tokens == null && secondCheck) return;
  ai.actual_tokens = tokens == null ? null : (ai.actual_tokens ?? 0) + tokens;
  if (!ai.actual_tokens || !ai.estimated_tokens || ai.status !== 'completed') return;
  const row = { review: report.review_id, mode: modeOf(ai.agents_planned), estimated: ai.estimated_tokens, actual: ai.actual_tokens };
  const reviews = [...load(projectRoot).filter((r) => r.review !== row.review), row].slice(-KEEP);
  writeInside(projectRoot, FILE, JSON.stringify({ reviews }, null, 2) + '\n');
}
