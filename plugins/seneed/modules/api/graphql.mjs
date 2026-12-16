// GraphQL: the operations an app sends (.graphql files, and text inside Dart, Kotlin, Swift or TypeScript), checked
// against the schema when the project has it. A small reader for the GraphQL language, without dependencies.

const ROOTS = { query: 'Query', mutation: 'Mutation', subscription: 'Subscription' };
const SOURCE = /\.(dart|kt|java|swift|ts|tsx|js|mjs)$/;

function tokens(text) {
  const out = [];
  const re = /"""[\s\S]*?"""|"(?:[^"\\\n]|\\.)*"|#[^\n]*|\.\.\.|[A-Za-z_]\w*|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[!$&()[\]{}:=@|]|[\s,]+|./g;
  let line = 1;
  for (const m of text.matchAll(re)) {
    if (!/^[\s,#]/.test(m[0])) out.push({ t: m[0], line });
    line += m[0].split('\n').length - 1;
  }
  return out;
}

class Reader {
  constructor(text) {
    this.list = tokens(text);
    this.i = 0;
  }

  get now() {
    return this.list[this.i]?.t;
  }

  get line() {
    return this.list[this.i]?.line ?? this.list.at(-1)?.line ?? 1;
  }

  take(expected) {
    const t = this.list[this.i];
    if (!t || (expected && t.t !== expected)) throw new Error(`expected ${expected ?? 'more'} but found ${t?.t ?? 'the end'}`);
    this.i++;
    return t.t;
  }

  name() {
    if (!/^[A-Za-z_]\w*$/.test(this.now ?? '')) throw new Error(`expected a name but found ${this.now ?? 'the end'}`);
    return this.take();
  }

  type() {
    let s;
    if (this.now === '[') {
      this.take();
      s = `[${this.type()}]`;
      this.take(']');
    } else s = this.name();
    if (this.now === '!') s += this.take();
    return s;
  }

  value() {
    const open = this.now;
    if (open === '$') {
      this.take();
      return `$${this.name()}`;
    }
    if (open === '[' || open === '{') {
      let depth = 0;
      do {
        const t = this.take();
        if (t === '[' || t === '{') depth++;
        if (t === ']' || t === '}') depth--;
      } while (depth);
      return open === '[' ? '[]' : '{}';
    }
    return this.take();
  }

  directives() {
    const out = [];
    while (this.now === '@') {
      this.take();
      const d = { name: this.name(), args: {} };
      if (this.now === '(') d.args = this.args();
      out.push(d);
    }
    return out;
  }

  args() {
    const out = {};
    this.take('(');
    while (this.now !== ')') {
      const n = this.name();
      this.take(':');
      out[n] = this.value();
    }
    this.take(')');
    return out;
  }

  selection() {
    const out = [];
    this.take('{');
    while (this.now !== '}') {
      const line = this.line;
      if (this.now === '...') {
        this.take();
        if (this.now === 'on') {
          this.take();
          const on = this.name();
          this.directives();
          out.push({ on, fields: this.selection(), line });
        } else if (this.now === '{' || this.now === '@') {
          this.directives();
          out.push({ on: null, fields: this.selection(), line });
        } else {
          out.push({ spread: this.name(), line });
          this.directives();
        }
        continue;
      }
      let name = this.name();
      if (this.now === ':') {
        this.take();
        name = this.name();
      }
      const args = this.now === '(' ? this.args() : {};
      this.directives();
      out.push({ name, args, line, fields: this.now === '{' ? this.selection() : null });
    }
    this.take('}');
    return out;
  }
}

/** Reads one document: { operations, fragments, types, enums } */
export function parseGraphql(text) {
  const r = new Reader(text);
  const doc = { operations: [], fragments: {}, types: {}, enums: {} };
  const fields = () => {
    const out = {};
    this_: while (r.now !== '}') {
      if (/^"/.test(r.now ?? '')) {
        r.take();
        continue this_;
      }
      const n = r.name();
      const f = { args: {} };
      if (r.now === '(') {
        r.take();
        while (r.now !== ')') {
          if (/^"/.test(r.now)) r.take();
          const a = r.name();
          r.take(':');
          const type = r.type();
          let required = type.endsWith('!');
          if (r.now === '=') {
            r.take();
            r.value();
            required = false;
          }
          r.directives();
          f.args[a] = { type, required };
        }
        r.take(')');
      }
      r.take(':');
      f.type = r.type();
      if (r.now === '=') {
        r.take();
        r.value();
      }
      const old = r.directives().find((d) => d.name === 'deprecated');
      if (old) f.deprecated = String(old.args.reason ?? 'no reason given').replace(/^"+|"+$/g, '');
      out[n] = f;
    }
    return out;
  };
  while (r.now !== undefined) {
    if (/^"/.test(r.now)) {
      r.take();
      continue;
    }
    const line = r.line;
    if (r.now === '{') {
      doc.operations.push({ type: 'query', name: null, variables: [], selection: r.selection(), line });
      continue;
    }
    let word = r.name();
    if (word === 'extend') word = r.name();
    if (ROOTS[word]) {
      const o = { type: word, name: /^[A-Za-z_]/.test(r.now ?? '') ? r.name() : null, variables: [], line };
      if (r.now === '(') {
        r.take();
        while (r.now !== ')') {
          r.take('$');
          const name = r.name();
          r.take(':');
          const type = r.type();
          if (r.now === '=') {
            r.take();
            r.value();
          }
          r.directives();
          o.variables.push({ name, type });
        }
        r.take(')');
      }
      r.directives();
      o.selection = r.selection();
      doc.operations.push(o);
    } else if (word === 'fragment') {
      const name = r.name();
      r.take('on');
      const on = r.name();
      r.directives();
      doc.fragments[name] = { on, selection: r.selection() };
    } else if (['type', 'interface', 'input'].includes(word)) {
      const name = r.name();
      while (r.now && r.now !== '{' && r.now !== '@' && !['type', 'interface', 'input', 'enum', 'union', 'scalar', 'schema', 'extend', 'directive'].includes(r.now)) r.take();
      r.directives();
      const t = (doc.types[name] ??= { kind: word, fields: {} });
      if (r.now === '{') {
        r.take();
        Object.assign(t.fields, fields());
        r.take('}');
      }
    } else if (word === 'enum') {
      const name = r.name();
      r.directives();
      const values = [];
      r.take('{');
      while (r.now !== '}') {
        if (/^"/.test(r.now)) r.take();
        else {
          values.push(r.name());
          r.directives();
        }
      }
      r.take('}');
      doc.enums[name] = values;
    } else if (word === 'union') {
      const name = r.name();
      r.directives();
      const members = [];
      r.take('=');
      if (r.now === '|') r.take();
      members.push(r.name());
      while (r.now === '|') {
        r.take();
        members.push(r.name());
      }
      doc.types[name] = { kind: 'union', members, fields: {} };
    } else if (word === 'schema') {
      r.directives();
      r.take('{');
      while (r.now !== '}') {
        const kind = r.name();
        r.take(':');
        (doc.roots ??= {})[kind] = r.name();
      }
      r.take('}');
    } else if (word === 'scalar') {
      r.name();
      r.directives();
    } else if (word === 'directive') {
      r.take('@');
      r.name();
      let depth = 0;
      while (r.now !== undefined && (depth || r.now !== 'on')) {
        if (r.now === '(') depth++;
        if (r.now === ')') depth--;
        r.take();
      }
      if (r.now === 'on') {
        r.take();
        if (r.now === '|') r.take();
        r.name();
        while (r.now === '|') {
          r.take();
          r.name();
        }
      }
    } else throw new Error(`"${word}" is not expected here`);
  }
  return doc;
}

/** GraphQL text inside source code: [{ text, line }] */
function embedded(text) {
  const out = [];
  for (const m of text.matchAll(/("""|'''|`)([\s\S]*?)\1/g)) {
    if (!/^\s*(?:#[^\n]*\n\s*)*(?:query|mutation|subscription|fragment|type|extend|input|enum|interface|schema|scalar|union|directive)\b[^;]*\{/.test(m[2])) continue;
    // ${Fragments.order} and $fragment join other text in: fragments are found by name anyway.
    out.push({ text: m[2].replace(/\$\{[^}]*\}/g, (x) => x.replace(/[^\n]/g, ' ')).replace(/\\\$/g, '$'), line: text.slice(0, m.index + m[1].length).split('\n').length });
  }
  return out;
}

export function readGraphql(ctx, featureOf) {
  const operations = [];
  const fragments = {};
  const schema = { types: {}, enums: {}, files: [], roots: {} };
  const notes = [];
  for (const file of ctx.files) {
    if (/(^|\/)(?:node_modules|build|dist|Pods|\.dart_tool|generated|__generated__)\//.test(file)) continue;
    const own = /\.(graphqls?|gql)$/.test(file);
    if (!own && !SOURCE.test(file)) continue;
    const text = ctx.read(file);
    if (!text || (!own && !/\b(?:query|mutation|subscription|type|fragment)\b[^\n]*\{/.test(text))) continue;
    for (const part of own ? [{ text, line: 1 }] : embedded(text)) {
      let doc;
      try {
        doc = parseGraphql(part.text);
      } catch (e) {
        if (own) notes.push(`${file} could not be read as GraphQL: ${e.message}.`);
        else notes.push(`${file}:${part.line}: the GraphQL text is joined at run time and was not read.`);
        continue;
      }
      for (const o of doc.operations) operations.push({ type: o.type, name: o.name, fields: o.selection.map((s) => s.name ?? (s.spread ? `...${s.spread}` : `... on ${s.on}`)), variables: o.variables, feature: featureOf(file), source: `${file}:${part.line + o.line - 1}`, selection: o.selection, at: { file, line: part.line } });
      for (const [n, f] of Object.entries(doc.fragments)) fragments[n] = { ...f, at: { file, line: part.line } };
      if (Object.keys(doc.types).length) {
        for (const [n, t] of Object.entries(doc.types)) {
          const known = schema.types[n];
          if (known) Object.assign(known.fields, t.fields);
          else schema.types[n] = t;
        }
        Object.assign(schema.roots, doc.roots ?? {});
        schema.files.push(file);
      }
      Object.assign(schema.enums, doc.enums);
    }
  }
  schema.files = [...new Set(schema.files)];
  return { operations: operations.map(({ at, ...o }) => ({ ...o, at })), fragments, schema: schema.types[schema.roots.query ?? 'Query'] ? schema : null, notes: [...new Set(notes)] };
}

/** Fields and arguments that the schema does not have, required arguments left out, and deprecated fields. */
export function checkOperations({ operations, fragments, schema }) {
  const problems = [];
  const bare = (t) => t.replace(/[[\]!]/g, '');
  for (const o of operations) {
    const label = `${o.type} ${o.name ?? '(no name)'}`;
    const seen = new Set();
    const walk = (selection, typeName, at) => {
      const type = schema.types[typeName];
      if (!type) return;
      for (const s of selection) {
        const source = `${at.file}:${at.line + s.line - 1}`;
        const add = (severity, message) => problems.some((p) => p.source === source && p.message === message) || problems.push({ severity, operation: label, message, source });
        if (s.spread) {
          const f = fragments[s.spread];
          if (!f) add('problem', `The fragment ${s.spread} does not exist.`);
          else if (!seen.has(s.spread)) {
            seen.add(s.spread);
            walk(f.selection, f.on, f.at);
          }
          continue;
        }
        if ('on' in s) {
          walk(s.fields, s.on ?? typeName, at);
          continue;
        }
        if (s.name.startsWith('__')) continue;
        const field = type.fields[s.name];
        if (!field) {
          add('problem', `${typeName} has no field "${s.name}".`);
          continue;
        }
        if (field.deprecated) add('warning', `${typeName}.${s.name} is deprecated: ${field.deprecated}`);
        for (const a of Object.keys(s.args)) if (!field.args[a]) add('problem', `${typeName}.${s.name} has no argument "${a}".`);
        for (const [a, d] of Object.entries(field.args)) if (d.required && !(a in s.args)) add('problem', `${typeName}.${s.name} needs the argument "${a}".`);
        const target = bare(field.type);
        if (s.fields) walk(s.fields, target, at);
        else if (schema.types[target]) add('problem', `${typeName}.${s.name} is an object: choose its fields.`);
      }
    };
    walk(o.selection, schema.roots[o.type] ?? ROOTS[o.type], o.at);
  }
  return problems.sort((a, b) => Number(a.severity === 'warning') - Number(b.severity === 'warning'));
}
