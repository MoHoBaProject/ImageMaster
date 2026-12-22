// Minimal ZIP writer (store only: PNG/JPG are already compressed)

const TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Little-endian record from [value, byteLength] pairs
function record(fields) {
  const out = new Uint8Array(fields.reduce((n, f) => n + f[1], 0));
  let p = 0;
  for (const [v, len] of fields) {
    for (let i = 0; i < len; i++) out[p++] = (v >>> (8 * i)) & 0xff;
  }
  return out;
}

// files: [{ name, blob }]
export async function makeZip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  let centralSize = 0;

  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const data = new Uint8Array(await f.blob.arrayBuffer());
    // version, flags (UTF-8), method, time, date (1980-01-01), crc, sizes, name length, extra length
    const common = [
      [20, 2], [0x0800, 2], [0, 2], [0, 2], [33, 2],
      [crc32(data), 4], [data.length, 4], [data.length, 4], [name.length, 2], [0, 2],
    ];
    const local = record([[0x04034b50, 4], ...common]);
    const entry = record([[0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]);
    parts.push(local, name, data);
    central.push(entry, name);
    offset += local.length + name.length + data.length;
    centralSize += entry.length + name.length;
  }

  const end = record([
    [0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2],
    [centralSize, 4], [offset, 4], [0, 2],
  ]);
  return new Blob([...parts, ...central, end], { type: "application/zip" });
}
