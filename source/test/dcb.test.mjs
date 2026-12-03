import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DataCore, DcbError, T, guidString } from '../tools/dcb/reader.js';

// ---- a tiny DataForge file builder, laid out the way the real 4.10 file is
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
const guidBytes = (hex32) => Buffer.concat([Buffer.from(hex32.slice(0, 16), 'hex').reverse(), Buffer.from(hex32.slice(16), 'hex').reverse()]);

function pool() {
  const parts = []; let size = 0; const seen = new Map();
  return { add(s) { if (seen.has(s)) return seen.get(s); const o = size; const b = Buffer.from(s + '\0'); parts.push(b); size += b.length; seen.set(s, o); return o; }, buf: () => Buffer.concat(parts) };
}

function build({ breakCount = false, version = 8 } = {}) {
  const text = pool(), names = pool();
  text.add('');
  // struct 0 Base: id i32, label string, flag bool.   struct 1 Derived (parent Base): kind enum, nums i32[], ptr strong, inner class Base, link ref
  const structs = [
    { name: 'Base', parent: -1, props: [['id', T.I32, 0, 0], ['label', T.STRING, 0, 0], ['flag', T.BOOL, 0, 0]] },
    { name: 'Derived', parent: 0, props: [['kind', T.ENUM, 0, 0], ['nums', T.I32, 2, 0], ['ptr', T.STRONG, 0, 0], ['inner', T.CLASS, 0, 0], ['link', T.REF, 0, 0]] },
  ];
  const propRows = []; const structRows = [];
  for (const s of structs) {
    const first = propRows.length;
    for (const [n, type, conv, st] of s.props) propRows.push(Buffer.concat([u32(names.add(n)), u16(st), u16(type), u16(conv), u16(0)]));
    structRows.push(Buffer.concat([u32(names.add(s.name)), i32(s.parent), u16(s.props.length), u16(first), u32(0)]));
  }
  const mapping = [[2, 0], [1, 1]]; // 2 Base instances, 1 Derived
  const recId = '0123456789abcdef0123456789abcdef';
  const recs = [
    Buffer.concat([u32(names.add('Base.One')), u32(text.add('a/one.xml')), u32(names.add('Cat')), u32(0), guidBytes('11111111222233334444555555555555'), u16(0), u16(0)]),
    Buffer.concat([u32(names.add('Derived.Main')), u32(text.add('a/main.xml')), u32(names.add('Cat')), u32(1), guidBytes(recId), u16(0), u16(0)]),
  ];
  const i32s = [10, 20, 30, 40], strong = [Buffer.concat([u32(0), u32(1)])], enumVals = [];
  const ref = Buffer.concat([u32(0), guidBytes('11111111222233334444555555555555')]);
  // instances: Base#0, Base#1, Derived#0 (inherited props first, then its own)
  const base = (id, label, flag) => Buffer.concat([i32(id), u32(text.add(label)), Buffer.from([flag])]);
  const derived = Buffer.concat([base(7, 'seven', 1), u32(text.add('Fancy')), u32(3), u32(1), Buffer.concat([u32(0), u32(1)]), base(9, 'inner', 0), ref]);
  const inst = Buffer.concat([base(1, 'one', 0), base(2, 'two', 1), derived]);
  const counts = { struct: 2, prop: propRows.length, enum: 0, mapping: 2, record: 2, bool: 0, i8: 0, i16: 0, i32: i32s.length, i64: 0, u8: 0, u16: 0, u32: 0, u64: 0, f32: 0, f64: 0, guid: 0, stringId: 0, locale: 0, enumVal: 0, strong: 1, weak: 0, ref: 0, enumOpt: 0 };
  if (breakCount) counts.i32 += 1;
  const header = Buffer.concat([u32(0), u32(version), u32(0), u32(0), ...Object.values(counts).map(u32), u32(text.buf().length), u32(names.buf().length)]);
  return Buffer.concat([header, ...structRows, ...propRows, ...mapping.map(([c, s]) => Buffer.concat([u32(c), u32(s)])), ...recs,
    ...i32s.map(i32), ...strong, text.buf(), names.buf(), inst]);
}

test('loads a small database and lists its records', () => {
  const dc = new DataCore(build());
  assert.deepEqual([...dc.records()].map((r) => [r.name, r.file, r.tag, dc.structName(r.struct)]),
    [['Base.One', 'a/one.xml', 'Cat', 'Base'], ['Derived.Main', 'a/main.xml', 'Cat', 'Derived']]);
});

test('reads scalars, strings, bools and inherited properties', () => {
  const dc = new DataCore(build());
  const [one] = [...dc.records()];
  assert.deepEqual(dc.recordData(one), { id: 1, label: 'one', flag: false });
  assert.deepEqual(dc.instance(0, 1), { id: 2, label: 'two', flag: true });
});

test('reads enums, simple arrays, pointers, inline classes and references', () => {
  const dc = new DataCore(build());
  const main = [...dc.records()][1];
  const d = dc.recordData(main);
  assert.equal(d.id, 7); assert.equal(d.label, 'seven'); assert.equal(d.flag, true);
  assert.equal(d.kind, 'Fancy');
  assert.deepEqual(d.nums, [20, 30, 40]);
  assert.deepEqual(d.ptr, { $ptr: ['Base', 1] });
  assert.deepEqual(d.inner, { id: 9, label: 'inner', flag: false });
  assert.equal(d.link.$ref, '11111111-2222-3333-4444-555555555555');
  assert.deepEqual(dc.deref(d.ptr), { id: 2, label: 'two', flag: true });
});

test('guids use the game\'s text form and match record ids', () => {
  const dc = new DataCore(build());
  const [, main] = [...dc.records()];
  assert.equal(main.id, '01234567-89ab-cdef-0123-456789abcdef');
  assert.equal(guidString(guidBytes('0123456789abcdef0123456789abcdef'), 0), main.id);
});

test('refuses a file whose layout does not add up, and unsupported versions', () => {
  assert.throws(() => new DataCore(build({ breakCount: true })), DcbError);
  assert.throws(() => new DataCore(build({ version: 9 })), /Unsupported DataForge version 9/);
  assert.throws(() => new DataCore(Buffer.alloc(20)), DcbError);
});

test('asking for an instance that does not exist is a clear error', () => {
  const dc = new DataCore(build());
  assert.throws(() => dc.instance(0, 5), /No instance 5/);
});
