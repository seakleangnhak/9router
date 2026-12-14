// npm 11 and its bundled pacote expect the tar 7 stream interfaces. Keep this
// adapter private to the image's npm until it supports tar 8 directly.
const { Duplex, Readable } = require("node:stream");
const { buffer } = require("node:stream/consumers");
const { Minipass } = require("minipass");
const tar = require("/opt/npm-security-fix/node_modules/tar");

function create(options, files) {
  const stream = Readable.fromWeb(tar.create(options, files));
  stream.concat = () => buffer(stream);
  return stream;
}

function extract(options) {
  if (options.file) return tar.extract(options);
  // pacote waits for 'end' before using the extracted files.
  return Duplex.from(async function* (input) {
    await tar.extract({ ...options, input });
  }).resume();
}

// npm pack and diff inspect a complete archive synchronously on .end(bytes).
function list({ onentry, filter }) {
  const stream = new Minipass();
  stream.end = (input) => tar.listSync({
    input,
    onEntry(entry) {
      const file = Object.assign(new Minipass(), entry);
      if (!filter || filter(entry.path, file)) onentry?.(file);
      if (file.listenerCount("data")) file.end(Buffer.from(entry.bytes()));
    },
  });
  return stream;
}

module.exports = { c: create, x: extract, extract, t: list, list };
