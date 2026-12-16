# Create an engineering pack

Walkthrough based on the working example in [examples/custom-pack](../examples/custom-pack).

1. **Manifest**: `my-pack/pack.yaml`

   ```yaml
   schema_version: 1
   id: backend            # lowercase id
   name: Backend Engineering
   version: 0.1.0
   description: NestJS and Laravel support
   domain: backend
   technologies: [nestjs]
   capabilities: [project_detection, code_review]
   shared_rules: shared/rules   # optional
   requires_toolkit: 0.1.0      # optional
   ```

2. **Technology descriptor**: `my-pack/nestjs/technology.yaml` (adapter, languages,
   `source_extensions`, capability statuses, `rules`, optional `defaults`, `agents`,
   `generated_files`, `review_skip_files`, `tools`). The directory name must equal `id`.

3. **Adapter**: see [create-an-adapter.md](create-an-adapter.md).

4. **Rules**: `my-pack/nestjs/rules/*.yaml`. Reuse core checkers (`file_naming`,
   `role_suffix`, `forbidden_suffix`, `class_naming`, `rename_consistency`, `layer_dependency`,
   `role_placement`, `directory_naming`, `secret_pattern`, `sensitive_file`, `data_file_syntax`,
   `duplicate_content`, `ai_instruction`, `code_pattern` for calls or settings a rule forbids) or contribute your own through `adapter.checkers`.

   ```yaml
   rules:
     - id: NESTJS-NAMING-001
       name: Controller file naming
       description: Controllers end with .controller.ts
       category: naming
       severity: medium
       enforcement: deterministic
       applies_to: { technologies: [nestjs], files: ["src/**/*.ts"] }
       check: { type: role_suffix, standards_key: naming.suffixes }
       examples: { valid: [orders.controller.ts], invalid: [orders.ts] }
       version: 1.0.0
   ```

   AI-assisted rules use `enforcement: ai_assisted` and a `guidance` text. Reviewer agents
   receive them in the context bundle.

5. **Register**: in a project, `packs.external: [path/to/my-pack]`; to ship it with the
   toolkit, place it under `plugins/seneed/packs/` and run
   `node plugins/seneed/scripts/sync-pack-agents.mjs`.

6. **Verify**: `seneed.mjs help` lists it, `seneed.mjs selftest` passes, `config validate`
   shows no pack errors.

7. **Test**: copy the pattern in `tests/unit/registry.test.mjs` ("an external pack registers
   without changing the core") and `tests/integration/review.test.mjs` ("custom pack reviews its
   own technology end to end").

Pack code runs on developer machines and CI: only register packs you trust.
