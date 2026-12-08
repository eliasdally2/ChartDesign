/**
 * Minimal TrueType subsetter: keeps only the glyphs needed for some text.
 *
 * Embedding the whole font in every SVG/Markdown export costs ~200 KB per
 * style; a subset for a chart's text is a few KB. Hinting instructions,
 * kerning and layout tables are dropped (browsers render fine without them).
 */

const TAGS_KEPT = ['OS/2', 'cmap', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'name', 'post'];

class Reader {
  v: DataView;
  constructor(buf: ArrayBuffer | Uint8Array) {
    const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    this.v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  }
  u8 = (o: number) => this.v.getUint8(o);
  u16 = (o: number) => this.v.getUint16(o);
  i16 = (o: number) => this.v.getInt16(o);
  u32 = (o: number) => this.v.getUint32(o);
}

interface Table {
  offset: number;
  length: number;
}

function readTables(r: Reader): Map<string, Table> {
  const n = r.u16(4);
  const tables = new Map<string, Table>();
  for (let i = 0; i < n; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(r.u8(rec), r.u8(rec + 1), r.u8(rec + 2), r.u8(rec + 3));
    tables.set(tag, { offset: r.u32(rec + 8), length: r.u32(rec + 12) });
  }
  return tables;
}

/** Looks up code points in the font's Unicode cmap (format 4 or 12). */
function cmapLookup(r: Reader, cmap: Table): (cp: number) => number {
  const n = r.u16(cmap.offset + 2);
  let f4 = -1;
  let f12 = -1;
  for (let i = 0; i < n; i++) {
    const rec = cmap.offset + 4 + i * 8;
    const pid = r.u16(rec);
    const eid = r.u16(rec + 2);
    const off = cmap.offset + r.u32(rec + 4);
    const fmt = r.u16(off);
    if (fmt === 12 && ((pid === 3 && eid === 10) || pid === 0)) f12 = off;
    if (fmt === 4 && ((pid === 3 && eid === 1) || pid === 0)) f4 = off;
  }
  if (f12 >= 0) {
    const groups = r.u32(f12 + 12);
    return (cp) => {
      let lo = 0;
      let hi = groups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const g = f12 + 16 + mid * 12;
        const start = r.u32(g);
        const end = r.u32(g + 4);
        if (cp < start) hi = mid - 1;
        else if (cp > end) lo = mid + 1;
        else return r.u32(g + 8) + (cp - start);
      }
      return 0;
    };
  }
  if (f4 < 0) throw new Error('Font has no Unicode cmap');
  const segX2 = r.u16(f4 + 6);
  const ends = f4 + 14;
  const starts = ends + segX2 + 2;
  const deltas = starts + segX2;
  const ranges = deltas + segX2;
  return (cp) => {
    if (cp > 0xffff) return 0;
    for (let s = 0; s < segX2; s += 2) {
      if (cp > r.u16(ends + s)) continue;
      const start = r.u16(starts + s);
      if (cp < start) return 0;
      const delta = r.u16(deltas + s);
      const ro = r.u16(ranges + s);
      if (ro === 0) return (cp + delta) & 0xffff;
      const gid = r.u16(ranges + s + ro + (cp - start) * 2);
      return gid === 0 ? 0 : (gid + delta) & 0xffff;
    }
    return 0;
  };
}

const view = (u: Uint8Array) => new DataView(u.buffer, u.byteOffset, u.byteLength);

class Writer {
  bytes: number[] = [];
  u8(v: number) {
    this.bytes.push(v & 0xff);
  }
  u16(v: number) {
    this.bytes.push((v >> 8) & 0xff, v & 0xff);
  }
  u32(v: number) {
    this.bytes.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  }
  raw(a: Uint8Array | number[]) {
    for (const b of a) this.bytes.push(b);
  }
  pad4() {
    while (this.bytes.length % 4) this.bytes.push(0);
  }
  pad2() {
    if (this.bytes.length % 2) this.bytes.push(0);
  }
  out() {
    return Uint8Array.from(this.bytes);
  }
}

function checksum(b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < b.length; i += 4) {
    sum = (sum + (((b[i] ?? 0) << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0))) >>> 0;
  }
  return sum;
}

function nameTable(family: string, style: string): Uint8Array {
  const records: [number, string][] = [
    [1, family],
    [2, style],
    [4, `${family} ${style}`],
    [6, `${family.replace(/\s/g, '')}-${style.replace(/\s/g, '')}`],
  ];
  const strings = records.map(([, s]) => {
    const w = new Writer();
    for (const ch of s) w.u16(ch.charCodeAt(0));
    return w.out();
  });
  const w = new Writer();
  w.u16(0);
  w.u16(records.length);
  w.u16(6 + records.length * 12);
  let off = 0;
  records.forEach(([id], i) => {
    w.u16(3);
    w.u16(1);
    w.u16(0x409);
    w.u16(id);
    w.u16(strings[i].length);
    w.u16(off);
    off += strings[i].length;
  });
  for (const s of strings) w.raw(s);
  return w.out();
}

function cmapTable(map: [number, number][]): Uint8Array {
  // One segment per code point, then the required 0xFFFF terminator.
  const segs = map.filter(([cp]) => cp <= 0xfffe).sort((a, b) => a[0] - b[0]);
  const segCount = segs.length + 1;
  const searchRange = 2 * 2 ** Math.floor(Math.log2(segCount));
  const sub = new Writer();
  sub.u16(4);
  sub.u16(16 + segCount * 8);
  sub.u16(0);
  sub.u16(segCount * 2);
  sub.u16(searchRange);
  sub.u16(Math.log2(searchRange / 2));
  sub.u16(segCount * 2 - searchRange);
  for (const [cp] of segs) sub.u16(cp);
  sub.u16(0xffff);
  sub.u16(0);
  for (const [cp] of segs) sub.u16(cp);
  sub.u16(0xffff);
  for (const [cp, gid] of segs) sub.u16((gid - cp) & 0xffff);
  sub.u16(1);
  for (let i = 0; i < segCount; i++) sub.u16(0);
  const w = new Writer();
  w.u16(0);
  w.u16(1);
  w.u16(3);
  w.u16(1);
  w.u32(12);
  w.raw(sub.out());
  return w.out();
}

export function subsetTtf(font: ArrayBuffer | Uint8Array, text: string, names = { family: 'Subset', style: 'Regular' }): Uint8Array {
  // Work on a plain copy: Node's Buffer.slice() returns views, not copies.
  const src = new Uint8Array(font instanceof Uint8Array ? font : new Uint8Array(font));
  const r = new Reader(src);
  const t = readTables(r);
  for (const tag of TAGS_KEPT) if (!t.has(tag)) throw new Error(`Font is missing the ${tag} table`);
  const head = t.get('head')!;
  const longLoca = r.i16(head.offset + 50) === 1;
  const numGlyphs = r.u16(t.get('maxp')!.offset + 4);
  const numHMetrics = r.u16(t.get('hhea')!.offset + 34);
  const loca = t.get('loca')!.offset;
  const glyf = t.get('glyf')!.offset;
  const hmtx = t.get('hmtx')!.offset;
  const glyphRange = (g: number): [number, number] =>
    longLoca
      ? [r.u32(loca + g * 4), r.u32(loca + g * 4 + 4)]
      : [r.u16(loca + g * 2) * 2, r.u16(loca + g * 2 + 2) * 2];

  const lookup = cmapLookup(r, t.get('cmap')!);
  const codes = new Set<number>([0x20]);
  for (const ch of text) codes.add(ch.codePointAt(0)!);
  const charMap: [number, number][] = [];
  const wanted = new Set<number>([0]);
  for (const cp of codes) {
    const gid = lookup(cp);
    if (gid > 0 && gid < numGlyphs) {
      charMap.push([cp, gid]);
      wanted.add(gid);
    }
  }
  // Composite glyphs pull in their components.
  const COMPONENT_ARGS_WORDS = 0x1;
  const HAS_SCALE = 0x8;
  const MORE = 0x20;
  const XY_SCALE = 0x40;
  const TWO_BY_TWO = 0x80;
  const HAS_INSTR = 0x100;
  const componentsOf = (g: number): { gid: number }[] => {
    const [a, b] = glyphRange(g);
    if (b <= a || r.i16(glyf + a) >= 0) return [];
    const out: { gid: number }[] = [];
    let p = glyf + a + 10;
    for (;;) {
      const flags = r.u16(p);
      out.push({ gid: r.u16(p + 2) });
      p += 4 + (flags & COMPONENT_ARGS_WORDS ? 4 : 2);
      if (flags & HAS_SCALE) p += 2;
      else if (flags & XY_SCALE) p += 4;
      else if (flags & TWO_BY_TWO) p += 8;
      if (!(flags & MORE)) break;
    }
    return out;
  };
  const stack = [...wanted];
  while (stack.length) {
    for (const c of componentsOf(stack.pop()!)) {
      if (!wanted.has(c.gid)) {
        wanted.add(c.gid);
        stack.push(c.gid);
      }
    }
  }
  const order = [...wanted].sort((a, b) => a - b);
  const newId = new Map(order.map((g, i) => [g, i]));

  // glyf + loca (long), with hinting instructions removed.
  const glyfW = new Writer();
  const offsets: number[] = [];
  for (const g of order) {
    offsets.push(glyfW.bytes.length);
    const [a, b] = glyphRange(g);
    if (b <= a) continue;
    const data = src.slice(glyf + a, glyf + b);
    const dv = view(data);
    const contours = dv.getInt16(0);
    if (contours >= 0) {
      const instrAt = 10 + contours * 2;
      const instrLen = dv.getUint16(instrAt);
      // Find the exact end of the point data (the source may be padded).
      const points = contours > 0 ? dv.getUint16(10 + (contours - 1) * 2) + 1 : 0;
      let q = instrAt + 2 + instrLen;
      let coordBytes = 0;
      for (let i = 0; i < points; ) {
        const f = data[q++];
        let rep = 1;
        if (f & 0x8) rep += data[q++];
        coordBytes += rep * ((f & 0x2 ? 1 : f & 0x10 ? 0 : 2) + (f & 0x4 ? 1 : f & 0x20 ? 0 : 2));
        i += rep;
      }
      glyfW.raw(data.subarray(0, instrAt));
      glyfW.u16(0);
      glyfW.raw(data.subarray(instrAt + 2 + instrLen, q + coordBytes));
    } else {
      let p = 10;
      let last = 0;
      for (;;) {
        const flags = dv.getUint16(p);
        dv.setUint16(p + 2, newId.get(dv.getUint16(p + 2))!);
        last = p;
        p += 4 + (flags & COMPONENT_ARGS_WORDS ? 4 : 2);
        if (flags & HAS_SCALE) p += 2;
        else if (flags & XY_SCALE) p += 4;
        else if (flags & TWO_BY_TWO) p += 8;
        if (!(flags & MORE)) break;
      }
      dv.setUint16(last, dv.getUint16(last) & ~HAS_INSTR);
      glyfW.raw(data.subarray(0, p));
    }
    glyfW.pad2();
  }
  offsets.push(glyfW.bytes.length);
  const locaW = new Writer();
  for (const o of offsets) locaW.u32(o);

  // hmtx: one full metric per glyph.
  const hmtxW = new Writer();
  let maxAdvance = 0;
  for (const g of order) {
    const adv = r.u16(hmtx + Math.min(g, numHMetrics - 1) * 4);
    const lsb = g < numHMetrics ? r.i16(hmtx + g * 4 + 2) : r.i16(hmtx + numHMetrics * 4 + (g - numHMetrics) * 2);
    maxAdvance = Math.max(maxAdvance, adv);
    hmtxW.u16(adv);
    hmtxW.u16(lsb & 0xffff);
  }

  const copy = (tag: string) => {
    const tb = t.get(tag)!;
    return src.slice(tb.offset, tb.offset + tb.length);
  };
  const headB = copy('head');
  const hv = view(headB);
  hv.setUint32(8, 0); // checkSumAdjustment, set below
  hv.setInt16(50, 1); // long loca
  const hheaB = copy('hhea');
  view(hheaB).setUint16(34, order.length);
  view(hheaB).setUint16(10, maxAdvance);
  const maxpB = copy('maxp');
  view(maxpB).setUint16(4, order.length);
  const postB = copy('post').slice(0, 32);
  view(postB).setUint32(0, 0x00030000);

  const tables: [string, Uint8Array][] = [
    ['OS/2', copy('OS/2')],
    ['cmap', cmapTable(charMap.map(([cp, g]) => [cp, newId.get(g)!]))],
    ['glyf', glyfW.out()],
    ['head', headB],
    ['hhea', hheaB],
    ['hmtx', hmtxW.out()],
    ['loca', locaW.out()],
    ['maxp', maxpB],
    ['name', nameTable(names.family, names.style)],
    ['post', postB],
  ];

  const out = new Writer();
  const n = tables.length;
  const searchRange = 16 * 2 ** Math.floor(Math.log2(n));
  out.u32(0x00010000);
  out.u16(n);
  out.u16(searchRange);
  out.u16(Math.log2(searchRange / 16));
  out.u16(n * 16 - searchRange);
  let offset = 12 + n * 16;
  const placed: number[] = [];
  for (const [tag, data] of tables) {
    for (const ch of tag) out.u8(ch.charCodeAt(0));
    out.u32(checksum(data));
    out.u32(offset);
    out.u32(data.length);
    placed.push(offset);
    offset += Math.ceil(data.length / 4) * 4;
  }
  for (const [, data] of tables) {
    out.raw(data);
    out.pad4();
  }
  const result = out.out();
  const headAt = placed[tables.findIndex(([tag]) => tag === 'head')];
  const adj = (0xb1b0afba - checksum(result)) >>> 0;
  view(result).setUint32(headAt + 8, adj);
  return result;
}
