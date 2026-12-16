# API guide

How to document the APIs your app calls and compare them with the backend's contract. Examples use
Claude Code syntax; see [ai-agents.md](ai-agents.md) for other agents.

```
/seneed:api scan | openapi | swagger | postman | validate [file]
/seneed:api import <file> --as baseline|new_version|proposed|reference [--name <name>] [--force]
/seneed:api diff | breaking | impact | changelog [from] [to]
```

## Document the API your app calls

| Operation | Result |
|---|---|
| `scan` | Extracts endpoints, parameters, request and response models, JSON field names, nullability, base URLs, authentication and pagination into `.seneed/index/api.json`, and keeps a snapshot for later comparisons |
| `openapi` | `docs/api/openapi.json` (OpenAPI 3.0.3, validated). Each operation links back to the source line that calls it |
| `swagger` | A self-contained Swagger UI explorer in `docs/api/` (no CDN, works offline) with an environment selector |
| `postman` | `docs/api/postman_collection.json` and `postman_environment.json`, with `{{baseUrl}}` and `{{token}}` placeholders and never real credentials |
| `validate [file]` | Validates the generated files, imported contracts and the API index, or one file you name |

Open the explorer:

```bash
python -m http.server 8080 --bind 127.0.0.1 --directory docs/api
# or, without Python:
node /path/to/Seneed-Developer-Toolkit/plugins/seneed/tools/swagger-explorer/serve.mjs docs/api --port 8080
```

Then browse to <http://localhost:8080>. Requests are sent only when you press *Execute*; tokens stay in the page's memory. Environments marked `production` have *Try it out* disabled unless you set `api.allow_production_testing: true`. If the browser reports a CORS error, the backend must allow `http://localhost:8080` (or use the Postman collection).

## Compare against the backend's contract

`import` reads OpenAPI 3.x, Swagger 2.0, Postman collections and Postman environments (YAML or JSON). You must say what the file is:

| `--as` | Meaning |
|---|---|
| `baseline` | The approved contract you compare against. Replacing it needs `--force`; the old one is archived |
| `new_version` | A new version from the backend team |
| `proposed` | A contract under discussion |
| `reference` | For comparison only |

Postman scripts are never executed; credentials in headers and auth blocks are redacted, and environment values are dropped (only variable names are kept).

`diff`, `breaking`, `impact` and `changelog` compare two sources. With no arguments they pick, in order: `baseline` vs the latest imported version, `baseline` vs the source code, or the last snapshot vs the source code. Name sources explicitly with:

| Source | Meaning |
|---|---|
| `source` | The API as the app calls it now |
| `baseline`, `latest` | The approved baseline; the newest `new_version` or `proposed` import |
| `<name>` | An imported contract by name (the file name, or `--name`) |
| `<path>` | Any OpenAPI, Swagger, Postman or Seneed index file |
| `rev:<git-ref>` | The API as the app called it at a commit, branch or tag (`rev:main`, `rev:v2.3.0`) |
| `snapshot:<name>` | A snapshot saved by an earlier `scan` |

| Operation | Result |
|---|---|
| `diff` | Every change, classified ⛔ breaking, ⚠️ potentially breaking, ✅ non-breaking, ℹ️ informational or ❓ unknown |
| `breaking` | Breaking and potentially breaking changes only, each with evidence, affected models and feature, and the **required client action**. Possible renames are listed as questions, never assumed |
| `impact` | For each affected endpoint, the files to update (data source, model, repository, state management, screens, tests), **confirmed** through import chains or **inferred** from the feature, and endpoints with no tests |
| `changelog` | A *What's New* document in `docs/api/changelog/<from>-to-<to>/` (Markdown and JSON): added, removed and modified endpoints, request and response changes, affected features, required actions, migration advice and open questions |

Classifications take into account what the app actually reads: removing a response field the app parses is **breaking**, removing one it never reads is **non-breaking**.

<details>
<summary>Example: the backend ships v2</summary>

```
/seneed:api import backend/openapi-v1.yaml --as baseline
/seneed:api import backend/openapi-v2.yaml --as new_version
/seneed:api breaking
```

```
baseline (openapi-v1.yaml v1.4.0)  ->  new_version openapi-v2 v2.0.0
breaking 6 | potentially breaking 3 | non-breaking 2 | informational 1 | unknown 0
  CHG-001 breaking              POST /api/v1/orders/{orderId}/cancel endpoint_removed
  CHG-003 breaking              GET /api/v1/customers              field_removed [].full_name
  CHG-006 potentially_breaking  GET /api/v1/orders                 enum_changed [].status
  CHG-007 breaking              GET /api/v1/orders                 type_changed [].total_amount
  CHG-008 breaking              POST /api/v1/orders                field_added channel
  ...
Report to read: .seneed/reports/api/baseline-to-latest/API-BREAKING-20261214-report.md
Full details: .seneed/reports/api/baseline-to-latest/API-BREAKING-20261214.md
```

Then `/seneed:api impact` lists `order_model.dart`, `order_remote_data_source.dart`, `order_repository_impl.dart` and the screens that use them, and `/seneed:api changelog` writes the release note for the team.

</details>
