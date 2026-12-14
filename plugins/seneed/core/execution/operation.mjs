// Structured execution tracking. Every CLI operation produces an execution
// result (schemas/execution.schema.json) so developers can see which step
// failed and why. No telemetry: results stay in the project's .seneed folder.
import { makeId, nowIso, toolkitVersion } from '../utilities/toolkit.mjs';
import { redact } from '../utilities/redact.mjs';

export class Operation {
  constructor(command, args = []) {
    this.data = {
      operation_id: makeId('OP'),
      command,
      arguments: args.map(String),
      project: null,
      domain: null,
      technologies: [],
      toolkit_version: toolkitVersion(),
      adapter_versions: {},
      source_revision: null,
      started_at: nowIso(),
      finished_at: null,
      duration_ms: null,
      status: 'running',
      steps: [],
      warnings: [],
      errors: [],
      outputs: [],
    };
    this.t0 = Date.now();
    this.current = null;
  }

  get id() {
    return this.data.operation_id;
  }

  set(fields) {
    Object.assign(this.data, fields);
  }

  /** Runs `fn` as a named step, recording its status and duration. */
  async step(name, fn) {
    const s = { index: this.data.steps.length + 1, name, status: 'running', detail: null, duration_ms: null };
    this.data.steps.push(s);
    const t = Date.now();
    try {
      const result = await fn((detail) => (s.detail = detail ? redact(String(detail)) : null));
      if (s.status === 'running') s.status = 'completed';
      return result;
    } catch (e) {
      s.status = 'failed';
      s.detail = redact(e.message);
      throw e;
    } finally {
      s.duration_ms = Date.now() - t;
    }
  }

  skip(name, reason) {
    this.data.steps.push({ index: this.data.steps.length + 1, name, status: 'skipped', detail: reason, duration_ms: 0 });
  }

  warn(msg) {
    if (!this.data.warnings.includes(msg)) this.data.warnings.push(redact(msg));
  }

  error(msg) {
    this.data.errors.push(redact(msg));
  }

  output(file) {
    if (!this.data.outputs.includes(file)) this.data.outputs.push(file);
  }

  finish(status) {
    this.data.finished_at = nowIso();
    this.data.duration_ms = Date.now() - this.t0;
    this.data.status = status ?? (this.data.errors.length ? 'failed' : 'completed');
    return this.data;
  }

  toJSON() {
    return this.data;
  }
}
