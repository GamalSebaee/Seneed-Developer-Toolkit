# Architecture

## Layout

```
plugins/seneed/                     the installable plugin (everything needed at runtime)
├── .claude-plugin/plugin.json
├── skills/<command>/SKILL.md        10 public commands: thin orchestration
├── agents/*.md                      shared agents + packaged pack agents (generated copies)
├── scripts/seneed.mjs               deterministic CLI used by skills and CI
├── scripts/vendor/deps.mjs          bundled yaml + ajv (no npm install at runtime)
├── scripts/sync-pack-agents.mjs     packages pack agents into agents/
├── core/                            technology-independent
│   ├── configuration/               config + layered standards, precedence, exceptions
│   ├── registry/                    packs, adapters, rules, checkers, command routing
│   ├── project/                     project context, component detection, embedded hosts, save locations
│   ├── git/                         read-only git, change sets, GitHub PR metadata
│   ├── execution/                   operation tracking, safe external tool runner
│   ├── validation/                  JSON Schema validation
│   └── utilities/                   paths, globs, naming, secrets, source scanning
├── modules/
│   ├── project-intelligence/        init, scan, sync
│   ├── review/                      engine, checkers, agent selection, report, merge, workflows
│   ├── documentation/               facts, document specs, markers (merge/preserve), AI plans
│   ├── ui/                          style values, screens, problems, report files
│   ├── planning/                    feature plans: states, completeness, approval, task checks
│   └── api/                         orchestration, OpenAPI/Postman generation, importers, diff, impact, validation
├── packs/
│   ├── common/                      technology-independent rules
│   ├── mobile/{shared,flutter,android,ios}
│   └── backend/node
└── schemas/                         config, standards, pack, technology, rule, finding, report, execution, index, api-index, feature plans
```

`tools/swagger-explorer` holds the Swagger UI explorer template (Swagger UI pinned and bundled
locally) and a small static server. API extraction lives in each technology's adapter
(`packs/mobile/<tech>/extractors`) and produces the normalized API index; everything after that
(generation, comparison, impact) is technology-independent. UI extraction works the same way: an adapter's
`extractUi` returns the facts described in `core/utilities/ui.mjs`, and `modules/ui` does the rest.

## How requests flow

```
Claude Code ──/seneed:*──► skills (thin) ─────┐
Cursor · Copilot · Windsurf                    ├──► scripts/seneed.mjs (deterministic CLI)
Codex · Gemini · Cline ──MCP──► mcp/server.mjs ┘        ├─ core/     config · registry · git · project · validation
                                                        ├─ modules/  review · project-intelligence · documentation · api · ui · planning · testing · upgrade · release
                                                        └─ packs/    common · mobile/{flutter, android, ios} · backend/node · your packs
AI phase (any agent): role instructions ──► JSON results ──► Seneed validates against the source ──► report / documents
```

## Basic mode

`modules/basic/*.md` are instructions for running `init`, `review` and `docs` with AI only, when Node.js is
missing. Every skill points to `mode.md`, which checks for Node.js and asks the developer once. Basic mode
writes the same `.seneed` formats, but never files the engine generates. `tests/integration/basic-mode.test.mjs`
keeps its templates, rule ids and secret patterns equal to the engine's: update both together.

Other agents use `modules/basic/SENEED-BASIC.md`, one self-contained file that `scripts/build-basic.mjs`
generates from those files, the pack rules and the review agents. Run it after changing any of them; CI
fails when the file is out of date.

## Execution model

A slash command loads a skill. The skill routes arguments through the CLI, runs the
deterministic phase, and for reviews orchestrates AI agents:

```
/seneed:review pr 125
  └─ skill ─► seneed.mjs route review pr 125            (validate arguments)
           ─► seneed.mjs review pr 125 --json           (deterministic phase)
                 resolve scope → trusted config → revisions & changes → features
                 → rules via registry → static tools → dedupe → classify → report
                 → AI plan + a task file and the changed code, prepared once (.seneed/cache/reviews/<id>/)
           ─► code-reviewer agent (risky code: plus a specialist; --deep: one per subject; large changes: one per part)
           ─► seneed.mjs findings merge ...             (deterministic validation + merge)
           ─► findings-validator agent ─► seneed.mjs findings verify ...   (only important or uncertain findings)
           ─► concise summary; full report in .seneed/reports/reviews/
```

The CLI is plain Node.js ESM with no Claude-specific APIs. The deterministic core and the data
schemas can therefore be reused from other AI tools or from CI (see `integrations/github-actions`).

## Key decisions

| Decision | Why |
|---|---|
| Node.js engine, dependencies bundled into one vendored file | Claude Code users already run Node-based tooling; contributors need no build step; the installed plugin needs no `npm install`. |
| Plain JS (ESM) instead of TypeScript | Packs are loaded dynamically from any folder; contributors drop in `.mjs` files without compiling. |
| Skills are thin; logic lives in the CLI | Arguments, rules and reports are deterministic and unit-testable. |
| One AI reviewer by default, with the code prepared by the program | Every extra reviewer reads the same code again, so cost grows with the number of reviewers, not with the change. Specialists stay available with `--deep`. |
| Risky code starts a specialist, chosen by words in the changed lines | Locks, streams and encryption need a slower look at whole files. Only strong signs count, so most reviews keep one reviewer. |
| Earlier findings are compared by their quoted code | The program can say "still there" or "the code changed". Only a reviewer who saw the fix, or a deleted file, makes it "fixed". |
| Reviewers name code in each file, and the program looks for the names | A reviewer can say "checked" without looking. A name is a sign, not a proof, so a gap is shown and never blocks. |
| Pack agents are copied into `agents/` at build time | Claude Code discovers plugin agents in `agents/`, not in nested pack folders. `sync-pack-agents.mjs --check` runs in CI. External packs' agents are used as prompt files for general-purpose agents. |
| Reviews read revisions with `git show`, never checkout | Never touches the developer's working tree or branch; PR content is never executed. |
| Standards come from the PR base revision | A PR cannot weaken the rules it is reviewed against. |
| Proposed standards are not applied | Inferred conventions need human approval. |
| AI findings must quote existing code | Fabricated evidence is rejected; unverifiable findings are downgraded to risks. |
| Static tools only on working-tree scopes | Running analyzers on a PR revision would require a checkout. |

## Data contracts

All documents are versioned (`schema_version: 1`) and validated with JSON Schema (draft-07, Ajv):
`config`, `standards`, `pack`, `technology`, `rule`, `finding`, `review-report`, `execution`,
`project-index`, `ai-findings`, `api-index` (the normalized API index used by `/seneed:api`).
