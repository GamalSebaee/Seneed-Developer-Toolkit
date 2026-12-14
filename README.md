# Seneed DevKit

**Understand. Review. Document. Improve.**

An extensible, AI-powered developer toolkit for code review, project intelligence, documentation generation, API analysis, and engineering automation. Built for modern engineering teams, starting with Flutter, Android, and iOS.

Seneed DevKit runs as a [Claude Code](https://claude.com/claude-code) plugin inside your existing projects. A deterministic engine checks the rules that need no reasoning: naming, renames, layering, secrets and configuration. Specialized AI agents then handle what needs judgement: architecture, business rules, security, performance and platform pitfalls. Every finding is validated against the source before it reaches the report.

> **Status: 0.1.0, first usable milestone.** Project intelligence and code review work today. Documentation generation (`/seneed:docs`) and API intelligence (`/seneed:api`) are recognised commands that are **not implemented yet**; they say so instead of doing something else. See [IMPLEMENTATION.md](IMPLEMENTATION.md) for exact status.

## What it does today

| Capability | Status |
|---|---|
| Project detection: technologies, embedded native hosts, monorepos, architecture, libraries, features, git | ✅ Flutter · ✅ Android · ✅ iOS (detection and conventions are lighter for Android/iOS) |
| Proposed standards with provenance (detected / inferred / default); explicit human approval | ✅ |
| Review scopes: local changes, staged, branch, GitHub PR, feature, file, directory, whole project | ✅ |
| Deterministic rules: file/dir/type naming, required and forbidden suffixes, inconsistent renames, layer dependencies, component placement, secrets, sensitive files, JSON/YAML validity, duplicates, prompt-injection text | ✅ |
| Static tools (read-only): `dart format` check, `dart analyze`, `ktlint`, SwiftLint | ✅ when installed; skipped and reported otherwise |
| AI review agents: architecture, business, security, performance, API, Flutter, Android, iOS, plus a findings validator | ✅ (advisory) |
| Markdown + JSON reports, introduced vs pre-existing findings, skipped checks, limitations | ✅ |
| Incremental project index (`/seneed:scan`, `/seneed:sync`) | ✅ |
| GitHub Actions: deterministic gate and AI advisory review | ✅ templates |
| Documentation generator | ⏳ planned (phase 3) |
| API extraction, OpenAPI, Swagger explorer, Postman, contract diff and impact | ⏳ planned (phase 4) |

**Future engineering domains.** Backend (NestJS, Laravel, FastAPI, Django, Spring Boot, ASP.NET, Express), frontend (React, Next.js, Angular, Vue, Svelte), DevOps, QA, security, data and AI engineering can be added as **engineering packs** without changing the core. None of them is supported yet. [examples/custom-pack](examples/custom-pack) shows a working pack contributed from outside the core.

## Install

Requirements: Claude Code, Node.js ≥ 18.17 and git. The GitHub CLI (`gh`) is needed only for PR reviews. Run `node <plugin>/scripts/seneed.mjs doctor` to check.

From GitHub (marketplace):

```
/plugin marketplace add OWNER/seneed-devkit
/plugin install seneed@seneed-devkit
```

For local development, from the project you want to analyse:

```bash
git clone https://github.com/OWNER/seneed-devkit.git
claude --plugin-dir /absolute/path/seneed-devkit/plugins/seneed
```

Replace `OWNER` with the GitHub organization hosting the repository. Private repositories, updates and uninstalling are covered in [docs/installation.md](docs/installation.md).

## Quick start

```
/seneed:init              # detect the project, propose standards
/seneed:config approve    # after you have reviewed .seneed/standards.yaml
/seneed:review            # review your local changes
```

Daily use:

```
/seneed:review                       # local changes (staged + unstaged + new files)
/seneed:review style                 # naming, structure, formatting only (no AI)
/seneed:review pr 125                # a GitHub pull request, without touching your working tree
/seneed:review pr 125 architecture
/seneed:review branch develop security
/seneed:review feature orders
```

## Commands

| Command | Purpose |
|---|---|
| `/seneed:init` | Detect the project and propose `.seneed/config.yaml` and `.seneed/standards.yaml` |
| `/seneed:scan` | Rebuild the project index (features, components, dependencies) |
| `/seneed:sync` | Incremental index update; falls back to a full scan when unreliable |
| `/seneed:config` | `show`, `validate`, `approve`, `get <key>`, `set <key> <value>` |
| `/seneed:help` | Commands and the packs/capabilities registered right now |
| `/seneed:review` | Read-only review (scopes and filters above) |
| `/seneed:docs` | *Planned:* `dev`, `business`, `tech`, `onboarding`, `feature <name>`, `all`, `update` |
| `/seneed:api` | *Planned:* `scan`, `openapi`, `swagger`, `postman`, `import`, `diff`, `breaking`, `impact`, `changelog`, `validate` |

Full reference: [docs/commands.md](docs/commands.md).

## Example review output

The scenario from the specification: the approved names are `customer_list_page.dart` and `customer_repository.dart`, and a developer renames them to `CustomerListScreen.dart` and `CustomerRepo.dart`, then adds `CustomerManager.dart`:

```
Review REV-20261214-134036-kszx: changes required (partially_completed)
Files reviewed 3/3 | critical 1 high 3 medium 5 low 0 info 0 | introduced 9, pre-existing 0
  FIND-001 CRITICAL lib/features/customers/presentation/CustomerManager.dart:8  Possible hard-coded secret (stripe-secret)
  FIND-002 HIGH     lib/features/customers/domain/repositories/CustomerRepo.dart  Inconsistent rename
  FIND-003 HIGH     lib/features/customers/presentation/CustomerManager.dart:1  Forbidden dependency: presentation → data_sources
  FIND-004 HIGH     lib/features/customers/presentation/pages/CustomerListScreen.dart  Inconsistent rename
  FIND-005 MEDIUM   .../CustomerRepo.dart  File naming convention violation
  FIND-006 MEDIUM   .../CustomerRepo.dart:3  Missing required "_repository.dart" suffix for a repository
  ...
  skipped: flutter.dart-analyze: Dependencies are not resolved. Run `flutter pub get` first.
Report: .seneed/reports/reviews/REV-20261214-134036-kszx.md
```

The status is `partially_completed` because one check was skipped and the AI phase had not run yet. Seneed never calls a review clean when checks are missing. Each finding carries its rule, evidence, expected and actual values, a fix, and whether this change introduced it. The JSON report follows [schemas/review-report.schema.json](plugins/seneed/schemas/review-report.schema.json).

## Architecture

```
Claude Code ──/seneed:*──► skills (thin)  ──►  scripts/seneed.mjs (deterministic CLI)
                              │                     │
                              │                     ├─ core/      config · registry · git · project · validation · execution
                              │                     ├─ modules/   review · project-intelligence
                              │                     └─ packs/     common · mobile/{flutter,android,ios} · <your pack>
                              └──► agents (AI review) ──► findings validator ──► merge into report
```

- **Shared core** knows nothing about Flutter or any other technology. It resolves capabilities through a registry of engineering packs and their adapters.
- **Engineering packs** contribute detection, adapters, rules, checkers, agents and templates.
- **Deterministic before AI.** Rules that need no judgement run as code. AI agents only see what remains, and their findings must quote real code to survive validation.

Details: [docs/architecture.md](docs/architecture.md) · [docs/engineering-packs.md](docs/engineering-packs.md).

## Contributing

Teams add capabilities as packs, adapters, rules, skills and agents. Start with [CONTRIBUTING.md](CONTRIBUTING.md), then the guides: [create a pack](docs/create-a-pack.md), [an adapter](docs/create-an-adapter.md), [a skill](docs/create-a-skill.md), [an agent](docs/create-an-agent.md).

## Roadmap

1. ✅ Foundation: manifests, command routing, schemas, registry, packs, detection, init, help, config
2. ✅ Code review: deterministic engine, renames, architecture rules, Flutter tools, AI agents, validation, reports, PR/branch review, regression and evaluation fixtures. *AI review quality has not yet been evaluated on real pull requests.*
3. ⏳ Documentation generator
4. ⏳ API intelligence and Swagger explorer
5. ⏳ Complete Android and iOS adapters (API extraction, documentation, deeper rules)
6. 🟡 Distribution and automation: GitHub Actions templates and CI are done; marketplace install from a published repository has not been validated yet
7. 🟡 Team extensibility: contribution guides and a working custom pack are done

The goal of reducing manual review effort by about 50% has **not been measured yet**. [tests/evaluation](tests/evaluation) describes how to measure it.

## Security and privacy

Reviews are read-only. Seneed never modifies source, commits, pushes, approves or merges, and it never posts to GitHub unless your workflow is configured to. No telemetry. Secrets are redacted from reports. Reviewed content is treated as untrusted data. Claude Code sends the project context it reads to its configured AI provider, so local execution is **not** offline AI processing. See [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). Third-party components: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
