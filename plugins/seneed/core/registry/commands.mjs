// Public command surface and argument routing for the /seneed:* commands.
// Skills call `seneed route <group> <args...>` first, so argument handling is
// deterministic, testable and identical for every technology.
import { closest } from '../utilities/naming.mjs';
import { SEVERITIES } from '../utilities/toolkit.mjs';

// Where files are saved for one run, or from now on (core/project/output.mjs).
const LOCATION_FLAGS = ['--output', '--save-default', '--overwrite', '--allow-outside'];
const VALUE_FLAGS = ['min-severity', 'base', 'output', 'by', 'fail-on', 'as', 'name', 'describe', 'input', 'file', 'rules'];
const REPEATABLE_FLAGS = ['file'];

/**
 * status: "available" = implemented; "planned" = recognised but not implemented
 * in this release (the router says so explicitly instead of running something else).
 */
export const COMMANDS = {
  init: {
    summary: 'Initialize Seneed DevKit for the current project (detect stack, propose standards).',
    operations: {
      _default: { summary: 'Detect the project and propose configuration and standards for approval.', status: 'available' },
    },
    flags: ['--force', '--dry-run'],
    examples: ['/seneed:init'],
  },
  scan: {
    summary: 'Analyze the project and refresh the generated indexes in .seneed/index.',
    operations: { _default: { summary: 'Full project scan.', status: 'available' } },
    examples: ['/seneed:scan'],
  },
  sync: {
    summary: 'Update project knowledge incrementally since the last successful analysis.',
    operations: { _default: { summary: 'Incremental sync, falling back to a full scan when unreliable.', status: 'available' } },
    examples: ['/seneed:sync'],
  },
  config: {
    summary: 'View, validate and approve configuration and standards.',
    operations: {
      list: { summary: 'List every setting with its value, default and allowed values.', status: 'available' },
      show: { summary: 'Show the effective configuration, standards and registered packs.', status: 'available' },
      validate: { summary: 'Validate .seneed/config.yaml and .seneed/standards.yaml against the schemas.', status: 'available' },
      approve: { summary: 'Mark the proposed standards as approved (after you have reviewed them).', status: 'available' },
      baseline: { summary: 'Record the current deterministic findings as known issues, so reviews show only new ones (--force replaces an existing baseline).', status: 'available' },
      get: { summary: 'Read one configuration value: config get review.minimum_severity', status: 'available', args: ['key'] },
      set: { summary: 'Set one configuration value: config set output.docs documentation', status: 'available', args: ['key', 'value'] },
      reset: { summary: 'Restore one setting to its default: config reset output.docs', status: 'available', args: ['key'] },
    },
    defaultOperation: 'show',
    flags: ['--by', '--force'],
    examples: ['/seneed:config', '/seneed:config validate', '/seneed:config approve', '/seneed:config baseline', '/seneed:config list', '/seneed:config set output.docs documentation', '/seneed:config reset output.docs'],
  },
  help: {
    summary: 'Show commands, usage examples and the registered engineering packs.',
    operations: { _default: { summary: 'Show help (optionally for one command: /seneed:help review).', status: 'available' } },
    examples: ['/seneed:help', '/seneed:help review'],
  },
  review: {
    summary: 'Review code changes against approved standards (read-only).',
    scopes: {
      auto: { summary: 'Finds what to review: the open pull request and its target, or your branch and its closest base (default).', args: [] },
      local: { summary: 'Staged, unstaged and relevant untracked changes.', args: [] },
      staged: { summary: 'Only staged changes.', args: [] },
      pr: { summary: 'A pull request (GitHub, Azure DevOps) or merge request (GitLab), by number or link: review pr 125', args: ['number'] },
      branch: { summary: 'Your branch against a base (branch develop), or any branch against any base (branch feature/login against develop).', args: ['base'] },
      compare: { summary: 'Any two branches, tags or commits: review compare develop feature/login, or develop..feature/login', args: ['from'] },
      commit: { summary: 'One commit: review commit a1b2c3d', args: ['commit'] },
      last: { summary: 'The last commits of your branch: review last 3', args: ['count'] },
      since: { summary: 'Everything committed since a tag, branch or commit: review since v1.4.0', args: ['ref'] },
      feature: { summary: 'All files of a feature: review feature orders', args: ['name'] },
      file: { summary: 'One file: review file lib/main.dart', args: ['path'] },
      dir: { summary: 'One directory: review dir lib/features/orders', args: ['path'] },
      all: { summary: 'The entire project with every check category.', args: [] },
    },
    filters: {
      style: { summary: 'Naming, formatting and file structure.', categories: ['naming', 'formatting', 'structure', 'static_analysis'] },
      architecture: { summary: 'Layering, dependency and placement rules.', categories: ['architecture', 'structure'] },
      business: { summary: 'Business rules and workflows from approved knowledge.', categories: ['business'] },
      security: { summary: 'Secrets, sensitive files and security risks.', categories: ['security'] },
      performance: { summary: 'Performance and resource-management risks.', categories: ['performance'] },
      api: { summary: 'API integration and contract usage.', categories: ['api'] },
      tests: { summary: 'Missing or weak tests.', categories: ['tests'] },
      accessibility: { summary: 'Labels and descriptions for screen readers.', categories: ['accessibility'] },
      translations: { summary: 'Missing translations and fixed texts.', categories: ['localization'] },
    },
    examples: [
      '/seneed:review',
      '/seneed:review local',
      '/seneed:review style',
      '/seneed:review pr 125',
      '/seneed:review pr 125 architecture',
      '/seneed:review branch develop security',
      '/seneed:review branch feature/login against develop',
      '/seneed:review compare v1.4.0 v1.5.0',
      '/seneed:review commit a1b2c3d',
      '/seneed:review last 3',
      '/seneed:review feature orders',
      '/seneed:review file lib/main.dart',
      '/seneed:review all',
    ],
  },
  docs: {
    summary: 'Generate developer, business, technical, onboarding and feature documentation.',
    operations: {
      dev: { summary: 'Developer documentation (setup, structure, architecture, standards).', status: 'available' },
      business: { summary: 'Business documentation (features, roles, workflows, rules).', status: 'available' },
      tech: { summary: 'Technical documentation (architecture, data flow, integrations).', status: 'available' },
      onboarding: { summary: 'Onboarding guide for new developers.', status: 'available' },
      feature: { summary: 'Documentation for one feature: docs feature orders', status: 'available', args: ['name'] },
      all: { summary: 'Every applicable documentation workflow.', status: 'available' },
      update: { summary: 'Update generated documentation, preserving manual content.', status: 'available' },
    },
    savesFiles: true,
    flags: ['--force', ...LOCATION_FLAGS],
    examples: ['/seneed:docs dev', '/seneed:docs feature orders', '/seneed:docs all', '/seneed:docs update', '/seneed:docs dev --output documentation'],
  },
  api: {
    summary: 'Extract, document, compare and validate APIs.',
    operations: {
      scan: { summary: 'Extract APIs from source code into .seneed/index/api.json (plus a snapshot).', status: 'available' },
      openapi: { summary: 'Generate openapi.json (OpenAPI 3.0.3) in docs/api.', status: 'available', savesFiles: true },
      swagger: { summary: 'Generate the reusable Swagger UI explorer in docs/api.', status: 'available', savesFiles: true },
      postman: { summary: 'Generate a Postman collection and environment.', status: 'available', savesFiles: true },
      import: { summary: 'Import an OpenAPI/Swagger/Postman file: api import <file> --as baseline|new_version|proposed|reference', status: 'available', args: ['path'] },
      diff: { summary: 'Compare two API sources: api diff [from] [to] (source, baseline, latest, <contract>, <file>, rev:<ref>, snapshot:<name>)', status: 'available', optionalArgs: ['from', 'to'] },
      breaking: { summary: 'Breaking and potentially breaking changes, with migrations: api breaking [from] [to]', status: 'available', optionalArgs: ['from', 'to'] },
      impact: { summary: 'Source files and features affected by API changes: api impact [from] [to]', status: 'available', optionalArgs: ['from', 'to'] },
      changelog: { summary: "What's New document for an API change: api changelog [from] [to]", status: 'available', savesFiles: true, optionalArgs: ['from', 'to'] },
      backend: { summary: "Compare the app's calls with the code of its backend: api backend [folder]", status: 'available', optionalArgs: ['folder'] },
      graphql: { summary: 'GraphQL operations, checked against the schema in the project.', status: 'available' },
      validate: { summary: 'Validate OpenAPI, Postman, contracts and the API index (or one file).', status: 'available', optionalArgs: ['path'] },
    },
    flags: ['--as', '--name', '--force', ...LOCATION_FLAGS],
    examples: ['/seneed:api scan', '/seneed:api swagger', '/seneed:api import backend/openapi.yaml --as new_version', '/seneed:api diff baseline latest', '/seneed:api breaking', '/seneed:api backend ../server', '/seneed:api graphql', '/seneed:api impact', '/seneed:api changelog'],
  },
  ui: {
    summary: "Extract the project's UI: colors, fonts, styles, spacing, icons, themes and every screen.",
    operations: {
      scan: { summary: 'Colors, fonts, text styles, spacing, themes, icons and UI problems found in the source.', status: 'available' },
      screens: { summary: 'Every screen with its file, feature, route and the screens it opens.', status: 'available' },
      screen: { summary: 'Full details of one screen: ui screen OrderListPage', status: 'available', args: ['name'] },
      compare: { summary: 'Compare the app with its Figma design or design tokens: ui compare design.json', status: 'available', args: ['file'] },
      report: { summary: 'Write the design guide, design-tokens.json and a visual page in docs/ui.', status: 'available', savesFiles: true },
    },
    flags: [...LOCATION_FLAGS],
    examples: ['/seneed:ui scan', '/seneed:ui screens', '/seneed:ui screen OrderListPage', '/seneed:ui compare design/tokens.json', '/seneed:ui report', '/seneed:ui report --output design/mobile'],
  },
  plan: {
    summary: 'Prepare a new feature: collect the details, get your approval, write the final plan.',
    operations: {
      new: { summary: 'Start planning a feature: plan new "cancel order"', status: 'available', args: ['name'], rest: 'name', savesFiles: true },
      list: { summary: 'Every feature plan and its state.', status: 'available' },
      resume: { summary: 'Continue a plan: what is decided, what is missing, what to do next.', status: 'available', args: ['name'] },
      update: { summary: 'Record details from the discussion: plan update <name> --input <details.json>', status: 'available', args: ['name'] },
      review: { summary: 'Write the full details for approval (only when nothing is missing).', status: 'available', args: ['name'] },
      changes: { summary: 'Request changes: plan changes <name> "make the reason optional"', status: 'available', args: ['name', 'text'], rest: 'text' },
      approve: { summary: 'Approve the reviewed details (your decision only).', status: 'available', args: ['name'] },
      finalize: { summary: 'Write the final plan from tasks: plan finalize <name> --input <tasks.json>', status: 'available', args: ['name'] },
    },
    flags: ['--describe', '--file', '--input', '--by', ...LOCATION_FLAGS],
    examples: ['/seneed:plan new "cancel order"', '/seneed:plan resume cancel-order', '/seneed:plan approve cancel-order', '/seneed:plan list'],
  },
  test: {
    summary: 'Find classes, screens and business rules without tests, and prepare the missing tests.',
    operations: {
      scan: { summary: 'What has no test yet, the most important first (default).', status: 'available' },
      changes: { summary: 'The missing tests of your pull request or branch, found by itself: test changes, test changes pr 42', status: 'available', savesFiles: true, rest: 'target' },
      feature: { summary: 'The same for one feature: test feature orders', status: 'available', args: ['name'] },
      report: { summary: 'Write a report with check boxes, the progress and the next steps in docs/tests.', status: 'available', savesFiles: true },
    },
    defaultOperation: 'scan',
    flags: [...LOCATION_FLAGS],
    examples: ['/seneed:test', '/seneed:test changes', '/seneed:test feature orders', '/seneed:test report'],
  },
  upgrade: {
    summary: 'Plan an upgrade (target SDK, Gradle plugin, Kotlin, iOS SDK, Swift, Flutter). Changes nothing.',
    operations: {
      check: { summary: 'The versions of this project and what can be upgraded (default).', status: 'available' },
      plan: { summary: 'Write a plan that is ready to implement: upgrade plan target-sdk 37', status: 'available', args: ['target'], optionalArgs: ['version'], savesFiles: true },
    },
    defaultOperation: 'check',
    flags: ['--input', ...LOCATION_FLAGS],
    examples: ['/seneed:upgrade', '/seneed:upgrade plan target-sdk', '/seneed:upgrade plan agp 9.0', '/seneed:upgrade plan swift 6', '/seneed:upgrade plan flutter 3.44'],
  },
  release: {
    summary: 'Check the app before it is published: store rules, permissions, privacy, signing, leftovers.',
    operations: {
      check: { summary: 'Problems to fix, warnings, and what only you can confirm (default).', status: 'available' },
      report: { summary: 'Write a report with the decision, check boxes and the next steps in docs/release, for each version.', status: 'available', savesFiles: true },
    },
    defaultOperation: 'check',
    flags: [...LOCATION_FLAGS],
    examples: ['/seneed:release', '/seneed:release report'],
  },
};

export const PUBLIC_COMMANDS = Object.keys(COMMANDS);

function error(group, message, suggestion = null) {
  return { status: 'error', group, message, suggestion };
}

function menu(group, message) {
  const c = COMMANDS[group];
  return {
    status: 'menu',
    group,
    message,
    operations: Object.entries(c.operations ?? {})
      .filter(([k]) => k !== '_default')
      .map(([k, v]) => ({ name: k, summary: v.summary, status: v.status })),
    examples: c.examples,
  };
}

/** Splits a raw argument string, honouring simple quotes: file "lib/my file.dart" */
export function tokenize(argString) {
  // An argv array is already tokenized by the shell; a single string (e.g. $ARGUMENTS passed quoted) is split here.
  if (Array.isArray(argString)) return argString.length === 1 ? tokenize(argString[0]) : argString.map(String);
  const tokens = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(argString ?? ''))) !== null) tokens.push(m[1] ?? m[2] ?? m[3]);
  return tokens;
}

function splitFlags(tokens) {
  const flags = {};
  const rest = [];
  const put = (k, v) => {
    if (REPEATABLE_FLAGS.includes(k)) (flags[k] ??= []).push(v);
    else flags[k] = v;
  };
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.startsWith('--')) {
      const [k, v] = t.slice(2).split(/=(.*)/s);
      if (v !== undefined) put(k, v);
      else if (tokens[i + 1] && !tokens[i + 1].startsWith('--') && VALUE_FLAGS.includes(k)) put(k, tokens[++i]);
      else put(k, true);
    } else rest.push(t);
  }
  return { flags, rest };
}

const JOINERS = new Set(['against', 'vs', 'versus', 'with', 'into', 'to', 'onto', 'and']);
const PR_LINK = /^https?:\/\/\S+?\/(?:pull|pulls|merge_requests|pull-requests|pullrequest)\/(\d+)(?:[/?#]\S*)?$/i;

/** Natural forms become scopes: #125, a pull request link, develop..feature, mr 12 */
function expandReview(tokens) {
  return tokens.flatMap((t, i) => {
    const before = tokens[i - 1]?.toLowerCase();
    if (['pr', 'mr', 'commit', 'branch', 'compare', 'since', 'feature', 'file', 'dir'].includes(before)) return [t];
    if (PR_LINK.test(t) || /^#\d+$/.test(t)) return ['pr', t];
    if (/^[^.\s][^\s]*?\.{2,3}[^.\s/][^\s]*$/.test(t) && !/^\.|\/\.\./.test(t)) return ['compare', t];
    return [t.toLowerCase() === 'mr' ? 'pr' : t];
  });
}

function routeReview(given, flags) {
  const tokens = expandReview(given);
  const spec = COMMANDS.review;
  // A mistyped severity must not turn a CI gate into one that always passes.
  for (const k of ['fail-on', 'min-severity']) {
    if (flags[k] !== undefined && !SEVERITIES.includes(flags[k])) return error('review', `--${k} must be one of: ${SEVERITIES.join(', ')}${flags[k] === true ? '' : ` (got "${flags[k]}")`}.`);
  }
  if (flags.rules === true) return error('review', '--rules needs a value: saved, none, or a file with rules.');
  if (flags.deep && flags.fast) return error('review', 'Use --deep or --fast, not both.');
  if (flags['save-rules'] && (flags.rules === undefined || ['saved', 'none'].includes(flags.rules))) return error('review', '--save-rules needs the file to save: --rules <file> --save-rules');
  let scope = null;
  const params = {};
  const filters = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].toLowerCase();
    if (spec.scopes[t]) {
      if (scope) return error('review', `Only one review scope can be given (got "${scope}" and "${t}").`);
      scope = t;
      for (const a of spec.scopes[t].args) {
        const v = tokens[i + 1];
        if (v === undefined || spec.filters[v?.toLowerCase()] || spec.scopes[v?.toLowerCase()]) {
          return error('review', `"review ${t}" needs a ${a}. ${spec.scopes[t].summary}`);
        }
        params[a] = v;
        i++;
      }
      if (t === 'pr') params.number = params.number.match(PR_LINK)?.[1] ?? params.number;
      // branch feature/login against develop · compare develop feature/login · compare develop..feature/login
      const range = t === 'compare' ? params.from.match(/^(.+?)\.{2,3}(.+)$/) : null;
      if (range) [params.from, params.to] = [range[1], range[2]];
      else if (['branch', 'compare', 'pr'].includes(t)) {
        const joined = JOINERS.has(tokens[i + 1]?.toLowerCase());
        const other = tokens[i + (joined ? 2 : 1)];
        const isRef = other !== undefined && !spec.filters[other.toLowerCase()] && !spec.scopes[other.toLowerCase()];
        if (joined && !isRef) return error('review', `Name the branch to compare with after "${tokens[i + 1]}".`);
        if (isRef && (joined || t === 'compare')) {
          if (t === 'branch') [params.head, params.base] = [params.base, other];
          else if (t === 'pr') params.base = other;
          else params.to = other;
          i += joined ? 2 : 1;
        }
      }
      const ref = [params.base, params.head, params.from, params.to, params.commit, params.ref].find((x) => typeof x === 'string' && x.startsWith('-'));
      if (ref) return error('review', `"${ref}" is not a branch, tag or commit.`);
      if (t === 'last' && !/^[1-9]\d{0,3}$/.test(params.count)) return error('review', `"review last" needs a number of commits, for example: /seneed:review last 3`);
      if (t === 'last') params.count = Number(params.count);
      if (t === 'pr' && !/^#?\d+$/.test(params.number)) {
        return error('review', `"${params.number}" is not a pull request number. Example: /seneed:review pr 125`);
      }
      if (t === 'pr') params.number = Number(params.number.replace('#', ''));
    } else if (spec.filters[t]) {
      if (!filters.includes(t)) filters.push(t);
    } else if (t === 'project') {
      scope = 'all';
    } else {
      const s = closest(t, [...Object.keys(spec.scopes), ...Object.keys(spec.filters)]);
      return error(
        'review',
        `Unsupported review argument "${tokens[i]}". Scopes: ${Object.keys(spec.scopes).join(', ')}. Filters: ${Object.keys(spec.filters).join(', ')}.`,
        s ? `/seneed:review ${s}${spec.scopes[s]?.args.length ? ' <' + spec.scopes[s].args[0] + '>' : ''}` : null,
      );
    }
  }
  return {
    status: 'ok',
    group: 'review',
    operation: scope ?? 'default',
    params,
    filters,
    flags,
    implemented: true,
  };
}

function routeOperations(group, tokens, flags) {
  const c = COMMANDS[group];
  const ops = c.operations;
  if (ops._default && Object.keys(ops).length === 1) {
    if (group === 'help') return { status: 'ok', group, operation: 'default', params: { topic: tokens[0] ?? null }, flags, implemented: true };
    if (tokens.length) {
      return error(group, `/seneed:${group} takes no arguments (got "${tokens.join(' ')}").`, `/seneed:${group}`);
    }
    return { status: 'ok', group, operation: 'default', params: {}, flags, implemented: true };
  }
  if (tokens.length === 0) {
    if (c.defaultOperation) return { status: 'ok', group, operation: c.defaultOperation, params: {}, flags, implemented: true };
    return menu(group, `Choose an operation for /seneed:${group}.`);
  }
  const [op, ...rest] = tokens;
  const def = ops[op.toLowerCase()];
  if (!def) {
    const s = closest(op.toLowerCase(), Object.keys(ops));
    return error(group, `Unsupported operation "${op}" for /seneed:${group}. Supported: ${Object.keys(ops).join(', ')}.`, s ? `/seneed:${group} ${s}` : null);
  }
  const params = {};
  const required = def.args ?? [];
  for (let i = 0; i < required.length; i++) {
    if (rest[i] === undefined) return error(group, `"/seneed:${group} ${op}" needs a ${required[i]}. ${def.summary}`);
    params[required[i]] = rest[i];
  }
  (def.optionalArgs ?? []).forEach((a, i) => {
    if (rest[required.length + i] !== undefined) params[a] = rest[required.length + i];
  });
  // A name or sentence may be typed without quotes: plan new cancel order
  if (def.rest) params[def.rest] = rest.slice(Math.max(0, required.length - 1)).join(' ');
  const extra = def.rest ? [] : rest.slice(required.length + (def.optionalArgs?.length ?? 0));
  if (extra.length) return error(group, `Unexpected extra arguments for "/seneed:${group} ${op}": ${extra.join(' ')}`);
  if (!c.savesFiles && !def.savesFiles && (flags.output !== undefined || flags['save-default'])) {
    return error(group, `"/seneed:${group} ${op}" writes no files for you to place, so --output does not apply.`);
  }
  if (flags['save-default'] && (flags.output === undefined || flags.output === true)) return error(group, '--save-default needs the folder: --output <folder> --save-default');
  const implemented = def.status === 'available';
  return {
    status: implemented ? 'ok' : 'planned',
    group,
    operation: op.toLowerCase(),
    params,
    flags,
    implemented,
    message: implemented ? undefined : `"/seneed:${group} ${op}" is recognised but not implemented in this release (roadmap phase ${def.phase}). Nothing was executed.`,
  };
}

/** Routes a public command invocation. Never guesses: unknown input returns an error with a suggestion. */
export function route(group, args) {
  if (!COMMANDS[group]) {
    const s = closest(group, PUBLIC_COMMANDS);
    return error(group, `Unknown command "/seneed:${group}".`, s ? `/seneed:${s}` : '/seneed:help');
  }
  const { flags, rest } = splitFlags(tokenize(args));
  if (flags.replace && flags['new-version']) return error(group, 'Use --replace or --new-version, not both.');
  if (group === 'review') return routeReview(rest, flags);
  return routeOperations(group, rest, flags);
}
