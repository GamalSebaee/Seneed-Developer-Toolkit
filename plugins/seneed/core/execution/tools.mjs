// Runs external developer tools (dart, gradle, swiftlint...) safely:
// no shell unless the tool is a Windows .bat/.cmd wrapper, in which case every
// argument must match a conservative pattern. Missing tools are reported, not installed.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SAFE_ARG = /^[\w@%+=:,./\\-]+$/;

/** Locates an executable on PATH. Returns { path, viaShell } or null. */
export function findTool(name) {
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  const exts = process.platform === 'win32' ? ['.exe', '.bat', '.cmd', ''] : [''];
  for (const ext of exts) {
    for (const d of dirs) {
      const p = path.join(d, name + ext);
      try {
        if (fs.statSync(p).isFile()) return { path: p, viaShell: ext === '.bat' || ext === '.cmd' };
      } catch {
        /* not here */
      }
    }
  }
  return null;
}

/**
 * Runs a tool. Returns { status: 'ok'|'missing'|'timeout'|'error', code, stdout, stderr }.
 * Never throws for tool failures; the caller turns results into checks.
 */
export function runTool(name, args, { cwd, timeoutMs = 120000 } = {}) {
  const tool = findTool(name);
  if (!tool) return { status: 'missing', code: null, stdout: '', stderr: `${name} not found on PATH` };
  let res;
  if (tool.viaShell) {
    const bad = args.find((a) => !SAFE_ARG.test(a));
    if (bad) return { status: 'error', code: null, stdout: '', stderr: `Refusing to pass an unsafe argument to ${name} through the shell: ${bad}` };
    res = spawnSync(`"${tool.path}"`, args.map((a) => `"${a}"`), { cwd, encoding: 'utf8', shell: true, timeout: timeoutMs, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  } else {
    res = spawnSync(tool.path, args, { cwd, encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  }
  if (res.error?.code === 'ETIMEDOUT' || (res.signal && res.status === null)) {
    return { status: 'timeout', code: null, stdout: res.stdout ?? '', stderr: `${name} timed out after ${timeoutMs} ms` };
  }
  if (res.error) return { status: 'error', code: null, stdout: '', stderr: res.error.message };
  return { status: 'ok', code: res.status, stdout: res.stdout ?? '', stderr: res.stderr ?? '' };
}
