// Store-only ZIP (no compression) built from Blob parts, so media bytes are read
// once in chunks for the checksum and never held as one string. Readable with any
// unzip tool. ZIP64 is not written; archives over 4 GB are refused.
const table = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(bytes: Uint8Array, crc = 0) {
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++)
    c = table[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}
const CHUNK = 8 * 1024 * 1024;
export async function crcOf(blob: Blob) {
  let c = 0;
  for (let i = 0; i < blob.size; i += CHUNK)
    c = crc32(new Uint8Array(await blob.slice(i, i + CHUNK).arrayBuffer()), c);
  return c;
}
const LIMIT = 0xffffffff;
function header(size: number) {
  const b = new Uint8Array(size);
  return { b, v: new DataView(b.buffer) };
}
export interface ZipOptions {
  /** Checked before each file; throws its reason when aborted. */
  signal?: AbortSignal;
  /** Called before each file with the number already packed and the total. */
  onFile?: (done: number, total: number) => void;
}
export async function buildZip(entries: { name: string; blob: Blob }[], opts: ZipOptions = {}) {
  if (entries.length >= 0xffff)
    throw new Error("Too many files for one backup.");
  const enc = new TextEncoder();
  const parts: BlobPart[] = [],
    central: Uint8Array[] = [];
  let offset = 0;
  // A fixed timestamp keeps identical libraries byte-identical; real times are in the manifest.
  const time = 0,
    date = (1 << 5) | 1;
  let packed = 0;
  for (const e of entries) {
    opts.signal?.throwIfAborted();
    opts.onFile?.(packed++, entries.length);
    const name = enc.encode(e.name),
      crc = await crcOf(e.blob),
      size = e.blob.size;
    if (size >= LIMIT || offset >= LIMIT)
      throw new Error(
        "This backup would exceed 4 GB. Remove unused media and try again.",
      );
    const l = header(30 + name.length);
    l.v.setUint32(0, 0x04034b50, true);
    l.v.setUint16(4, 20, true);
    l.v.setUint16(6, 0x0800, true); // UTF-8 names
    l.v.setUint16(8, 0, true); // stored
    l.v.setUint16(10, time, true);
    l.v.setUint16(12, date, true);
    l.v.setUint32(14, crc, true);
    l.v.setUint32(18, size, true);
    l.v.setUint32(22, size, true);
    l.v.setUint16(26, name.length, true);
    l.b.set(name, 30);
    const c = header(46 + name.length);
    c.v.setUint32(0, 0x02014b50, true);
    // Info-ZIP transcodes DOS-origin names even with bit 11 set. Use Unix
    // origin with regular, owner-only files so Unicode names survive extraction.
    c.v.setUint16(4, (3 << 8) | 20, true);
    c.v.setUint32(38, 0o100600 << 16, true);
    c.v.setUint16(6, 20, true);
    c.v.setUint16(8, 0x0800, true);
    c.v.setUint16(10, 0, true);
    c.v.setUint16(12, time, true);
    c.v.setUint16(14, date, true);
    c.v.setUint32(16, crc, true);
    c.v.setUint32(20, size, true);
    c.v.setUint32(24, size, true);
    c.v.setUint16(28, name.length, true);
    c.v.setUint32(42, offset, true);
    c.b.set(name, 46);
    parts.push(l.b, e.blob);
    central.push(c.b);
    offset += l.b.length + size;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  if (offset + cdSize >= LIMIT)
    throw new Error(
      "This backup would exceed 4 GB. Remove unused media and try again.",
    );
  const end = header(22);
  end.v.setUint32(0, 0x06054b50, true);
  end.v.setUint16(8, entries.length, true);
  end.v.setUint16(10, entries.length, true);
  end.v.setUint32(12, cdSize, true);
  end.v.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.b], { type: "application/zip" });
}
export interface ZipEntry {
  blob: Blob;
  crc: number;
}
// Reads the central directory and returns lazy slices; nothing is decompressed.
export async function readZip(file: Blob) {
  const fail = (why: string) => {
    throw new Error(`This is not a readable Lumen backup (${why}).`);
  };
  const tailStart = Math.max(0, file.size - 65557);
  const tail = new Uint8Array(await file.slice(tailStart).arrayBuffer());
  const tv = new DataView(tail.buffer);
  let at = -1;
  for (let i = tail.length - 22; i >= 0; i--)
    if (tv.getUint32(i, true) === 0x06054b50) {
      at = i;
      break;
    }
  if (at < 0) fail("no ZIP directory");
  const count = tv.getUint16(at + 10, true),
    cdSize = tv.getUint32(at + 12, true),
    cdOffset = tv.getUint32(at + 16, true);
  if (cdOffset + cdSize > file.size) fail("truncated");
  const cd = new DataView(
    await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer(),
  );
  const dec = new TextDecoder();
  const out = new Map<string, ZipEntry>();
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > cd.byteLength || cd.getUint32(p, true) !== 0x02014b50)
      fail("damaged directory");
    const method = cd.getUint16(p + 10, true),
      crc = cd.getUint32(p + 16, true),
      size = cd.getUint32(p + 20, true),
      nameLen = cd.getUint16(p + 28, true),
      extraLen = cd.getUint16(p + 30, true),
      commentLen = cd.getUint16(p + 32, true),
      local = cd.getUint32(p + 42, true);
    const name = dec.decode(
      new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen),
    );
    if (method !== 0)
      fail(`${name} is compressed; Lumen writes uncompressed backups`);
    const lh = new DataView(await file.slice(local, local + 30).arrayBuffer());
    if (lh.byteLength < 30 || lh.getUint32(0, true) !== 0x04034b50)
      fail("damaged entry");
    const start = local + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    if (start + size > file.size) fail("truncated entry");
    out.set(name, { blob: file.slice(start, start + size), crc });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
