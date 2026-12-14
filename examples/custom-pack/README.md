# Custom engineering pack example

`docs-site/` is a complete, working engineering pack contributed from outside the Seneed DevKit
core. It adds a new domain (`documentation`), a technology (`markdown`), an adapter, two rules,
and one custom deterministic checker (`markdown_title`). Nothing in `plugins/seneed/core` or
any other pack changes.

## Try it

From `examples/custom-pack/sample-project` (a tiny MkDocs site):

```bash
git init -q && git add -A && git commit -qm init
printf 'no title here\n' > docs/guides/QuickStart.md
SENEED_PACK_PATHS="$(cd ../docs-site && pwd)" node ../../../plugins/seneed/scripts/seneed.mjs review --deterministic-only
```

Expected findings: `DOCS-NAMING-001` (QuickStart.md is not kebab-case) and `DOCS-STRUCT-001`
(no top-level title).

In a real project, register the pack in `.seneed/config.yaml` instead of the environment variable:

```yaml
packs:
  external:
    - ../shared/seneed-packs/docs-site   # trusted code: it runs locally during reviews
```

## What each file does

| File | Purpose |
|---|---|
| `docs-site/pack.yaml` | Pack manifest (validated against `schemas/pack.schema.json`). |
| `docs-site/markdown/technology.yaml` | Technology descriptor: adapter path, capabilities, rules folder. |
| `docs-site/markdown/adapter/index.mjs` | Adapter: detection, file ownership, classification, a custom checker. |
| `docs-site/markdown/rules/markdown.yaml` | Rules: one reuses the core `file_naming` checker, one uses the pack's checker. |

See [docs/create-a-pack.md](../../docs/create-a-pack.md) for the full guide.
