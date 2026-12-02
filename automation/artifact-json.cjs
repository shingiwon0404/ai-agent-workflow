const zlib = require('node:zlib');

function readZipJson(zip, filename) {
  if (!Buffer.isBuffer(zip) || zip.length > 10000000) throw new Error('Artifact exceeds the read limit.');
  let end = zip.length - 22;
  while (end >= Math.max(0, zip.length - 65558) && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0 || zip.readUInt32LE(end) !== 0x06054b50) throw new Error('Invalid artifact ZIP.');
  const count = zip.readUInt16LE(end + 10);
  if (count > 2000) throw new Error('Too many artifact entries.');
  let offset = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(offset) !== 0x02014b50) throw new Error('Invalid ZIP directory.');
    const method = zip.readUInt16LE(offset + 10), compressed = zip.readUInt32LE(offset + 20), size = zip.readUInt32LE(offset + 24);
    const length = zip.readUInt16LE(offset + 28), extra = zip.readUInt16LE(offset + 30), comment = zip.readUInt16LE(offset + 32);
    const name = zip.subarray(offset + 46, offset + 46 + length).toString('utf8');
    if (name === filename) {
      if (size > 2000000) throw new Error('Artifact JSON exceeds the read limit.');
      const local = zip.readUInt32LE(offset + 42);
      if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error('Invalid ZIP entry.');
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const bytes = zip.subarray(start, start + compressed);
      const text = method === 0 ? bytes : method === 8 ? zlib.inflateRawSync(bytes, { maxOutputLength: 2000000 }) : null;
      if (!text || text.length !== size) throw new Error('Unsupported artifact entry.');
      return JSON.parse(text.toString('utf8'));
    }
    offset += 46 + length + extra + comment;
  }
  throw new Error(`Missing artifact JSON: ${filename}`);
}

async function artifactJSON(github, context, artifact, filename) {
  if (!artifact || artifact.expired) throw new Error('Artifact missing or expired.');
  const reply = await github.rest.actions.downloadArtifact({ ...context.repo, artifact_id: artifact.id, archive_format: 'zip', request: { redirect: 'manual' } });
  let bytes;
  if (reply.status === 302 && reply.headers.location) {
    // Signed storage URL needs no GitHub credential; never forward the API token.
    const response = await fetch(reply.headers.location);
    if (!response.ok) throw new Error('Artifact download failed.');
    bytes = Buffer.from(await response.arrayBuffer());
  } else if (Buffer.isBuffer(reply.data) || reply.data instanceof ArrayBuffer) bytes = Buffer.from(reply.data);
  else throw new Error('Unexpected artifact download response.');
  return readZipJson(bytes, filename);
}

module.exports = { readZipJson, artifactJSON };
