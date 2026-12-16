// The platform adapter interface. Adapters are capability-based: an adapter
// implements only the methods for the capabilities its technology.yaml declares
// as "supported" or "partial". Everything else resolves to an explicit
// "unsupported" result through Registry.invoke().
//
// Spec name                  -> method                  -> capability
// detect_project             -> detectProject           -> project_detection   (always required)
// scan_structure             -> scanStructure           -> project_analysis
// detect_architecture        -> detectArchitecture      -> project_analysis
// detect_dependencies        -> detectDependencies      -> project_analysis
// detect_conventions         -> detectConventions       -> convention_detection
// identify_features          -> identifyFeatures        -> feature_detection
// identify_components        -> identifyComponents      -> project_analysis
// extract_api_endpoints      -> extractApiEndpoints     -> api_extraction
// extract_models             -> extractModels           -> model_extraction
// extract_ui                 -> extractUi               -> ui_extraction
// run_static_checks          -> runStaticChecks         -> static_analysis
// resolve_source_references  -> resolveSourceReferences -> project_analysis
// generate_platform_context  -> generatePlatformContext -> documentation
// (review helpers)           -> extractImports, classifyFile, ownsFile -> code_review

export const ADAPTER_METHODS = {
  detectProject: { requiredFor: 'project_detection', doc: '(ctx) => Component[]: technology roots found under ctx.projectRoot.' },
  scanStructure: { requiredFor: 'project_analysis', doc: '(ctx, component) => { source_roots, modules, layers, generated }' },
  detectArchitecture: { requiredFor: null, doc: '(ctx, component) => { pattern, organization, evidence, confidence }' },
  detectDependencies: { requiredFor: null, doc: '(ctx, component) => { declared: [], categories: { networking: [...] } }' },
  detectConventions: { requiredFor: 'convention_detection', doc: '(ctx, component) => proposed standards with provenance' },
  identifyFeatures: { requiredFor: 'feature_detection', doc: '(ctx, component) => [{ id, name, paths }]' },
  identifyComponents: { requiredFor: null, doc: '(ctx, component, files) => [{ file, name, role, layer }]' },
  extractApiEndpoints: { requiredFor: 'api_extraction', doc: '(ctx, component) => normalized endpoints' },
  extractModels: { requiredFor: 'model_extraction', doc: '(ctx, component) => normalized models' },
  extractUi: { requiredFor: 'ui_extraction', doc: '(ctx, component) => UiFacts (core/utilities/ui.mjs): style values, screens, navigation' },
  runStaticChecks: { requiredFor: 'static_analysis', doc: '(ctx, component, files) => { checks, findings }' },
  resolveSourceReferences: { requiredFor: null, doc: '(ctx, symbol) => [{ file, line }]' },
  generatePlatformContext: { requiredFor: null, doc: '(ctx, component) => markdown for AI agents' },
  documentationFacts: { requiredFor: 'documentation', doc: '(ctx, component) => { prerequisites, commands, environment, debugging, notes }' },
  ownsFile: { requiredFor: 'code_review', doc: '(relPath, component) => boolean: file belongs to this technology' },
  extractImports: { requiredFor: null, doc: '(content, relPath, ctx) => [{ line, raw, target, external }]' },
  platformVersions: { requiredFor: null, doc: '(ctx, component) => { target_sdk: 36, ... }: versions that upgrades.yaml and the release check refer to' },
  isTestFile: { requiredFor: null, doc: '(relPath) => boolean: the file holds tests' },
  testPathFor: { requiredFor: null, doc: '(relPath, declaration, { tests, component }) => where a test for the declaration belongs' },
  codeViews: { requiredFor: null, doc: '(text, relPath) => { code, strings } | null: the source without comments and strings, and without comments only, for code_pattern rules' },
  namesDirectory: { requiredFor: null, doc: '(dir) => false when the directory naming rule does not apply to this directory' },
  linksByType: { requiredFor: null, doc: 'true when files use each other without importing a file (Kotlin, Swift): documents link them by type name' },
  classifyFile: { requiredFor: null, doc: '(content, relPath) => { declarations: [{ name, kind, line, extends }], roles: [] }' },
};

export const CAPABILITY_METHODS = {
  detectProject: 'project_detection',
  scanStructure: 'project_analysis',
  detectArchitecture: 'project_analysis',
  detectDependencies: 'project_analysis',
  identifyComponents: 'project_analysis',
  resolveSourceReferences: 'project_analysis',
  detectConventions: 'convention_detection',
  identifyFeatures: 'feature_detection',
  extractApiEndpoints: 'api_extraction',
  extractModels: 'model_extraction',
  extractUi: 'ui_extraction',
  runStaticChecks: 'static_analysis',
  generatePlatformContext: 'documentation',
  documentationFacts: 'documentation',
  ownsFile: 'code_review',
  extractImports: 'code_review',
  classifyFile: 'code_review',
};
