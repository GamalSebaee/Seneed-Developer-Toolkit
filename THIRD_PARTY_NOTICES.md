# Third-party notices

Bundled at runtime in `plugins/seneed/scripts/vendor/deps.mjs` (built by `scripts/build-vendor.mjs`, versions pinned in `package.json`):

| Package | Version | License | Use |
|---|---|---|---|
| [yaml](https://github.com/eemeli/yaml) | 2.8.1 | ISC | YAML parsing and comment-preserving edits |
| [ajv](https://github.com/ajv-validator/ajv) | 8.17.1 | MIT | JSON Schema validation |
| fast-deep-equal | (ajv dependency) | MIT | |
| fast-uri | (ajv dependency) | BSD-3-Clause | |
| json-schema-traverse | (ajv dependency) | MIT | |
| require-from-string | (ajv dependency) | MIT | |

Bundled as files in `plugins/seneed/tools/swagger-explorer/assets/` and copied into projects by
`/seneed:api swagger` (version pinned in `package.json`, copied by `scripts/build-vendor.mjs`):

| Package | Version | License | Use |
|---|---|---|---|
| [swagger-ui-dist](https://github.com/swagger-api/swagger-ui) | 5.36.0 | Apache-2.0 (LICENSE and NOTICE shipped alongside) | Local API explorer |

Development only (not distributed): esbuild (MIT).

Referenced, not bundled: the GitHub Actions templates use `actions/checkout`, `actions/setup-node`,
`actions/upload-artifact` (MIT) and `anthropics/claude-code-action` (MIT). Evaluated and not used:
openapi-to-postman (Apache-2.0) and oasdiff (Apache-2.0): Postman generation and contract diffs
are implemented in Seneed so they can use the app's own field usage; tree-sitter (MIT), semgrep
(LGPL-2.1, CLI only). Run by the user's own installation when present, not bundled: detekt
(Apache-2.0), ktlint (MIT), SwiftLint (MIT).
