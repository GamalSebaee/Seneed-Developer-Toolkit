# Create a technology adapter

An adapter is an ES module whose default export implements the methods for the capabilities its
`technology.yaml` declares. Reference: `plugins/seneed/core/registry/adapter-interface.mjs`.

```js
export default {
  id: 'nestjs',            // must equal technology.yaml id
  version: '0.1.0',        // recorded in indexes and reports

  // required: return components found in the project
  detectProject(ctx) {
    // ctx: { projectRoot, files: [posix relative paths], read(rel), exists(rel) }
    return [{ technology: 'nestjs', root: '.', role: 'application', name: 'api', confidence: 'high', evidence: ['nest-cli.json'], claims: [] }];
  },

  ownsFile(rel, component) { return rel.endsWith('.ts'); },          // code_review
  classifyFile(content, rel) { return { declarations: [], roles: [], primary_role: null, primary_declaration: null }; },
  extractImports(content, rel, { component, projectRoot }) { return [{ line: 1, raw: './x', target: 'src/x', external: false }]; },
  detectConventions(ctx, component) { return { naming: {}, structure: {}, architecture: {}, provenance: {}, evidence: {} }; },
  identifyFeatures(ctx, component) { return [{ id: 'orders', name: 'orders', paths: ['src/orders'] }]; },
  scanStructure(ctx, component) { return {}; },
  detectArchitecture(ctx, component) { return { pattern: 'modular', organization: 'feature_first', confidence: 'medium', evidence: [] }; },
  detectDependencies(ctx, component) { return { categories: {}, primary: {} }; },
  extractUi(ctx, component) { return facts; },          // a UiFacts (core/utilities/ui.mjs); capability ui_extraction
  runStaticChecks(ctx, component, files, { categories }) { return { checks: [], findings: [] }; },
  generatePlatformContext(ctx, component) { return 'text for AI agents'; },
  checkers: { /* optional custom deterministic checkers */ },
};
```

Guidelines:

- **Capability-based.** Implement only what you declare. Missing capabilities resolve to
  explicit `unsupported` results, never errors.
- **Claims.** If your technology generates host folders (as Flutter does with `android/` and
  `ios/`), list them in `claims` so other adapters mark them `embedded_host`.
- **Parsing.** Strip comments and strings before matching (see `core/utilities/source.mjs` and
  the Dart scanner). Do not rely on regular expressions over raw source.
- **Safety.** Never run project code: build tools, test runners, Gradle and xcodebuild execute
  project scripts. Run only read-only analyzers through `core/execution/tools.mjs` `runTool()`,
  and report a missing tool as a `skipped` check.
- **Provenance.** Conventions you measure are `detected`; conventions you propose from a pattern
  are `inferred`. Never mark anything `approved`.
- External packs must be self-contained (do not import Seneed core files by relative path).
