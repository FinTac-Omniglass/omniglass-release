// Read-only reader for Star Citizen's DataForge database (Game2.dcb, format version 8).
// Layout was worked out from a real 4.10 file and is self-checking: the table sizes plus the instance data
// must add up to the exact file length, or the constructor refuses to continue. No code is copied from other tools.
//
//   GUID text   see guidString() below
//   header      30 x u32: [0]=0 [1]=version(8) [2],[3]=0, then 24 table counts, then text size, names size
//   tables      structs(16) props(12) enums(8) mappings(8) records(36)
//               bool(1) i8(1) i16(2) i32(4) i64(8) u8(1) u16(2) u32(4) u64(8) f32(4) f64(8) guid(16)
//               stringId(4) locale(4) enum(4) strong(8) weak(8) reference(20) enumOption(4)
//   text        file paths and string values
//   names       struct, property, enum, record names, and category tags
//   instances   for each mapping (count, structIndex): count x size(struct) bytes, in mapping order
//
// A struct's size is the sum of its property sizes, parents first. Arrays take 8 bytes (count, first index).
export class DcbError extends Error {}

const ELEMENT = [16, 12, 8, 8, 36, 1, 1, 2, 4, 8, 1, 2, 4, 8, 4, 8, 16, 4, 4, 4, 8, 8, 20, 4];
const TABLE = ['struct', 'prop', 'enum', 'mapping', 'record', 'bool', 'i8', 'i16', 'i32', 'i64', 'u8', 'u16', 'u32', 'u64',
  'f32', 'f64', 'guid', 'stringId', 'locale', 'enumVal', 'strong', 'weak', 'ref', 'enumOpt'];
const NULL = 0xffffffff;

export const T = { BOOL: 1, I8: 2, I16: 3, I32: 4, I64: 5, U8: 6, U16: 7, U32: 8, U64: 9, STRING: 0xa, F32: 0xb, F64: 0xc,
  LOCALE: 0xd, GUID: 0xe, ENUM: 0xf, CLASS: 0x10, STRONG: 0x110, WEAK: 0x210, REF: 0x310 };
const SCALAR_SIZE = { [T.BOOL]: 1, [T.I8]: 1, [T.I16]: 2, [T.I32]: 4, [T.I64]: 8, [T.U8]: 1, [T.U16]: 2, [T.U32]: 4, [T.U64]: 8,
  [T.STRING]: 4, [T.F32]: 4, [T.F64]: 8, [T.LOCALE]: 4, [T.GUID]: 16, [T.ENUM]: 4, [T.STRONG]: 8, [T.WEAK]: 8, [T.REF]: 20 };

export function guidString(b, o) {
  // The game's text form is each 8-byte half of the 16 bytes read as a big-endian number, then cut 8-4-4-4-12.
  // (This matches the GUIDs embedded in record names such as StarMapObjectType.<guid>.)
  const hex = Buffer.concat([Buffer.from(b.subarray(o, o + 8)).reverse(), Buffer.from(b.subarray(o + 8, o + 16)).reverse()]).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export class DataCore {
  constructor(buf) {
    this.b = buf;
    if (buf.length < 120) throw new DcbError('File too small to be a DataForge database.');
    const w = (i) => buf.readUInt32LE(i * 4);
    if (w(1) !== 8) throw new DcbError(`Unsupported DataForge version ${w(1)} (this reader knows version 8).`);
    this.count = {}; this.off = {};
    let p = 120;
    TABLE.forEach((n, i) => { this.count[n] = w(4 + i); this.off[n] = p; p += this.count[n] * ELEMENT[i]; });
    this.off.text = p; p += w(28);
    this.off.names = p; p += w(29);
    this.off.inst = p;
    if (p > buf.length) throw new DcbError('Tables run past the end of the file.');
    this.sizeMemo = new Map(); this.propMemo = new Map();
    this._buildMappings();
    if (this.instBytes !== buf.length - this.off.inst)
      throw new DcbError(`Layout check failed: instance data should be ${this.instBytes} bytes but ${buf.length - this.off.inst} remain. The format has probably changed.`);
    this.structIndexByName = null;
  }

  // ---- strings
  _cstr(base, o) {
    const b = this.b; let s = base + o, e = s;
    while (e < b.length && b[e] !== 0) e++;
    return b.toString('utf8', s, e);
  }
  text(o) { return this._cstr(this.off.text, o); }
  name(o) { return this._cstr(this.off.names, o); }

  // ---- definitions
  struct(i) {
    const o = this.off.struct + i * 16, b = this.b;
    return { name: this.name(b.readUInt32LE(o)), parent: b.readInt32LE(o + 4), n: b.readUInt16LE(o + 8), first: b.readUInt16LE(o + 10) };
  }
  structName(i) { return this.struct(i).name; }
  _prop(i) {
    const o = this.off.prop + i * 12, b = this.b;
    return { name: this.name(b.readUInt32LE(o)), struct: b.readUInt16LE(o + 4), type: b.readUInt16LE(o + 6), conv: b.readUInt16LE(o + 8) };
  }
  /** All properties of a struct in storage order: inherited ones first. */
  props(si) {
    let r = this.propMemo.get(si);
    if (r) return r;
    const s = this.struct(si);
    r = s.parent >= 0 ? this.props(s.parent).slice() : [];
    for (let k = 0; k < s.n; k++) r.push(this._prop(s.first + k));
    this.propMemo.set(si, r);
    return r;
  }
  sizeOf(si) {
    let z = this.sizeMemo.get(si);
    if (z !== undefined) return z;
    z = 0;
    for (const q of this.props(si)) {
      if (q.conv !== 0) z += 8;
      else if (q.type === T.CLASS) z += this.sizeOf(q.struct);
      else {
        const s = SCALAR_SIZE[q.type];
        if (s === undefined) throw new DcbError(`Unknown property type 0x${q.type.toString(16)} in ${this.structName(si)}.`);
        z += s;
      }
    }
    this.sizeMemo.set(si, z);
    return z;
  }
  _buildMappings() {
    this.map = new Map(); // struct index -> { base, count }
    let base = this.off.inst;
    for (let i = 0; i < this.count.mapping; i++) {
      const o = this.off.mapping + i * 8;
      const count = this.b.readUInt32LE(o), si = this.b.readUInt32LE(o + 4);
      if (si >= this.count.struct) throw new DcbError(`Mapping ${i} names a struct that does not exist.`);
      this.map.set(si, { base, count });
      base += count * this.sizeOf(si);
    }
    this.instBytes = base - this.off.inst;
  }

  // ---- records
  record(i) {
    const o = this.off.record + i * 36, b = this.b;
    return {
      index: i, name: this.name(b.readUInt32LE(o)), file: this.text(b.readUInt32LE(o + 4)), tag: this.name(b.readUInt32LE(o + 8)),
      struct: b.readUInt32LE(o + 12), id: guidString(b, o + 16), instance: b.readUInt16LE(o + 32),
    };
  }
  *records() { for (let i = 0; i < this.count.record; i++) yield this.record(i); }

  // ---- instances
  instanceOffset(si, ii) {
    const m = this.map.get(si);
    if (!m || ii >= m.count) throw new DcbError(`No instance ${ii} of struct ${si}.`);
    return m.base + ii * this.sizeOf(si);
  }
  /** Read one struct instance into a plain object. Pointers become { $ptr: [structName, instanceIndex] }. */
  instance(si, ii, depth = 4) { return this._readStruct(si, this.instanceOffset(si, ii), depth); }
  _readStruct(si, pos, depth) {
    const out = {};
    for (const q of this.props(si)) {
      if (q.conv !== 0) { out[q.name] = this._readArray(q, pos, depth); pos += 8; }
      else if (q.type === T.CLASS) { out[q.name] = depth > 0 ? this._readStruct(q.struct, pos, depth - 1) : { $class: this.structName(q.struct) }; pos += this.sizeOf(q.struct); }
      else { out[q.name] = this._readScalar(q.type, pos); pos += SCALAR_SIZE[q.type]; }
    }
    return out;
  }
  _readScalar(type, p) {
    const b = this.b;
    switch (type) {
      case T.BOOL: return b[p] !== 0;
      case T.I8: return b.readInt8(p);
      case T.I16: return b.readInt16LE(p);
      case T.I32: return b.readInt32LE(p);
      case T.I64: { const v = b.readBigInt64LE(p); return Number.isSafeInteger(Number(v)) ? Number(v) : v; }
      case T.U8: return b[p];
      case T.U16: return b.readUInt16LE(p);
      case T.U32: return b.readUInt32LE(p);
      case T.U64: { const v = b.readBigUInt64LE(p); return Number.isSafeInteger(Number(v)) ? Number(v) : v; }
      case T.STRING: return this.text(b.readUInt32LE(p));
      case T.F32: return b.readFloatLE(p);
      case T.F64: return b.readDoubleLE(p);
      case T.LOCALE: return this.text(b.readUInt32LE(p));
      case T.GUID: return guidString(b, p);
      case T.ENUM: return this.text(b.readUInt32LE(p));
      case T.STRONG: case T.WEAK: { const s = b.readUInt32LE(p), i = b.readUInt32LE(p + 4); return s === NULL ? null : { $ptr: [this.structName(s), i] }; }
      case T.REF: { const i = b.readUInt32LE(p), s = guidString(b, p + 4); return s === '00000000-0000-0000-0000-000000000000' ? null : { $ref: s, i }; }
      default: throw new DcbError(`Unknown property type 0x${type.toString(16)}.`);
    }
  }
  _readArray(q, p, depth) {
    const count = this.b.readUInt32LE(p), first = this.b.readUInt32LE(p + 4), out = [];
    const tbl = { [T.BOOL]: 'bool', [T.I8]: 'i8', [T.I16]: 'i16', [T.I32]: 'i32', [T.I64]: 'i64', [T.U8]: 'u8', [T.U16]: 'u16', [T.U32]: 'u32', [T.U64]: 'u64',
      [T.STRING]: 'stringId', [T.F32]: 'f32', [T.F64]: 'f64', [T.LOCALE]: 'locale', [T.GUID]: 'guid', [T.ENUM]: 'enumVal', [T.STRONG]: 'strong', [T.WEAK]: 'weak', [T.REF]: 'ref' }[q.type];
    for (let k = 0; k < count; k++) {
      if (q.type === T.CLASS) out.push(depth > 0 ? this.instance(q.struct, first + k, depth - 1) : { $class: this.structName(q.struct), i: first + k });
      else {
        const idx = first + k;
        if (idx >= this.count[tbl]) throw new DcbError(`Array index ${idx} is outside the ${tbl} table.`);
        out.push(this._readScalar(q.type, this.off[tbl] + idx * ELEMENT[TABLE.indexOf(tbl)]));
      }
    }
    return out;
  }
  /** Resolve a { $ptr } value. */
  deref(ptr, depth = 3) {
    if (!ptr || !ptr.$ptr) return null;
    if (!this.structIndexByName) { this.structIndexByName = new Map(); for (let i = 0; i < this.count.struct; i++) this.structIndexByName.set(this.structName(i), i); }
    return this.instance(this.structIndexByName.get(ptr.$ptr[0]), ptr.$ptr[1], depth);
  }
  recordData(rec, depth = 4) { return this.instance(rec.struct, rec.instance, depth); }
}
