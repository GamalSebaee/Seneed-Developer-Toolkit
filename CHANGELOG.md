# Changelog

All notable changes follow [Keep a Changelog](https://keepachangelog.com/) and
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.1.0] - 2026-12-14

First usable milestone: project intelligence and code review.

### Added
- Claude Code marketplace (`seneed-devkit`) and plugin (`seneed`) with eight commands:
  `init`, `scan`, `sync`, `config`, `help`, `review`, `docs`, `api`.
- Deterministic CLI (`scripts/seneed.mjs`) with argument routing, suggestions and structured
  execution results.
- Versioned JSON Schemas: config, standards, pack, technology, rule, finding, review report,
  execution, project index, AI findings, normalized API index.
- Capability registry with engineering packs, adapter interface, external pack loading and
  pack-contributed checkers.
- Mobile pack: Flutter adapter (detection incl. embedded hosts and workspaces, conventions,
  features, components, Dart scanner, dart format/analyze), Android and iOS adapters (detection,
  naming, classification, ktlint/SwiftLint).
- Common pack rules: secrets, sensitive files, prompt-injection text, JSON/YAML validity,
  duplicates, directory naming, standards-change reporting.
- Review engine: local, staged, branch, PR (via gh), feature, file, directory and project
  scopes; trusted base-revision standards; rename detection incl. moves without `git mv`;
  introduced vs pre-existing findings; Markdown + JSON reports.
- AI review: relevant-agent selection, context bundles, eleven agents, findings validation and
  merge (evidence, line ranges, references, duplicates, severity justification).
- Project index with incremental sync and staleness detection.
- GitHub Actions templates (deterministic gate, AI advisory review), CI and release workflows.
- Custom pack example, Flutter sample app, fixtures, unit/integration/regression tests,
  evaluation harness, documentation.

### Not yet implemented
- `/seneed:docs` (phase 3) and `/seneed:api` (phase 4) operations: recognised and reported as
  planned.
