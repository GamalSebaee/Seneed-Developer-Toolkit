# Basic mode: init

Creates the same files as full mode, so the project can switch to full mode later. Arguments:
`--dry-run` (show what you would write, write nothing) and `--force` (replace existing files after
copying them to `.seneed/cache/backup-<time>/`). Never add `--force` yourself.

## 1. Detect

List files with Glob. Ignore `build/`, `.dart_tool/`, `Pods/`, `node_modules/` and generated files.

| Technology | It is present when | Root |
|---|---|---|
| `flutter` | a `pubspec.yaml` lists `flutter` under `dependencies` | its folder |
| `android` | `settings.gradle` or `settings.gradle.kts` exists, with an `AndroidManifest.xml` or an Android Gradle plugin | its folder |
| `ios` | an `*.xcodeproj`, or a `Package.swift` | the folder that contains it |

- `android/` and `ios/` inside a Flutter app belong to it: role `embedded_host`, not `application`.
- None found: say that this technology is not supported yet, write nothing, and stop.

Also find: the project name; the main branch
(`git symbolic-ref --quiet --short refs/remotes/origin/HEAD`, else `develop`, `main` or `master`,
whichever exists, else the current branch); the main libraries from the dependency files; and the
features (folders under `lib/features/`, `lib/src/features/` or the equivalent).

## 2. Measure the conventions

Count; do not guess. For each item keep the numbers ("8 of 8 screen files end with `_page.dart`").

- **File and folder naming style**: the style of most source files.
- **Suffix per role**, from what the class is, not from the file name. For Flutter:

  | Role | The class |
  |---|---|
  | `bloc`, `cubit` | extends `Bloc` / `Cubit` |
  | `screen` | is a widget whose name ends with `Page` or `Screen` |
  | `event`, `state` | has a name ending with `Event` / `State`, and is not a widget's `State` |
  | `repository`, `datasource`, `usecase`, `model`, `entity`, `service` | has a name ending with that word. `...Impl` counts as the same role |

  For Android, use the supertype or annotation first, then the name: `viewmodel` (`ViewModel`,
  `@HiltViewModel`), `activity`, `fragment`, `dao` (`@Dao`), `worker`, `screen` (a `@Composable` whose name ends
  with `Screen` or `Page`), `repository`, `datasource`, `usecase`. Suffixes look like `ViewModel.kt`.

  For iOS: `view_controller`, `screen` (a `View` whose name ends with `Screen` or `Page`), `viewmodel` (the name
  ends with `ViewModel`, or an `@Observable` class whose name ends with `Model` or `Store`), `reducer`
  (`@Reducer`), `coordinator`, `repository`, `datasource`, `usecase`. Suffixes look like `ViewModel.swift`.
- **Native projects**: a feature can be a Gradle module (`feature/orders/impl`) or a Swift package
  (`Packages/OrdersFeature`). Read SDK levels from the Gradle files and `gradle/libs.versions.toml`, or from the
  Xcode project, `project.yml` or `Package.swift`.
- **Placement**: a folder pattern that at least 80% of a role's files share.
- **Layers**: folders such as `presentation`, `domain`, `data`, `datasources`, and which layer imports
  which.

Propose a suffix or placement only with at least two files agreeing. Leave out what you did not see.
When one suffix is clearly used, list its known alternatives under `forbidden_suffixes` (for example
`_screen.dart` and `_view.dart` when `_page.dart` is used; `_repo.dart` when `_repository.dart` is).

## 3. Write the files

If a file exists and `--force` was not given, keep it and tell the developer.

`.seneed/.gitignore`:

```gitignore
# Seneed DevKit: generated and local-only data.
# Version-controlled: config.yaml, standards.yaml, context/ (approved knowledge), api/contracts/.
cache/
reports/
index/
api/imports/
*.log
```

`.seneed/config.yaml` (keep only the technologies you found; `pattern` may be `unknown`;
`organization` is `feature_first`, `layer_first` or `unknown`):

```yaml
# Seneed DevKit project configuration. Schema: plugins/seneed/schemas/config.schema.json
schema_version: 1
project:
  name: orders_app
  domain: mobile
  technologies: [flutter, android]
  components:
    - { technology: flutter, root: ".", role: application }
    - { technology: android, root: android, role: embedded_host }
git:
  base_branch: main
architecture:
  pattern: clean_architecture
  organization: feature_first
technology_config:
  flutter: { state_management: bloc, networking: dio }
review:
  default_scope: local
  minimum_severity: low
  ignore: ["**/*.g.dart", "**/*.freezed.dart", "build/**"]
# Where Seneed saves the files it writes. Use folders inside this project.
output:
  docs: docs # /seneed:docs
  api: docs/api # /seneed:api
  ui: docs/ui # /seneed:ui
  plans: docs/plans # /seneed:plan
documentation:
  format: markdown
```

`.seneed/standards.yaml` (an example: use what you measured. `provenance` is `detected` for what you
counted, `inferred` for what you concluded, `default` for language conventions you did not measure):

```yaml
# Seneed DevKit engineering standards. Status "proposed" until you approve them with /seneed:config approve.
# provenance: detected = measured in this codebase, inferred = proposed from the detected pattern, default = language convention.
schema_version: 1
approval:
  status: proposed
technologies:
  flutter:
    naming:
      files: snake_case
      directories: snake_case
      classes: PascalCase
      suffixes:
        screen: _page.dart
        repository: _repository.dart
      forbidden_suffixes: [_screen.dart, _view.dart, _repo.dart]
    structure:
      placement:
        screen: ["**/presentation/pages/**"]
    architecture:
      pattern: clean_architecture
      layers:
        presentation: [presentation]
        domain: [domain]
        data: [data]
        data_sources: [datasources, data_sources]
      forbidden_dependencies:
        - { from: presentation, to: data_sources, reason: Presentation talks to repositories or use cases. }
        - { from: domain, to: "package:flutter/", reason: Keep the domain layer free of Flutter. }
provenance:
  technologies.flutter.naming.files: detected
  technologies.flutter.naming.suffixes.screen: detected
  technologies.flutter.naming.forbidden_suffixes: inferred
```

Use only keys that appear above or in `$PLUGIN/schemas/standards.schema.json` and
`$PLUGIN/schemas/config.schema.json`: full mode rejects unknown keys.

`.seneed/context/business.md`, only if it is missing. Never write business rules yourself:

```markdown
# Business knowledge

> Status: **not provided**. Seneed never invents business rules.

## User roles and permissions

_Not documented yet._

## Business rules

_Not documented yet._ Example format:

- **ORD-001**: An order can be cancelled only while its status is `pending` or `confirmed`.
```

## 4. Report

After the basic-mode label, show: what you **detected**, what you **inferred** with the counts, what is
**unknown**, and the files written or kept. Ask the developer to read `.seneed/standards.yaml`, offer to
make the corrections they describe, and tell them to type `/seneed:config approve` when they agree.

## Approving standards

Only when the developer typed `/seneed:config approve` or clearly asked for it:

1. Show a short summary of the rules being approved.
2. Take the name from `git config user.name`. If it is empty, ask.
3. Replace the `approval` section of `.seneed/standards.yaml`, and change nothing else:

   ```yaml
   approval:
     status: approved
     approved_by: Sara Ahmed
     approved_at: "2026-01-31T09:30:00Z"
   ```
