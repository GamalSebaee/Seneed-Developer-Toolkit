// Exiting without losing output. On macOS, writing to a pipe finishes after the call returns, and
// process.exit() drops whatever is still waiting: agents then received cut-off JSON.

/** Exits with `code` once everything written to stdout and stderr has been handed over. */
export async function exitAfterOutput(code = 0) {
  const flush = (stream) => new Promise((resolve) => (stream.destroyed ? resolve() : stream.write('', () => resolve())));
  // A reader that has gone away (for example `| head`) must not keep the process alive.
  for (const s of [process.stdout, process.stderr]) s.on('error', () => process.exit(code));
  await Promise.all([flush(process.stdout), flush(process.stderr)]);
  process.exit(code);
}

/** Thrown to stop a command whose message is already printed. */
export class ExitRequest extends Error {
  constructor(code) {
    super(`exit ${code}`);
    this.exitCode = code;
  }
}
