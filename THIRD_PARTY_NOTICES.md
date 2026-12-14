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

Development only (not distributed): esbuild (MIT).

Referenced, not bundled: the GitHub Actions templates use `actions/checkout`, `actions/setup-node`,
`actions/upload-artifact` (MIT) and `anthropics/claude-code-action` (MIT). Evaluated for later
phases and not used yet: swagger-ui (Apache-2.0), openapi-to-postman (Apache-2.0), oasdiff
(Apache-2.0), tree-sitter (MIT), semgrep (LGPL-2.1, CLI only), detekt (Apache-2.0),
SwiftLint (MIT).
