# Evaluation

## Deterministic evaluation (automated)

`node tests/evaluation/run-eval.mjs` applies the seeded issues in `cases.json` to fresh copies
of the sample Flutter app and measures detected, missed, false-positive and duplicate findings
plus review duration. CI runs it on every change. These cases are **synthetic**: they show the
rules work as designed, not how much review effort is saved in practice.

## Basic mode evaluation (manual, uses AI)

`node tests/evaluation/run-basic-eval.mjs [--case <id>]` runs the same cases through Claude Code with
Node.js hidden, and shows how many seeded issues the AI-only fallback finds. It needs a signed-in
`claude` and uses tokens. Results vary between runs: run it more than once before quoting a number.

## API change evaluation (automated)

`node tests/evaluation/run-api-eval.mjs` applies the seeded backend contract changes in
`api-cases.json` to a v1 contract for the sample app and checks that each change is reported with
the right classification (breaking, potentially breaking, non-breaking), taking into account the
fields the app actually reads and sends. It reports correctly classified, misclassified, missed and
unexpected changes and fails on any of them. CI runs it on every change. Like the review cases, these
are synthetic: they pin the classification rules, they do not measure real-world accuracy.

## Scoring an AI review of a real change (manual, local)

Shows what a new version of Seneed finds, misses and adds on a change whose problems you already know:

1. `node tests/evaluation/score-review.mjs init <report.json> --name pr-242` makes the list of known findings from a saved review, in
   `results/known/`. Git ignores that folder, and the script refuses to write where git does not.
2. Set `mark` of each finding: `real`, `not_important` or `wrong`. Add real problems that the review missed.
3. Review the same commits again with `--no-earlier`, so that no known problem is left out as already reported. Score the new report:
   `node tests/evaluation/score-review.mjs <new report.json> --known pr-242 --tokens 130000 --minutes 9`
   Without `--tokens` it uses the number in the report, if the AI tool gave one.
4. Decide the unclear matches with `--same K2=FIND-004` or `--different K2=FIND-004`. The list remembers it.

Findings match by file, place (10 lines) and words. Only `real` ones count for the result. Look at the matches before you quote a
number, and run a review more than once: results vary. Keep one change aside that you never use to improve the instructions.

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
