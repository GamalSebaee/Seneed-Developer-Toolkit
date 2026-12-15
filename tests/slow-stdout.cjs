// Preloaded with `node --require` to imitate macOS, where writing to a pipe finishes later:
// output still waiting when the process exits is lost.
const write = process.stdout._write.bind(process.stdout);
process.stdout._write = (chunk, encoding, done) => setTimeout(() => write(chunk, encoding, done), 50);
process.stdout._writev = undefined;
