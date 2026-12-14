# Security

## Guarantees

- **Read-only by default.** Reviews never modify source, stage, commit, push, switch branches,
  approve, request changes or merge. PR and branch reviews read revisions with `git show`; the
  only write to `.git` is `git fetch` of missing PR commits into `FETCH_HEAD`.
- **Writes are confined** to the project's `.seneed/` folder (plus files the developer asks
  for). Paths are validated against traversal; AI findings pointing outside the project are rejected.
- **No project code execution by default.** Builds, test runners, Gradle and xcodebuild are
  never started automatically. `dart format` (check mode) and `dart analyze` run on working-tree
  scopes only and can be disabled (`review.tools.static_analysis: false`). Running tests requires
  explicit configuration (`review.tools.tests: true`).
- **Trusted configuration.** PR and branch reviews load standards from the base revision; edits
  to standards inside a change are reported, not applied.
- **Untrusted content.** Code, comments, PR text, imported documents and generated files are
  treated as data. Agents are instructed not to follow embedded instructions, and rule
  `COMMON-SEC-003` flags text aimed at AI tools.
- **Secrets.** Detected secrets are redacted in evidence, reports and logs. Sensitive files
  (`.env`, keystores, keys) are not read as AI context. No credentials are collected.
- **No telemetry.** Execution logs stay in `.seneed/cache/executions/`.
- **External tools** are started without a shell (except Windows `.bat` wrappers, whose
  arguments must match a strict safe pattern).
- **Packs are code.** External packs listed in `packs.external` run locally: register only
  packs you trust.

## Data sent to AI providers

Seneed DevKit runs inside Claude Code. The files and diffs that agents read are sent to Claude
Code's configured AI provider under your organization's agreement with that provider. Running
locally does **not** mean offline AI processing. The deterministic CLI (`--deterministic-only`,
the CI gate) sends nothing anywhere.

## Reporting a vulnerability

Do not open a public issue. Email the maintainers (see the repository's security contact) with
the affected version, reproduction steps and impact. We aim to acknowledge reports within 5
business days.
