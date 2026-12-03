import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCipheriv, randomBytes } from 'node:crypto';
import zlib from 'node:zlib';
import { P4k, P4kError, P4K_KEY, crc32c, zstdFrameLength, zstdDecompressPadded } from '../tools/p4k/reader.js';

const SENT = 0xffffffff;
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };

/** Build a small archive shaped like a real 4.10 Data.p4k (zip64 extras, sentinel sizes, zero padding, 16-byte comment). */
function build(entries, { pad = 3000, jiji = false, badCrcFor = null } = {}) {
  const parts = []; let pos = 0;
  const push = (b) => { parts.push(b); pos += b.length; };
  const meta = [];
  for (const e of entries) {
    let body = e.method === 100 ? zlib.zstdCompressSync(e.data) : e.data;
    if (e.encrypted) {
      const padded = Buffer.concat([body, Buffer.alloc((16 - (body.length % 16)) % 16)]);
      const c = createCipheriv('aes-128-cbc', P4K_KEY, Buffer.alloc(16)); c.setAutoPadding(false);
      body = Buffer.concat([c.update(padded), c.final()]);
    }
    const name = Buffer.from(e.name);
    const extra = Buffer.concat([u16(1), u16(32), u64(e.data.length), u64(body.length), u64(0), u64(0)]);
    const off = pos;
    push(Buffer.concat([u32(e.encrypted ? 0x14034b50 : 0x04034b50), u16(45), u16(0), u16(e.method), u16(0), u16(0x21),
      u32(0), u32(SENT), u32(SENT), u16(name.length), u16(extra.length), name, extra, body]));
    meta.push({ e, name, off, csize: body.length, crc: (crc32c(e.data) ^ (e.name === badCrcFor ? 1 : 0)) >>> 0 });
  }
  const cdOff = pos;
  for (const m of meta) {
    const extra = Buffer.concat([u16(1), u16(32), u64(m.e.data.length), u64(m.csize), u64(m.off), u64(0), u16(0xb44e), u16(4), Buffer.alloc(4)]);
    push(Buffer.concat([u32(0x02014b50), u16(45), u16(45), u16(0), u16(m.e.method), u16(0), u16(0x21), u32(m.crc), u32(SENT), u32(SENT),
      u16(m.name.length), u16(extra.length), u16(0), u16(0), u16(0), u32(0), u32(SENT), m.name, extra]));
  }
  const cdSize = pos - cdOff, z64 = pos;
  push(Buffer.concat([u32(0x06064b50), u64(44), u16(45), u16(45), u32(0), u32(0), u64(meta.length), u64(meta.length), u64(cdSize), u64(cdOff)]));
  push(Buffer.concat([u32(0x07064b50), u32(0), u64(z64), u32(1)]));
  push(Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(0xffff), u16(0xffff), u32(SENT), u32(SENT), u16(16), Buffer.alloc(16, 0x41)]));
  const tail = Buffer.alloc(pad);
  if (jiji) tail.write('JiJi', tail.length - 4, 'latin1');
  push(tail);
  return Buffer.concat(parts);
}

const dir = mkdtempSync(join(tmpdir(), 'p4k-'));
let n = 0;
function open(buf) { const f = join(dir, `a${n++}.p4k`); writeFileSync(f, buf); return new P4k(f).load(); }
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));

const noise = randomBytes(150_000);
const text = Buffer.from('ShopName=Tammany and Sons\n'.repeat(5000));
const sample = [
  { name: 'Data\\Localization\\english\\global.ini', data: text, method: 100, encrypted: true },
  { name: 'Data\\Game2.dcb', data: Buffer.concat([noise, text]), method: 100, encrypted: false },
  { name: 'Data\\Objects\\plain.txt', data: Buffer.from('stored, not compressed'), method: 0, encrypted: false },
  { name: 'Data\\Objects\\secret.bin', data: Buffer.from('stored but encrypted, length not a multiple of sixteen'), method: 0, encrypted: true },
  { name: 'Data\\Objects\\empty.txt', data: Buffer.alloc(0), method: 0, encrypted: false },
];

test('index: finds the end record past zero padding and lists every entry', () => {
  const p = open(build(sample));
  assert.equal(p.entries.length, sample.length);
  assert.equal(p.get('data/game2.dcb').usize, noise.length + text.length);
  p.close();
});

test('find: globs are case-insensitive and treat both slash styles the same', () => {
  const p = open(build(sample));
  assert.deepEqual(p.find('Data/Localization/*/global.ini').map((e) => e.name), ['Data\\Localization\\english\\global.ini']);
  assert.equal(p.find('data\\objects\\*').length, 3);
  assert.equal(p.find('*.DCB').length, 1);
  assert.equal(p.find('nothing*').length, 0);
  p.close();
});

test('read: store, zstd, encrypted zstd, encrypted store and empty files all come back exact', () => {
  const p = open(build(sample));
  for (const s of sample) assert.ok(p.read(s.name).equals(s.data), s.name);
  p.close();
});

test('read: a missing name is a clear error, not a crash', () => {
  const p = open(build(sample));
  assert.throws(() => p.read('Data/nope.txt'), /Not in the archive/);
  p.close();
});

test('read: a corrupted file is caught by the CRC check, and can be read unchecked on purpose', () => {
  const p = open(build(sample, { badCrcFor: 'Data\\Game2.dcb' }));
  assert.throws(() => p.read('Data/Game2.dcb'), /CRC mismatch/);
  assert.ok(p.read('Data/Game2.dcb', { verify: false }).length > 0);
  assert.ok(p.read('Data/Objects/plain.txt').length > 0, 'other files unaffected');
  p.close();
});

test('read: an unknown compression method is refused by name', () => {
  const b = build([{ name: 'x.bin', data: Buffer.from('hello'), method: 0, encrypted: false }]);
  const p = open(b);
  p.entries[0].method = 99;
  assert.throws(() => p.read('x.bin'), /Unsupported compression method 99/);
  p.close();
});

test('load: refuses the v2 layout, non-archives and truncated files with plain messages', () => {
  assert.throws(() => open(build(sample, { jiji: true })), /"v2" p4k layout/);
  assert.throws(() => open(Buffer.from('this is not an archive at all'.repeat(100))), P4kError);
  const good = build(sample);
  assert.throws(() => open(good.subarray(0, good.length - 5000)), P4kError);
});

test('crc32c: matches the published check values', () => {
  assert.equal(crc32c(Buffer.from('123456789')), 0xe3069283);
  assert.equal(crc32c(Buffer.alloc(0)), 0);
  assert.equal(crc32c(Buffer.alloc(32)), 0x8a9136aa);
});

test('zstd frames: length is exact, with and without a checksum, and padding or several frames are handled', () => {
  const a = zlib.zstdCompressSync(Buffer.from('alpha '.repeat(2000)));
  assert.equal(zstdFrameLength(Buffer.concat([a, Buffer.alloc(40)])), a.length);
  let withSum = null;
  try { withSum = zlib.zstdCompressSync(Buffer.from('beta '.repeat(3000)), { params: { [zlib.constants.ZSTD_c_checksumFlag]: 1 } }); } catch { /* option unsupported here */ }
  if (withSum) assert.equal(zstdFrameLength(Buffer.concat([withSum, Buffer.alloc(9)])), withSum.length);
  const b = zlib.zstdCompressSync(Buffer.from('gamma'));
  const out = zstdDecompressPadded(Buffer.concat([a, b, Buffer.alloc(77)]));
  assert.equal(out.toString(), 'alpha '.repeat(2000) + 'gamma');
  assert.throws(() => zstdDecompressPadded(Buffer.concat([a, Buffer.from('junk bytes')])), P4kError);
  assert.throws(() => zstdFrameLength(Buffer.from('not zstd data')), P4kError);
  assert.throws(() => zstdFrameLength(a.subarray(0, a.length - 3)), P4kError);
});
