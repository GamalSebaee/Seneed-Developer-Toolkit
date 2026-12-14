# Configuration

Seneed keeps project knowledge in `.seneed/`:

```
.seneed/
├── config.yaml          # project configuration (commit)
├── standards.yaml       # engineering standards: proposed → approved (commit)
├── context/             # approved knowledge: architecture.md, business.md, features/, workflows/, rules/ (commit)
├── index/               # generated indexes (ignored)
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
  default_scope: local        # local | staged | branch
  minimum_severity: low       # findings below are counted, not listed
  checks: { naming: true, formatting: true, structure: true, architecture: true, business: true, security: true, performance: true, api: true, tests: true, static_analysis: true }
  ignore: ["**/*.g.dart", "**/*.freezed.dart", "build/**"]
  max_files: 400
  tools: { static_analysis: true, tests: false }   # tests execute project code: off by default
documentation: { output: docs, format: markdown }
api: { openapi_version: "3.0.3", output: docs/api, default_environment: development, allow_production_testing: false }
packs:
  external: []                # paths to trusted engineering packs
organization:
  standards: ../org/seneed-standards.yaml   # optional team/organization layer
```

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
