# Configuration

The full reference. For the settings people change most, read [Settings and files](settings.md).

Seneed keeps project knowledge in `.seneed/`:

```
.seneed/
├── config.yaml          # project configuration (commit)
├── standards.yaml       # engineering standards: proposed → approved (commit)
├── review-baseline.json # known issues hidden from reviews, optional (commit)
├── context/             # approved knowledge: architecture.md, business.md, features/, workflows/, rules/ (commit)
├── index/               # generated indexes (ignored)
├── plans/               # feature plans: details, versions, approvals (commit)
├── api/contracts/       # approved API contracts (commit), snapshots/, imports/
├── reports/             # review reports (ignored by default)
├── cache/               # temporary data, AI agent results, execution logs (ignored)
└── .gitignore           # written by init
```

## config.yaml

Schema: [plugins/seneed/schemas/config.schema.json](../plugins/seneed/schemas/config.schema.json).
Unknown keys are rejected, except `x-*` extensions.

```yaml
schema_version: 1
project:
  name: orders_app
  domain: mobile
  technologies: [flutter, android, ios]
  components:
    - { technology: flutter, root: ".", role: application }
    - { technology: android, root: android, role: embedded_host }
git:
  base_branch: develop
architecture:
  pattern: clean_architecture
  organization: feature_first
technology_config:            # technology-specific settings live in their own section
  flutter: { state_management: bloc, dependency_injection: get_it, networking: dio, navigation: go_router }
review:
  default_scope: auto         # auto | local | staged | branch
  minimum_severity: low       # findings below are counted, not listed
  checks: { naming: true, formatting: true, structure: true, architecture: true, business: true, security: true, performance: true, api: true, tests: true, static_analysis: true }
  ignore: ["**/*.g.dart", "**/*.freezed.dart", "build/**"]
  max_files: 400
  tools: { static_analysis: true, tests: false }   # tests execute project code: off by default
output:                       # where files are saved; folders inside the project
  docs: docs                  # /seneed:docs
  api: docs/api               # /seneed:api
  ui: docs/ui                 # /seneed:ui
  plans: docs/plans           # /seneed:plan and /seneed:upgrade
  tests: docs/tests           # /seneed:test
  release: docs/release       # /seneed:release
documentation: { format: markdown }
api: { openapi_version: "3.0.3", default_environment: development, allow_production_testing: false }
packs:
  external: []                # paths to trusted engineering packs
organization:
  standards: ../org/seneed-standards.yaml   # optional team/organization layer
```

API environments, used by the Swagger explorer and Postman files:

```yaml
api:
  default_environment: staging
  allow_production_testing: false
  environments:
    - { name: development, base_url: "http://localhost:3000" }
    - { name: staging, base_url: "https://staging.api.example.com" }
    - { name: production, base_url: "https://api.example.com", production: true }
```

`init` writes this file with a comment on each setting. To change one, say it in your own words
(`/seneed:config save plans in planning/features`), use `/seneed:config set <key> <value>`, or edit the
file and run `/seneed:config validate`. `/seneed:config list` shows every setting with its default and
allowed values, and `/seneed:config reset <key>` restores a default.

`documentation.output` and `api.output` are the old names of `output.docs` and `output.api`. They still
work. The first `config set output.*` moves them to the new section.

## standards.yaml

Schema: [standards.schema.json](../plugins/seneed/schemas/standards.schema.json).

```yaml
schema_version: 1
approval: { status: approved, approved_by: Jane Lead, approved_at: 2026-12-14T10:00:00Z }
technologies:
  flutter:
    naming:
      files: snake_case
      directories: snake_case
      classes: PascalCase
      suffixes: { screen: _page.dart, bloc: _bloc.dart, repository: _repository.dart }
      forbidden_suffixes: [_screen.dart, _repo.dart]
    structure:
      placement: { bloc: ["**/presentation/bloc/**"], repository: ["**/repositories/**"] }
    architecture:
      layers: { presentation: [presentation], domain: [domain], data: [data], data_sources: [datasources, data_sources] }
      forbidden_dependencies:
        - { from: presentation, to: data_sources, reason: Use repositories }
        - { from: domain, to: "package:flutter/", reason: Keep domain pure Dart }
rules:
  FLUTTER-NAMING-004: { enabled: false }
  FLUTTER-ARCH-001: { severity: critical }
exceptions:
  - { rule: FLUTTER-NAMING-001, paths: ["lib/legacy/**"], reason: Imported legacy module, approved_by: Architecture board }
provenance: { technologies.flutter.naming.suffixes.screen: detected }
```

Top-level `naming`, `structure` and `architecture` sections apply to every technology. Sections
under `technologies.<id>` override them for that technology. `init` writes per-technology
sections whenever a project has more than one technology (for example a Flutter app with
embedded `android/` and `ios/`).

A layer is identified by path segments. In `forbidden_dependencies`, `to` is either a layer name
or an import prefix such as `package:flutter/`.

## Precedence

1. Toolkit defaults, 2. engineering-pack defaults, 3. organization standards
(`organization.standards`), 4. approved project standards, 5. approved exceptions.

- Proposed (unapproved) project standards are **not** applied.
- A rule is mandatory when its definition says `mandatory: true` or the organization layer marks
  it. The project cannot disable a mandatory rule; the attempt is ignored with a warning.
- An exception to a mandatory rule needs `approved_by`.

## Review baseline

`seneed config baseline` runs a whole-project deterministic review and records its findings in
`.seneed/review-baseline.json`. Later reviews leave those issues out, count them
(`summary.baselined`) and say so in the report.

- Matching uses the rule, file, title and quoted code, not the line number, so moving code inside a
  file does not bring an issue back. Renaming the file or editing the offending line does.
- If the same issue appears more often than recorded, the extra ones are shown.
- Security findings and mandatory rules are never recorded. AI findings are not recorded either.
- PR and branch reviews read the baseline from the base revision, so a change cannot hide its own
  findings. Edits to the file are listed with the changes to approved standards.
- Findings of static tools (dart analyze, ktlint, SwiftLint) are recorded only if the tool ran:
  create the baseline on a machine that has them. The command lists what did not run.
- After cleaning up old issues, run it again with `--force`. This also accepts everything added
  since, so check the diff of the file before committing it.

Use an [exception](#standardsyaml) instead when a rule should not apply to some paths at all.
