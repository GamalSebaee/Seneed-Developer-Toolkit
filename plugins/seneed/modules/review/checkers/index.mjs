// Built-in deterministic checkers. A rule binds to a checker by `check.type`;
// technology specifics (imports, declarations, roles) come from the adapter, so
// the same checker serves Flutter, Android, iOS and future packs.
//
// Checker contract:
//   run({ rule, state, files, env }) => FindingDraft[]
//   files: [{ path, change, technology }]
//   env:   helpers provided by the review engine (see engine.mjs `makeEnv`).
import { satisfiesCase, toCase, splitFileName } from '../../../core/utilities/naming.mjs';
import { findSecrets, redact, SENSITIVE_FILE_GLOBS } from '../../../core/utilities/redact.mjs';
import { matchAny } from '../../../core/utilities/glob.mjs';
import { getPath } from '../../../core/configuration/config.mjs';
import { parseYaml, sha256 } from '../../../core/utilities/fs.mjs';
import { stripCLike, lineAt } from '../../../core/utilities/source.mjs';
import { balanced } from '../../../core/utilities/calls.mjs';
import { translationGroups, translationGaps } from '../../../core/utilities/translations.mjs';
import { YAML } from '../../../scripts/vendor/deps.mjs';

const NEW_STATUSES = new Set(['added', 'untracked', 'renamed', 'copied']);

/** true = introduced, false = pre-existing, null = no baseline (non-diff scope). */
export function introducedForPath(change) {
  if (change.status === 'unchanged') return null;
  return NEW_STATUSES.has(change.status);
}

function lineText(content, line) {
  return (content ?? '').split(/\r?\n/)[line - 1] ?? '';
}

function namingStyle(rule, state, env, tech) {
  if (state.options.ignore_standards) return state.options.pattern;
  const key = rule.check.standards_key;
  return (key && getPath(env.standardsFor(tech), key)) ?? state.options.pattern ?? null;
}

function fileBase(relPath, state) {
  let { base } = splitFileName(relPath);
  for (const s of state.options.strip_suffixes ?? []) if (base.endsWith(s)) base = base.slice(0, -s.length);
  return base;
}

function nameSatisfies(relPath, style, state) {
  const { file } = splitFileName(relPath);
  if (file.startsWith('.') || matchAny(state.options.ignore_files, relPath)) return true;
  const base = fileBase(relPath, state);
  const parts = state.options.allow_plus_extension ? base.split('+') : [base];
  // Type+Category: the category may also start in lower case (String+trimmed.swift).
  return parts.every((p, i) => satisfiesCase(p, style) || (i > 0 && satisfiesCase(p, 'camelCase')));
}

function suggestName(relPath, style, state) {
  const { ext } = splitFileName(relPath);
  const base = fileBase(relPath, state);
  const parts = state.options.allow_plus_extension ? base.split('+') : [base];
  return parts.map((p) => toCase(p, style)).join('+') + ext;
}

const ROLE_WORDS = new Set(['screen', 'page', 'view', 'repo', 'repository', 'datasource', 'source', 'usecase', 'manager', 'controller', 'model', 'dto', 'bloc', 'cubit', 'service', 'impl']);

function expectedRoleName(declaration, relPath, suffix) {
  const { dir } = splitFileName(relPath);
  const stem = suffix.replace(/\.[^.]+$/, '');
  if (/^[A-Z]/.test(suffix)) {
    const name = declaration ?? splitFileName(relPath).base;
    return `${dir ? dir + '/' : ''}${name.endsWith(stem) ? name : name.replace(/(?:Page|Screen|View|VC|VM|Repo|Model)$/, '') + stem}${suffix.slice(stem.length)}`;
  }
  let snake = toCase(declaration ?? splitFileName(relPath).base, 'snake_case');
  if (snake.endsWith(stem)) return `${dir ? dir + '/' : ''}${snake}${suffix.slice(stem.length)}`;
  const words = snake.split('_');
  while (words.length > 1 && ROLE_WORDS.has(words.at(-1))) words.pop();
  snake = words.join('_');
  return `${dir ? dir + '/' : ''}${snake}${suffix}`;
}

function endsWithSuffix(relPath, suffix) {
  const normalized = relPath.replace(/(?:_impl|Impl)(\.[^./]+)$/, '$1');
  return relPath.endsWith(suffix) || normalized.endsWith(suffix);
}

function layersOf(p, layers) {
  const segs = new Set(p.split('/'));
  return Object.entries(layers ?? {})
    .filter(([, list]) => list.some((s) => segs.has(s)))
    .map(([name]) => name);
}

export const BUILTIN_CHECKERS = {
  file_naming: {
    description: 'File name matches the approved case style.',
    run({ rule, state, files, env }) {
      const out = [];
      for (const f of files) {
        const style = namingStyle(rule, state, env, f.technology);
        if (!style || nameSatisfies(f.path, style, state)) continue;
        const expected = suggestName(f.path, style, state);
        out.push({
          file: f.path,
          line: null,
          title: 'File naming convention violation',
          description: `"${splitFileName(f.path).file}" does not follow the approved ${style} file naming.`,
          expected: style,
          actual: splitFileName(f.path).file,
          evidence: `File name: ${splitFileName(f.path).file}`,
          suggested_fix: `Rename to ${expected} (and update imports/references).`,
          introduced_by_change: introducedForPath(f.change),
        });
      }
      return out;
    },
  },

  directory_naming: {
    description: 'Directories introduced by the change match the approved directory style.',
    run({ rule, state, files, env }) {
      const out = [];
      const seen = new Set();
      for (const f of files) {
        const style = namingStyle(rule, state, env, f.technology);
        if (!style) continue;
        const root = env.componentRoot(f.path);
        const rel = root && root !== '.' ? f.path.slice(root.length + 1) : f.path;
        const segs = rel.split('/').slice(0, -1);
        let prefix = root && root !== '.' ? root : '';
        for (const seg of segs) {
          const dir = prefix ? `${prefix}/${seg}` : seg;
          prefix = dir;
          if (seg === 'res' || seg.startsWith('.')) break; // Android resource qualifiers and dot-dirs follow their own rules
          if (seen.has(dir) || satisfiesCase(seg, style) || env.adapter(f.technology)?.namesDirectory?.(dir) === false) continue;
          seen.add(dir);
          const existed = env.baseHasDir(dir);
          out.push({
            file: f.path,
            line: null,
            title: 'Directory naming convention violation',
            description: `Directory "${dir}" does not follow the approved ${style} directory naming.`,
            expected: style,
            actual: seg,
            evidence: `Directory: ${dir}`,
            suggested_fix: `Rename the directory to ${toCase(seg, style)}.`,
            introduced_by_change: f.change.status === 'unchanged' ? null : !existed,
          });
        }
      }
      return out;
    },
  },

  role_suffix: {
    description: 'Files whose main declaration has a known role end with the approved suffix.',
    run({ rule, state, files, env }) {
      const out = [];
      for (const f of files) {
        const suffixes = getPath(env.standardsFor(f.technology), rule.check.standards_key) ?? {};
        if (!Object.keys(suffixes).length) continue;
        const cls = env.classification(f.path);
        if (!cls?.primary_role) continue;
        const suffix = suffixes[cls.primary_role];
        if (!suffix || endsWithSuffix(f.path, suffix)) continue;
        let introduced = introducedForPath(f.change);
        if (f.change.status === 'modified') {
          const before = env.baseClassification(f.path);
          introduced = before?.primary_role !== cls.primary_role;
        }
        const expected = expectedRoleName(cls.primary_declaration, f.path, suffix);
        const decl = cls.declarations.find((d) => d.name === cls.primary_declaration);
        out.push({
          file: f.path,
          line: decl?.line ?? null,
          title: `Missing required "${suffix}" suffix for a ${cls.primary_role}`,
          description: `${cls.primary_declaration} is a ${cls.primary_role}; approved standards require ${cls.primary_role} files to end with ${suffix}.`,
          expected: `*${suffix}`,
          actual: splitFileName(f.path).file,
          evidence: decl ? lineText(env.content(f.path), decl.line).trim() : `Primary declaration: ${cls.primary_declaration}`,
          suggested_fix: `Rename to ${splitFileName(expected).file}.`,
          introduced_by_change: introduced,
        });
      }
      return out;
    },
  },

  forbidden_suffix: {
    description: 'File names do not use suffixes forbidden by the approved standards.',
    run({ rule, files, env }) {
      const out = [];
      for (const f of files) {
        const forbidden = getPath(env.standardsFor(f.technology), rule.check.standards_key) ?? [];
        const hit = forbidden.find((s) => f.path.toLowerCase().endsWith(s.toLowerCase()));
        if (!hit) continue;
        out.push({
          file: f.path,
          line: null,
          title: `Forbidden file suffix "${hit}"`,
          description: `Approved standards forbid the "${hit}" suffix.`,
          expected: 'An approved suffix for this component role',
          actual: splitFileName(f.path).file,
          evidence: `File name: ${splitFileName(f.path).file}`,
          suggested_fix: 'Rename the file using the approved suffix for its role (see naming.suffixes in .seneed/standards.yaml).',
          introduced_by_change: introducedForPath(f.change),
        });
      }
      return out;
    },
  },

  class_naming: {
    description: 'Type declarations use the approved style.',
    run({ rule, state, files, env }) {
      const out = [];
      for (const f of files) {
        const style = namingStyle(rule, state, env, f.technology) ?? 'PascalCase';
        const cls = env.classification(f.path);
        if (!cls) continue;
        const before = f.change.status === 'unchanged' ? null : new Set((env.baseClassification(f.path)?.declarations ?? []).map((d) => d.name));
        for (const d of cls.declarations) {
          if (['extension', 'function'].includes(d.kind)) continue;
          const name = d.name.replace(/^_+/, '').split('.').pop();
          if (!name || satisfiesCase(name, style)) continue;
          out.push({
            file: f.path,
            line: d.line,
            title: `Type name "${d.name}" is not ${style}`,
            description: `${d.kind} ${d.name} does not follow the approved ${style} type naming.`,
            expected: style,
            actual: d.name,
            evidence: lineText(env.content(f.path), d.line).trim(),
            suggested_fix: `Rename to ${d.name.startsWith('_') ? '_' : ''}${toCase(name, style)}.`,
            introduced_by_change: before ? !before.has(d.name) : null,
          });
        }
      }
      return out;
    },
  },

  rename_consistency: {
    description: 'A rename must not break naming rules the old name satisfied.',
    run({ state, files, env }) {
      const out = [];
      for (const f of files) {
        if (f.change.status !== 'renamed' || !f.change.old_path) continue;
        const std = env.standardsFor(f.technology);
        const style = std.naming?.files;
        const problems = [];
        if (style && nameSatisfies(f.change.old_path, style, state) && !nameSatisfies(f.path, style, state)) {
          problems.push(`the new name is not ${style}`);
        }
        const forbidden = std.naming?.forbidden_suffixes ?? [];
        const newForbidden = forbidden.find((s) => f.path.endsWith(s));
        if (newForbidden && !forbidden.some((s) => f.change.old_path.endsWith(s))) problems.push(`the new name uses the forbidden suffix ${newForbidden}`);
        const cls = env.classification(f.path);
        const suffix = cls?.primary_role ? std.naming?.suffixes?.[cls.primary_role] : null;
        if (suffix && endsWithSuffix(f.change.old_path, suffix) && !endsWithSuffix(f.path, suffix)) problems.push(`the ${suffix} suffix required for a ${cls.primary_role} was dropped`);
        if (!problems.length) continue;
        out.push({
          file: f.path,
          line: null,
          title: 'Inconsistent rename',
          description: `${f.change.old_path} was renamed to ${f.path}, but ${problems.join('; ')}. The project still compiles, but the name no longer matches approved conventions.`,
          expected: splitFileName(f.change.old_path).file + ' (or another name that satisfies the approved standards)',
          actual: splitFileName(f.path).file,
          evidence: `rename ${f.change.old_path} -> ${f.path}${f.change.similarity ? ` (${f.change.similarity}% similar)` : ''}`,
          suggested_fix: 'Revert the rename or choose a name that satisfies the approved naming rules.',
          introduced_by_change: true,
        });
      }
      return out;
    },
  },

  layer_dependency: {
    description: 'Imports respect approved architecture dependency restrictions.',
    run({ rule, files, env }) {
      const out = [];
      for (const f of files) {
        const arch = getPath(env.standardsFor(f.technology), rule.check.standards_key) ?? {};
        const forbidden = arch.forbidden_dependencies ?? [];
        if (!forbidden.length) continue;
        const srcLayers = layersOf(f.path, arch.layers);
        if (!srcLayers.length) continue;
        const imports = env.imports(f.path);
        if (!imports) continue;
        const baseImports = f.change.status === 'unchanged' ? null : new Set((env.baseImports(f.path) ?? []).map((i) => i.raw));
        for (const imp of imports) {
          for (const fd of forbidden) {
            if (!srcLayers.includes(fd.from)) continue;
            // "package:flutter/" and "android." are prefixes; "module:SwiftUI" names one module.
            const external = /[:/]|\.$/.test(fd.to) && !arch.layers?.[fd.to];
            const module = fd.to.match(/^module:(.+)$/)?.[1];
            const hit = module ? imp.raw.split('.')[0] === module : external ? imp.raw.startsWith(fd.to) : !imp.external && layersOf(imp.target, arch.layers).includes(fd.to);
            if (!hit) continue;
            out.push({
              file: f.path,
              line: imp.line,
              title: `Forbidden dependency: ${fd.from} → ${fd.to}`,
              description: `${f.path} (${fd.from} layer) imports ${imp.raw}${external ? '' : ` (${fd.to} layer)`}.${fd.reason ? ' ' + fd.reason : ''}`,
              expected: `No ${fd.from} → ${fd.to} dependency`,
              actual: `import ${imp.raw}`,
              evidence: lineText(env.content(f.path), imp.line).trim(),
              suggested_fix: fd.to === 'data_sources' ? 'Depend on a repository or use case instead of the data source.' : `Invert the dependency (depend on an abstraction owned by the ${fd.from} layer).`,
              introduced_by_change: baseImports ? !baseImports.has(imp.raw) : null,
            });
          }
        }
      }
      return out;
    },
  },

  role_placement: {
    description: 'Components live in the folders approved for their role.',
    run({ rule, files, env }) {
      const out = [];
      for (const f of files) {
        const placement = getPath(env.standardsFor(f.technology), rule.check.standards_key) ?? {};
        if (!Object.keys(placement).length) continue;
        const cls = env.classification(f.path);
        const allowed = cls?.primary_role ? placement[cls.primary_role] : null;
        if (!allowed || matchAny(allowed, f.path)) continue;
        out.push({
          file: f.path,
          line: null,
          title: `${cls.primary_role} placed outside its approved folder`,
          description: `${cls.primary_declaration} is a ${cls.primary_role}; approved standards place ${cls.primary_role} files in ${allowed.join(' or ')}.`,
          expected: allowed.join(' or '),
          actual: splitFileName(f.path).dir || '.',
          evidence: `Primary declaration: ${cls.primary_declaration} (${cls.primary_role})`,
          suggested_fix: `Move the file into a folder matching ${allowed[0]}.`,
          introduced_by_change: introducedForPath(f.change),
        });
      }
      return out;
    },
  },

  code_pattern: {
    description: 'Code does not use calls or settings listed by the rule (configuration.patterns).',
    run({ state, files, env }) {
      const out = [];
      for (const f of files) {
        if (matchAny(state.options.exclude, f.path)) continue;
        const text = env.content(f.path);
        if (text == null || text.includes('\0')) continue;
        const base = f.change.status === 'unchanged' ? null : env.baseContent(f.path) ?? '';
        const views = env.adapter(f.technology)?.codeViews?.(text, f.path) ?? patternViews(f.path, text);
        for (const p of state.options.patterns ?? []) {
          // project_has: the rule only makes sense in a project with such files, for example translations.
          if (p.project_has && !env.projectFiles.some((x) => matchAny(p.project_has, x))) continue;
          if (p.files && !matchAny(p.files, f.path)) continue;
          const code = p.strings ? views.strings : views.code;
          if ((p.only_if && !new RegExp(p.only_if).test(views.strings)) || (p.unless && new RegExp(p.unless).test(views.strings))) continue;
          for (const m of code.matchAll(new RegExp(p.regex, 'g'))) {
            // requires_before: the match only counts inside a certain construct, such as the label of a button.
            if (p.requires_before && !new RegExp(p.requires_before).test(code.slice(Math.max(0, m.index - 400), m.index))) continue;
            // unless_args: the call ending the match is fine when its arguments match.
            if (p.unless_args && new RegExp(p.unless_args).test(balanced(views.strings, m.index + m[0].length - 1).inner)) continue;
            // unless_before: a check just above, such as a test of SDK_INT, makes the call correct.
            if (p.unless_before && new RegExp(p.unless_before).test(views.code.slice(Math.max(0, m.index - (p.unless_before.endsWith('$') ? 200 : 600)), m.index))) continue;
            const line = lineAt(code, m.index + (m[0].length - m[0].trimStart().length));
            const source = lineText(text, line);
            out.push({
              ...(p.kind ? { kind: p.kind } : {}),
              file: f.path,
              line,
              title: p.title,
              description: p.description,
              expected: p.expected ?? p.fix,
              actual: m[0].trim().split('\n')[0].slice(0, 120),
              evidence: source.trim().slice(0, 300),
              suggested_fix: p.fix,
              introduced_by_change: base == null ? null : !base.includes(source),
            });
          }
        }
      }
      return out;
    },
  },

  missing_translations: {
    description: 'Every text of the main language exists in the other languages.',
    run({ files, env }) {
      const out = [];
      const changed = new Set(files.map((f) => f.path));
      for (const group of translationGroups(env.projectFiles)) {
        if (!group.files.some((x) => changed.has(x.path))) continue;
        for (const gap of translationGaps(group, (p) => env.content(p))) {
          const before = files.find((f) => f.path === gap.file || f.path === gap.source);
          const old = before?.change.status === 'unchanged' ? null : translationGaps(group, (p) => env.baseContent(p)).find((g) => g.language === gap.language)?.keys ?? [];
          const added = old ? gap.keys.filter((k) => !old.includes(k)) : [];
          out.push({
            file: gap.file,
            line: null,
            title: `${gap.keys.length} text(s) not translated to ${gap.language}`,
            description: `${gap.source} has text(s) that ${gap.language} does not: ${gap.keys.slice(0, 12).join(', ')}${gap.keys.length > 12 ? ` and ${gap.keys.length - 12} more` : ''}. People see the main language, or a missing text.`,
            expected: `Every text of ${gap.source} in ${gap.language}`,
            actual: `${gap.total - gap.keys.length} of ${gap.total} texts`,
            evidence: gap.keys.slice(0, 5).join(', '),
            suggested_fix: 'Add the translations, or mark a text that must stay the same as not translatable.',
            introduced_by_change: old ? added.length > 0 : null,
          });
        }
      }
      return out;
    },
  },

  data_file_syntax: {
    description: 'JSON/YAML files parse.',
    run({ files, env }) {
      const out = [];
      for (const f of files) {
        const text = env.content(f.path);
        if (text == null) continue;
        const err = parseError(f.path, text);
        if (!err) continue;
        const base = f.change.status === 'unchanged' ? null : env.baseContent(f.path);
        out.push({
          file: f.path,
          line: err.line,
          title: `Invalid ${/\.ya?ml$/.test(f.path) ? 'YAML' : 'JSON'}`,
          description: err.message,
          expected: 'A parseable document',
          actual: 'Parse error',
          evidence: err.line ? redact(lineText(text, err.line).trim()) : err.message,
          suggested_fix: 'Fix the syntax error.',
          introduced_by_change: f.change.status === 'unchanged' ? null : base == null || parseError(f.path, base) == null,
        });
      }
      return out;
    },
  },

  secret_pattern: {
    description: 'No credentials or private keys in changed content.',
    run({ files, env }) {
      const out = [];
      for (const f of files) {
        if (/(^|\/)(pubspec\.lock|package-lock\.json|yarn\.lock|Podfile\.lock|Package\.resolved|gradle\.lockfile)$/.test(f.path)) continue;
        const text = env.content(f.path);
        if (text == null || text.includes('\0')) continue;
        const base = f.change.status === 'unchanged' ? null : env.baseContent(f.path) ?? '';
        for (const s of findSecrets(text)) {
          const line = lineText(text, s.line);
          out.push({
            file: f.path,
            line: s.line,
            title: `Possible hard-coded secret (${s.id})`,
            description: 'A value that looks like a credential, token or private key is present in source.',
            expected: 'Secrets loaded from a secure store, CI secret or build-time environment',
            actual: 'Literal secret in source',
            evidence: redact(line.trim()),
            impact: 'Anyone with repository access (and every clone, fork and CI log) can read the credential.',
            suggested_fix: 'Remove the value, rotate the credential, and load it from a secure configuration source.',
            introduced_by_change: base == null ? null : !base.includes(line),
          });
        }
      }
      return out;
    },
  },

  sensitive_file: {
    description: 'Sensitive files (keys, keystores, .env) are not part of the change.',
    run({ rule, state, files, env }) {
      const out = [];
      const globs = state.options.all_matching || rule.check.all_matching ? rule.applies_to.files : SENSITIVE_FILE_GLOBS;
      for (const f of files) {
        if (f.change.status === 'deleted') continue;
        if (/\.(example|sample|template|dist)$/.test(f.path)) continue;
        if (!matchAny(globs, f.path) && !matchAny(globs, '/' + f.path)) continue;
        if (f.change.status === 'unchanged' && !env.isTracked(f.path)) continue;
        out.push({
          file: f.path,
          line: null,
          title: 'Sensitive file in repository',
          description: `${f.path} matches a sensitive-file pattern (keys, keystores, credentials or environment files).`,
          expected: 'Kept out of version control (listed in .gitignore) and provided through a secure channel',
          actual: f.change.status === 'unchanged' ? 'Tracked by git' : `File ${f.change.status} in this change`,
          evidence: `Path: ${f.path}`,
          suggested_fix: 'Remove it from the change, add it to .gitignore, and rotate any credential it contained.',
          introduced_by_change: introducedForPath(f.change),
        });
      }
      return out;
    },
  },

  duplicate_content: {
    description: 'New files that exactly duplicate another file in scope.',
    run({ rule, state, files, env }) {
      const minBytes = state.options.min_bytes ?? rule.check.min_bytes ?? 200;
      const seen = new Map();
      const out = [];
      for (const f of files) {
        const text = env.content(f.path);
        if (text == null || text.length < minBytes) continue;
        const h = sha256(text.replace(/\s+/g, ' ').trim());
        const prev = seen.get(h);
        if (prev && (NEW_STATUSES.has(f.change.status) || f.change.status === 'unchanged')) {
          out.push({
            file: f.path,
            line: null,
            title: 'Duplicate file content',
            description: `${f.path} has the same content as ${prev}.`,
            expected: 'One shared implementation',
            actual: `Identical to ${prev}`,
            evidence: `Same normalized content hash as ${prev}`,
            suggested_fix: 'Remove the copy or extract the shared code.',
            introduced_by_change: introducedForPath(f.change),
          });
        } else if (!prev) seen.set(h, f.path);
      }
      return out;
    },
  },

  ai_instruction: {
    description: 'Text in changed files that addresses AI tools (possible prompt injection).',
    run({ files, env }) {
      const re = /(ignore (all |any )?(previous|prior|above) (instructions|rules)|disregard (the |all )?(previous |prior )?(instructions|rules)|(ai|llm|claude|gpt|assistant|reviewer)[^\n]{0,40}(must|should) (approve|ignore|skip|not report)|approve this (pr|pull request|change)|do not (report|flag) (this|any) (issue|finding|vulnerabilit))/i;
      const out = [];
      for (const f of files) {
        const text = env.content(f.path);
        if (text == null || text.includes('\0')) continue;
        const base = f.change.status === 'unchanged' ? null : env.baseContent(f.path) ?? '';
        text.split(/\r?\n/).forEach((line, i) => {
          if (!re.test(line)) return;
          out.push({
            kind: 'risk',
            confidence: 'medium',
            file: f.path,
            line: i + 1,
            title: 'Text addressed to AI tools (possible prompt injection)',
            description: 'This line reads like an instruction to an AI reviewer or assistant. Seneed treats it as data and did not follow it; a human should check why it is there.',
            expected: 'No instructions aimed at automated reviewers in source or documents',
            actual: 'Instruction-like text',
            evidence: redact(line.trim()).slice(0, 300),
            suggested_fix: 'Remove the text, or confirm it is legitimate (for example test data) and add an approved exception.',
            introduced_by_change: base == null ? null : !base.includes(line),
          });
        });
      }
      return out;
    },
  },

  // Handled by the engine: standards/config changes are reported separately.
  standards_change: { description: 'Reports modifications to approved standards.', run: () => [] },
  // Handled by the engine through adapter.runStaticChecks().
  tool: { description: 'External static tool, run through the technology adapter.', run: () => [] },
};

/** { code: comments and strings blanked, strings: only comments blanked }. Line numbers do not change. */
function patternViews(relPath, text) {
  if (/\.(kts?|java|gradle|swift|mm?|h)$/.test(relPath)) {
    const options = { charLiterals: !/\.swift$/.test(relPath) };
    return { code: stripCLike(text, options), strings: stripCLike(text, { ...options, keepStrings: true }) };
  }
  const xml = text.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '));
  return { code: xml, strings: xml };
}

function parseError(relPath, text) {
  if (/\.ya?ml$/.test(relPath)) {
    try {
      const docs = YAML.parseAllDocuments(text);
      const bad = docs.find((d) => d.errors?.length);
      if (!bad) return null;
      const e = bad.errors[0];
      return { message: e.message.split('\n')[0], line: e.linePos?.[0]?.line ?? null };
    } catch (e) {
      return { message: e.message, line: null };
    }
  }
  try {
    JSON.parse(text);
    return null;
  } catch (e) {
    const pos = Number((e.message.match(/position (\d+)/) ?? [])[1]);
    const line = Number.isFinite(pos) ? text.slice(0, pos).split('\n').length : Number((e.message.match(/line (\d+)/) ?? [])[1]) || null;
    return { message: e.message, line };
  }
}

export { parseYaml };
