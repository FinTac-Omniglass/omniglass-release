// Read-only reader for Star Citizen's Data.p4k (the ZIP64-style "v1" layout).
// Layout facts come from a probe of a real 4.10 install and from the MIT-licensed community tools
// unp4k (dolkensp), scdatatools (ExterraGroup) and svarog (19h). No code is copied from them.
//   - central directory found via the ZIP64 end records, searched backwards (the file ends in zero padding)
//   - entries: method 0 (store) or 100 (Zstandard); sizes and local offset live in the ZIP64 extra field
//   - an entry whose local header starts PK\x03\x14 (not PK\x03\x04) is encrypted: AES-128-CBC, zero IV, applied after compression
//   - every extracted file is checked against the checksum in the central directory. It is CRC32C (Castagnoli), not the
//     usual zip CRC32; confirmed on a real 4.10 archive (global.ini matched).
// The decryption key is the CryEngine public key that those tools publish; it is not a secret.
import { openSync, readSync, fstatSync, closeSync } from 'node:fs';
import { createDecipheriv } from 'node:crypto';
import zlib from 'node:zlib';

export const P4K_KEY = Buffer.from('5e7a2002302eeb1a3bb617c30fde1e47', 'hex');
const SIG_EOCD = 0x06054b50, SIG_LOC64 = 0x07064b50, SIG_EOCD64 = 0x06064b50, SIG_CD = 0x02014b50;
const SIG_LOCAL = 0x04034b50, SIG_LOCAL_ENC = 0x14034b50;
const SENT = 0xffffffff;
const MAX_CD_BYTES = 1.5e9;

const CRC32C_TABLE = new Int32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0x82f63b78 : c >>> 1;
  CRC32C_TABLE[i] = c;
}
/** CRC32C (Castagnoli) as an unsigned 32-bit number. crc32c("123456789") is 0xe3069283. */
export function crc32c(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) c = CRC32C_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}

export class P4kError extends Error {}

/** Length in bytes of the zstd frame that starts at buf[pos]. Throws if it is not a valid-looking frame. */
export function zstdFrameLength(buf, pos = 0) {
  if (pos + 6 > buf.length || buf.readUInt32LE(pos) !== 0xfd2fb528) throw new P4kError('Not a zstd frame.');
  let p = pos + 4;
  const fhd = buf[p++];
  const single = (fhd >> 5) & 1, checksum = (fhd >> 2) & 1;
  if (!single) p += 1;
  p += [0, 1, 2, 4][fhd & 3];
  const fcsFlag = fhd >> 6;
  p += fcsFlag === 0 ? (single ? 1 : 0) : fcsFlag === 1 ? 2 : fcsFlag === 2 ? 4 : 8;
  for (;;) {
    if (p + 3 > buf.length) throw new P4kError('Truncated zstd frame.');
    const h = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16);
    const last = h & 1, type = (h >> 1) & 3, size = h >> 3;
    if (type === 3) throw new P4kError('Bad zstd block.');
    p += 3 + (type === 1 ? 1 : size);
    if (p > buf.length) throw new P4kError('Truncated zstd frame.');
    if (last) break;
  }
  if (checksum) p += 4;
  if (p > buf.length) throw new P4kError('Truncated zstd frame.');
  return p - pos;
}

/** Decompress one or more zstd frames, ignoring zero padding after them. */
export function zstdDecompressPadded(buf) {
  const parts = [];
  let p = 0;
  while (p < buf.length) {
    if (buf.length - p >= 4 && buf.readUInt32LE(p) === 0xfd2fb528) {
      const n = zstdFrameLength(buf, p);
      parts.push(zlib.zstdDecompressSync(buf.subarray(p, p + n)));
      p += n;
    } else if (buf.length - p >= 8 && (buf.readUInt32LE(p) & 0xfffffff0) === 0x184d2a50) {
      p += 8 + buf.readUInt32LE(p + 4); // skippable frame
    } else if (buf.subarray(p).every((b) => b === 0)) {
      break;
    } else {
      throw new P4kError('Unexpected bytes after zstd data.');
    }
  }
  return parts.length === 1 ? parts[0] : Buffer.concat(parts);
}

const norm = (name) => name.replace(/\\/g, '/').toLowerCase();
const globRe = (glob) =>
  new RegExp('^' + norm(glob).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$');

export class P4k {
  constructor(path) {
    this.path = path;
    this.fd = openSync(path, 'r');
    this.size = fstatSync(this.fd).size;
    this.entries = [];
    this.byName = new Map();
  }

  close() { closeSync(this.fd); }

  readAt(pos, len) {
    const buf = Buffer.alloc(len);
    let got = 0;
    while (got < len) {
      const n = readSync(this.fd, buf, got, Math.min(len - got, 1 << 26), pos + got);
      if (!n) throw new P4kError(`Unexpected end of file at ${pos + got}.`);
      got += n;
    }
    return buf;
  }

  /** Find the central directory and index every entry. */
  load() {
    const T = Math.min(65536, this.size);
    const tail = this.readAt(this.size - T, T);
    if (tail.subarray(Math.max(0, T - 175)).includes(Buffer.from('JiJi')))
      throw new P4kError('This looks like the newer "v2" p4k layout, which this reader does not support yet.');
    let eocd = -1;
    for (let i = T - 22; i >= 0; i--) if (tail.readUInt32LE(i) === SIG_EOCD) { eocd = i; break; }
    if (eocd < 0) throw new P4kError('No ZIP end record found. This is not a p4k layout this reader knows.');
    let total = tail.readUInt16LE(eocd + 10), cdSize = tail.readUInt32LE(eocd + 12), cdOff = tail.readUInt32LE(eocd + 16);
    if (total === 0xffff || cdSize === SENT || cdOff === SENT) {
      if (eocd < 20 || tail.readUInt32LE(eocd - 20) !== SIG_LOC64) throw new P4kError('ZIP64 locator missing.');
      const z64 = Number(tail.readBigUInt64LE(eocd - 20 + 8));
      const z = this.readAt(z64, 56);
      if (z.readUInt32LE(0) !== SIG_EOCD64) throw new P4kError('ZIP64 end record missing.');
      total = Number(z.readBigUInt64LE(32)); cdSize = Number(z.readBigUInt64LE(40)); cdOff = Number(z.readBigUInt64LE(48));
    }
    if (cdSize > MAX_CD_BYTES || cdOff + cdSize > this.size) throw new P4kError('Central directory size looks wrong.');
    const cd = this.readAt(cdOff, cdSize);
    let p = 0;
    for (let i = 0; i < total; i++) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== SIG_CD) throw new P4kError(`Bad directory entry ${i}.`);
      const method = cd.readUInt16LE(p + 10), crc = cd.readUInt32LE(p + 16);
      let csize = cd.readUInt32LE(p + 20), usize = cd.readUInt32LE(p + 24), off = cd.readUInt32LE(p + 42);
      const nl = cd.readUInt16LE(p + 28), el = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32);
      const name = cd.toString('utf8', p + 46, p + 46 + nl);
      let q = p + 46 + nl; const qe = q + el;
      while (q + 4 <= qe) {
        const id = cd.readUInt16LE(q), len = cd.readUInt16LE(q + 2);
        if (id === 1) {
          let r = q + 4;
          const take = () => { const v = Number(cd.readBigUInt64LE(r)); r += 8; return v; };
          if (usize === SENT) usize = take();
          if (csize === SENT) csize = take();
          if (off === SENT) off = take();
          break;
        }
        q += 4 + len;
      }
      const e = { name, method, crc, csize, usize, off };
      this.entries.push(e);
      this.byName.set(norm(name), e);
      p += 46 + nl + el + cl;
    }
    return this;
  }

  find(glob) {
    const re = globRe(glob);
    return this.entries.filter((e) => re.test(norm(e.name)));
  }

  get(name) { return this.byName.get(norm(name)) || null; }

  /** Return the file's bytes, decrypted, decompressed and CRC-checked. */
  read(entry, { verify = true } = {}) {
    const e = typeof entry === 'string' ? this.get(entry) : entry;
    if (!e) throw new P4kError(`Not in the archive: ${entry}`);
    const h = this.readAt(e.off, 30);
    const sig = h.readUInt32LE(0);
    if (sig !== SIG_LOCAL && sig !== SIG_LOCAL_ENC) throw new P4kError(`Bad local header for ${e.name}.`);
    const start = e.off + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
    let data = this.readAt(start, e.csize);
    if (sig === SIG_LOCAL_ENC) {
      const n = data.length - (data.length % 16);
      const d = createDecipheriv('aes-128-cbc', P4K_KEY, Buffer.alloc(16));
      d.setAutoPadding(false);
      data = Buffer.concat([d.update(data.subarray(0, n)), d.final(), data.subarray(n)]);
    }
    let out;
    if (e.method === 0) out = data.subarray(0, e.usize);
    else if (e.method === 100) out = zstdDecompressPadded(data);
    else throw new P4kError(`Unsupported compression method ${e.method} for ${e.name}.`);
    if (out.length !== e.usize) throw new P4kError(`Size mismatch for ${e.name}: expected ${e.usize}, got ${out.length}.`);
    if (verify && e.crc !== 0 && crc32c(out) !== e.crc) throw new P4kError(`CRC mismatch for ${e.name}.`);
    return out;
  }
}
