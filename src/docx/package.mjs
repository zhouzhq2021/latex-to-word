// Reading and writing the OPC (.docx) package without an external zip binary.
//
// Only the WordprocessingML parts are ever touched. Every other entry —
// images above all — keeps the exact compressed bytes pandoc wrote, so a
// rewritten package differs from pandoc's output in exactly the parts that
// were edited. Replacing those parts in place used to need the `zip` tool;
// the writer below rebuilds the archive around the untouched entries.

import fs from "node:fs";
import zlib from "node:zlib";

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const FLAG_MASK_KEEP = 0x0800; // every other flag (data descriptors, encryption) is cleared on write

const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}

export function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function findEocd(buf) {
  const bound = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= bound; i--) {
    if (buf.readUInt32LE(i) === SIG_EOCD) return i;
  }
  throw new Error("not a zip file: no end-of-central-directory record");
}

/** Parse the central directory. */
export function readCentralDirectory(buf) {
  const eocd = findEocd(buf);
  const count = buf.readUInt16LE(eocd + 10);
  let ptr = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(ptr) !== SIG_CENTRAL) throw new Error("bad zip central directory");
    const entry = {
      name: "",
      versionMadeBy: buf.readUInt16LE(ptr + 4),
      versionNeeded: buf.readUInt16LE(ptr + 6),
      flags: buf.readUInt16LE(ptr + 8),
      method: buf.readUInt16LE(ptr + 10),
      dosTime: buf.readUInt16LE(ptr + 12),
      dosDate: buf.readUInt16LE(ptr + 14),
      crc: buf.readUInt32LE(ptr + 16),
      csize: buf.readUInt32LE(ptr + 20),
      usize: buf.readUInt32LE(ptr + 24),
      internalAttr: buf.readUInt16LE(ptr + 36),
      externalAttr: buf.readUInt32LE(ptr + 38),
      localOff: buf.readUInt32LE(ptr + 42),
    };
    const nameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    entry.name = buf.toString("utf8", ptr + 46, ptr + 46 + nameLen);
    entry.extra = buf.subarray(ptr + 46 + nameLen, ptr + 46 + nameLen + extraLen);
    entry.comment = buf.subarray(ptr + 46 + nameLen + extraLen, ptr + 46 + nameLen + extraLen + commentLen);
    entries.push(entry);
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function dataOffset(buf, entry) {
  if (buf.readUInt32LE(entry.localOff) !== SIG_LOCAL) throw new Error(`bad local header for ${entry.name}`);
  const nameLen = buf.readUInt16LE(entry.localOff + 26);
  const extraLen = buf.readUInt16LE(entry.localOff + 28);
  return entry.localOff + 30 + nameLen + extraLen;
}

export function inflateRaw(raw, method) {
  if (method === 0) return Buffer.from(raw);
  if (method === 8) return zlib.inflateRawSync(raw);
  throw new Error(`unsupported zip compression method ${method}`);
}

/**
 * An OPC package held in memory. Entries keep their original compressed
 * bytes until `set()` replaces the content; `toBuffer()` writes the archive.
 */
export class OpcPackage {
  constructor(buf) {
    this.original = buf;
    this.entries = new Map();
    for (const meta of readCentralDirectory(buf)) {
      const start = dataOffset(buf, meta);
      const raw = Buffer.from(buf.subarray(start, start + meta.csize));
      this.entries.set(meta.name, { ...meta, raw, changed: false });
    }
  }

  has(name) {
    return this.entries.has(name);
  }

  names() {
    return [...this.entries.keys()];
  }

  entry(name) {
    const entry = this.entries.get(name);
    if (!entry) throw new Error(`docx is missing ${name}`);
    return entry;
  }

  getBytes(name) {
    const entry = this.entries.get(name);
    if (!entry) return null;
    if (entry.changed) return Buffer.from(entry.raw);
    return inflateRaw(entry.raw, entry.method);
  }

  getText(name) {
    const bytes = this.getBytes(name);
    return bytes == null ? null : bytes.toString("utf8");
  }

  set(name, data) {
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(String(data), "utf8");
    const existing = this.entries.get(name);
    const now = new Date();
    this.entries.set(name, {
      name,
      versionMadeBy: existing?.versionMadeBy ?? 0x031e,
      versionNeeded: 20,
      flags: FLAG_UTF8,
      method: 8,
      dosTime: ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f),
      dosDate: (((now.getFullYear() - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0xf) << 5) | (now.getDate() & 0x1f),
      crc: crc32(bytes),
      csize: bytes.length,
      usize: bytes.length,
      internalAttr: 0,
      // Unix regular file, 0644, so the part is readable when a package is unzipped.
      externalAttr: existing?.externalAttr || (0o100644 << 16) >>> 0,
      localOff: 0,
      extra: existing?.extra ?? Buffer.alloc(0),
      comment: existing?.comment ?? Buffer.alloc(0),
      raw: bytes,
      changed: true,
    });
    return this;
  }

  delete(name) {
    this.entries.delete(name);
    return this;
  }

  /** Serialize the archive. */
  toBuffer() {
    const local = [];
    const central = [];
    let offset = 0;
    const names = [];
    for (const entry of this.entries.values()) {
      const nameBuf = Buffer.from(entry.name, "utf8");
      const data = entry.changed ? zlib.deflateRawSync(entry.raw, { level: 9 }) : entry.raw;
      const stored = entry.changed && data.length >= entry.raw.length ? entry.raw : null;
      const payload = stored ?? data;
      // Untouched entries keep their bytes, so they must also keep their
      // method: a stored (method 0) entry relabelled as deflate would corrupt the archive.
      const method = entry.changed ? (stored ? 0 : 8) : entry.method;
      const flags = entry.changed ? FLAG_UTF8 : entry.flags & FLAG_MASK_KEEP;
      const versionNeeded = entry.changed ? 20 : Math.max(20, entry.versionNeeded);
      const crc = entry.changed ? crc32(entry.raw) : entry.crc;
      const usize = entry.changed ? entry.raw.length : entry.usize;

      const header = Buffer.alloc(30);
      header.writeUInt32LE(SIG_LOCAL, 0);
      header.writeUInt16LE(versionNeeded, 4);
      header.writeUInt16LE(flags, 6);
      header.writeUInt16LE(method, 8);
      header.writeUInt16LE(entry.dosTime, 10);
      header.writeUInt16LE(entry.dosDate, 12);
      header.writeUInt32LE(crc, 14);
      header.writeUInt32LE(payload.length, 18);
      header.writeUInt32LE(usize, 22);
      header.writeUInt16LE(nameBuf.length, 26);
      header.writeUInt16LE(0, 28);
      local.push(header, nameBuf, payload);

      const centralHeader = Buffer.alloc(46);
      centralHeader.writeUInt32LE(SIG_CENTRAL, 0);
      centralHeader.writeUInt16LE(entry.versionMadeBy, 4);
      centralHeader.writeUInt16LE(versionNeeded, 6);
      centralHeader.writeUInt16LE(flags, 8);
      centralHeader.writeUInt16LE(method, 10);
      centralHeader.writeUInt16LE(entry.dosTime, 12);
      centralHeader.writeUInt16LE(entry.dosDate, 14);
      centralHeader.writeUInt32LE(crc, 16);
      centralHeader.writeUInt32LE(payload.length, 20);
      centralHeader.writeUInt32LE(usize, 24);
      centralHeader.writeUInt16LE(nameBuf.length, 28);
      centralHeader.writeUInt16LE(entry.extra.length, 30);
      centralHeader.writeUInt16LE(entry.comment.length, 32);
      centralHeader.writeUInt16LE(0, 34); // disk start
      centralHeader.writeUInt16LE(entry.internalAttr, 36);
      centralHeader.writeUInt32LE(entry.externalAttr, 38);
      centralHeader.writeUInt32LE(offset, 42);
      central.push(centralHeader, nameBuf, entry.extra, entry.comment);
      names.push(entry.name);
      offset += header.length + nameBuf.length + payload.length;
    }
    const centralSize = central.reduce((sum, part) => sum + part.length, 0);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(SIG_EOCD, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(names.length, 8);
    eocd.writeUInt16LE(names.length, 10);
    eocd.writeUInt32LE(centralSize, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);
    return Buffer.concat([...local, ...central, eocd]);
  }
}

export function load(file) {
  return new OpcPackage(fs.readFileSync(file));
}

/** Signature of an entry for before/after comparisons: method, crc, sizes. */
export function entrySignature(entry) {
  return `${entry.method}:${entry.crc}:${entry.csize}:${entry.usize}`;
}

/** Names whose bytes differ between two packages. */
export function changedParts(before, after) {
  const out = [];
  for (const [name, entry] of before.entries) {
    const other = after.entries.get(name);
    if (!other) {
      out.push(name);
      continue;
    }
    if (entrySignature(entry) !== entrySignature(other)) out.push(name);
  }
  for (const name of after.entries.keys()) if (!before.entries.has(name)) out.push(name);
  return out;
}
