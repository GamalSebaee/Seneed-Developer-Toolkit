# Review evaluation

## Deterministic evaluation (automated)

`node tests/evaluation/run-eval.mjs` applies the seeded issues in `cases.json` to fresh copies
of the sample Flutter app and measures detected, missed, false-positive and duplicate findings
plus review duration. CI runs it on every change. These cases are **synthetic**: they show the
rules work as designed, not how much review effort is saved in practice.

## AI-assisted and end-to-end evaluation (manual protocol)

The goal of reducing manual review effort by about 50% can only be measured on real work:

1. Pick 20 or more representative merged PRs per team, with the human review comments as ground truth.
2. For each PR, record: (a) manual review time and issues; (b) deterministic-only findings;
   (c) AI-assisted findings (`/seneed:review pr <n>`); (d) combined.
3. A senior engineer labels each finding: confirmed, false positive, duplicate, or missed (a
   human-found issue Seneed did not report).
4. Report recall, precision, duplicates, review duration, and the reviewer time saved on PRs where
   Seneed ran first.
5. Store results under `tests/evaluation/results/` (ignored by git; publish summaries only, never
   confidential code).

No effort-reduction figure may be claimed without such a study.
