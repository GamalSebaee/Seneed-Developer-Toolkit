# Engineering packs

An engineering pack is an independent bundle of capabilities for one domain:

```
packs/<pack>/
├── pack.yaml                 # manifest (schemas/pack.schema.json)
├── shared/rules/*.yaml       # optional rules for every technology of the pack
└── <technology>/
    ├── technology.yaml       # adapter path, capabilities, rules, agents, tools
    ├── adapter/index.mjs     # adapter (capability-based interface)
    ├── rules/*.yaml          # rules (schemas/rule.schema.json)
    ├── defaults/standards.yaml
    ├── agents/*.md           # AI reviewers for this technology
    ├── workflows/ templates/ extractors/
```

Built-in packs: **common** (secrets, sensitive files, configuration syntax, duplicates,
directory naming, prompt-injection text), **mobile** (Flutter, Android, iOS) and **backend** (Node.js).

## Registration

At start-up the registry:

1. loads built-in packs, then external packs listed in `.seneed/config.yaml` → `packs.external`
   (or the `SENEED_PACK_PATHS` environment variable);
2. validates `pack.yaml`, each `technology.yaml`, and every rule;
3. imports each adapter and checks that every capability declared `supported`/`partial` has its
   methods;
4. registers pack checkers (they cannot shadow core checkers) and rules (duplicate ids are
   rejected).

Invalid packs are skipped with an error shown by `/seneed:help` and `/seneed:config validate`.
Built-in packs keep working.

## Capabilities

`project_detection`, `project_analysis`, `convention_detection`, `feature_detection`,
`code_review`, `static_analysis`, `documentation`, `api_extraction`, `model_extraction`, `ui_extraction`,
`test_analysis`, each declared `supported`, `partial`, `planned` or `unsupported`.
`Registry.invoke()` returns `{ status: 'unsupported', reason }` for anything not
supported, so the core never needs technology-specific conditions.

## Current support

| Technology | Detection | Conventions | Review rules | Static tools | Docs | API | UI |
|---|---|---|---|---|---|---|---|
| Flutter | ✅ apps, packages, workspaces, embedded hosts | ✅ naming, suffixes, placement, layers | ✅ 16 deterministic + AI guidance | dart format, dart analyze | ✅ | ✅ Dio, Retrofit, http | ✅ themes, named values, go_router, GetX, auto_route, named routes |
| Android | ✅ Gradle modules, version catalogs, Kotlin Multiplatform | ✅ naming, suffixes, placement, layers | ✅ 17 deterministic + AI guidance for your SDK levels | ktlint (Gradle tools never auto-run) | ✅ | 🟡 Retrofit, Ktor, OkHttp | 🟡 Compose, XML, Navigation 2 and 3, intents |
| iOS | ✅ Xcode, workspaces, SwiftPM, XcodeGen, Tuist, CocoaPods libraries | ✅ naming, suffixes, placement, layers and modules | ✅ 14 deterministic + AI guidance for your Swift settings | SwiftLint (xcodebuild never auto-run) | ✅ | 🟡 URLSession, Alamofire, Moya, your own API client | 🟡 SwiftUI, UIKit, asset catalogs, storyboards |
| Node.js backend | ✅ NestJS, Express, Fastify | 🟡 naming, suffixes, layers | 🟡 6 deterministic + AI guidance | none | 🟡 | 🟡 routes, DTOs, zod, guards | not applicable |

### Native Android and iOS in detail

| | Android | iOS |
|---|---|---|
| **Versions read** | compile, target and min SDK, Android Gradle plugin, Kotlin, Compose BOM | deployment target, Swift version, strict concurrency, default actor isolation |
| **Features** | `feature/orders/api` + `impl` modules, `features/` packages, or folders with screens | `Features/`, `OrdersFeature` packages, or folders with screens |
| **Screens** | activities, fragments, composables | SwiftUI views, view controllers |
| **Navigation** | Navigation Compose (text and type-safe routes), Navigation 3, navigation graphs, intents | `NavigationStack` with values, `NavigationLink`, tabs, sheets, storyboards, UIKit |
| **API calls** | Retrofit, Ktor (also `@Resource`), OkHttp | URLSession, Alamofire, Moya, `api.get("/orders")`, `Endpoint(path:)` values and types |
| **Data models** | kotlinx.serialization, Moshi, Gson, generic envelopes | `Codable`, generic envelopes |

**Reviews follow the versions your project uses.** The AI reviewer gets your SDK levels and settings, and only the
platform changes that apply to them, for example predictive back from target SDK 36.

**Layer rules are measured.** Seneed proposes a layer rule only when your code already follows it.

**Not read:** Objective-C, navigation inside a Composable Architecture reducer, and URLs
that several helper classes build together. Seneed says so in `notes` or `unresolved` where it can detect it.

UI extraction does not read interfaces built at run time, navigation inside a Bloc, ViewModel or
coordinator, Objective-C, or design packages outside the project.

## Future packs

Packs for other backends, `frontend`, `devops`, `qa`, `security`, `data` and `ai` do not exist yet.
Teams add them following [create-a-pack.md](create-a-pack.md). An adapter for a backend returns
`direction: exposed` from `extractApiEndpoints`, as `packs/backend/node` does.
