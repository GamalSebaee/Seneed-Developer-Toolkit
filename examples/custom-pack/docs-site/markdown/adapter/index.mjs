// Example adapter for a contributed pack. It is self-contained: external packs
// must not import Seneed core internals by relative path (they live elsewhere).
// It implements only the capabilities its technology.yaml declares.

const adapter = {
  id: 'markdown',
  version: '0.1.0',

  /** A docs site: mkdocs.yml, docusaurus config, or a docs/ folder with Markdown files. */
  detectProject(ctx) {
    const markers = ctx.files.filter((f) => /(^|\/)(mkdocs\.ya?ml|docusaurus\.config\.(js|ts))$/.test(f));
    const roots = new Set(markers.map((f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '.')));
    if (!roots.size && ctx.files.filter((f) => f.startsWith('docs/') && f.endsWith('.md')).length >= 2) roots.add('.');
    return [...roots].map((root) => ({ technology: 'markdown', root, role: 'application', name: 'docs', confidence: markers.length ? 'high' : 'medium', evidence: markers.length ? markers : ['docs/ contains Markdown files'], claims: [] }));
  },

  ownsFile(rel) {
    return rel.endsWith('.md');
  },

  classifyFile(content) {
    const h = content.match(/^#\s+(.+)$/m);
    return { declarations: h ? [{ name: h[1].trim(), kind: 'heading', line: content.slice(0, h.index).split('\n').length, role: 'page' }] : [], roles: ['page'], primary_role: 'page', primary_declaration: h?.[1] ?? null };
  },

  // Custom deterministic checkers contributed by this pack. Rules bind to them by `check.type`.
  checkers: {
    markdown_title: {
      description: 'Markdown pages start with a single top-level "# " title.',
      run({ files, env }) {
        const out = [];
        for (const f of files) {
          const text = env.content(f.path);
          if (text == null) continue;
          const first = text.split(/\r?\n/).find((l) => l.trim() !== '' && !l.startsWith('<!--'));
          if (first && /^#\s+\S/.test(first)) continue;
          out.push({
            file: f.path,
            line: 1,
            title: 'Page has no top-level title',
            description: 'Documentation pages must start with a "# Title" line so navigation and search show a proper name.',
            expected: '# <Page title> on the first line',
            actual: first ? first.slice(0, 80) : '(empty file)',
            evidence: first ?? '(empty file)',
            suggested_fix: 'Add a "# Title" heading as the first line.',
            introduced_by_change: f.change.status === 'unchanged' ? null : ['added', 'untracked', 'renamed', 'copied'].includes(f.change.status),
          });
        }
        return out;
      },
    },
  },
};

export default adapter;
