/**
 * The layout engine: turns a chart (rows, boxes, arrows) into coordinates.
 *
 * Rules it guarantees:
 *  - every box in a row has the same width and height; text wraps to fit
 *  - arrows leave the middle of a box's bottom edge and enter the middle of
 *    the next box's top edge, using only vertical and horizontal lines
 *  - the children of a box are spaced evenly and centred under it, so arrows
 *    on either side mirror each other
 *  - a box fed by several boxes sits centred between them when there is room
 *  - labels sit beside their arrow, level with the middle of the arrow's own
 *    vertical stretch, on the outer side, never on the line
 */
import { buildForest, indexChart, normalize, orderedParents, type ChartIndex, type Forest } from '../model/graph';
import { ARROW_COLORS, resolveBoxStyle, type Arrow, type ArrowKind, type BoxStyle, type Chart } from '../model/types';
import { balancedWidth, LINE_HEIGHT, wrapText, type FontSpec, type Measure } from './text';

export const METRICS = {
  padX: 14,
  padY: 10,
  minBoxWidth: 96,
  hGap: 36,
  labelGap: 10,
  lineClear: 4,
  labelOffset: 8,
  symbolR: 7,
  symbolGap: 5,
  arrowLen: 9,
  arrowHalfWidth: 4.5,
  stroke: 1.6,
  minRowGap: 56,
  s1Min: 18,
  s2Min: 28,
  trackSpacing: 12,
  labelPadY: 6,
  stackGap: 4,
  margin: 24,
};

export interface Pt {
  x: number;
  y: number;
}

export interface LaidBox {
  id: string;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  style: BoxStyle;
  lines: string[];
  lineHeight: number;
  /** Top of the first text line. */
  textTop: number;
}

export type Side = 'left' | 'right';

export interface LaidLabel {
  arrowId: string;
  side: Side;
  kind: ArrowKind;
  color: string;
  fontSize: number;
  lines: string[];
  lineHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
  textX: number;
  textAnchor: 'start' | 'end';
  textTop: number;
  symbol?: { cx: number; cy: number; r: number; kind: 'positive' | 'negative' };
}

export interface LaidArrow {
  id: string;
  from: string;
  to: string;
  kind: ArrowKind;
  color: string;
  /** Polyline from the source's bottom-middle to the arrow tip. */
  points: Pt[];
  label?: LaidLabel;
}

export interface LineSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}

export interface ArrowHead {
  toBox: string;
  x: number;
  /** y of the tip. */
  y: number;
  color: string;
}

export interface Layout {
  width: number;
  height: number;
  boxes: LaidBox[];
  arrows: LaidArrow[];
  /** Arrow lines with shared stretches drawn once. */
  segments: LineSeg[];
  heads: ArrowHead[];
  stroke: number;
}

type LabelMode = 'S1' | 'S2' | 'whole';

interface LabelInfo {
  arrow: Arrow;
  mode: LabelMode;
  side: Side;
  /** Box whose line the label sits beside (target for S2/whole, source for S1). */
  owner: string;
  lines: string[];
  textWidth: number;
  width: number;
  height: number;
  fontSize: number;
}

/** Horizontal extent of something, relative to a node's centre, in a contour band. */
interface Item {
  key: number;
  lo: number;
  hi: number;
  /** A box, the vertical line into or out of a box, or a label. */
  what: 'box' | 'line' | 'label';
}

type Contour = Map<number, [number, number]>;

const M = METRICS;
const EPS = 0.5;

/** Band keys: box row r is 2r; the gap between rows r and r+1 is 2r+1. */
const boxKey = (r: number) => 2 * r;
const gapKey = (r: number) => 2 * r + 1;
const gapFor = (key: number) => (key % 2 === 0 ? M.hGap : M.labelGap);

function addExtent(c: Contour, key: number, lo: number, hi: number) {
  const e = c.get(key);
  if (e) {
    e[0] = Math.min(e[0], lo);
    e[1] = Math.max(e[1], hi);
  } else c.set(key, [lo, hi]);
}

/** Smallest offset of `b` (relative to `a`) that keeps them apart in every shared band. */
function separation(a: Contour, b: Contour): number {
  let d = -Infinity;
  for (const [k, [, ahi]] of a) {
    const e = b.get(k);
    if (e) d = Math.max(d, ahi - e[0] + gapFor(k));
  }
  return d;
}

export function computeLayout(input: Chart, measure: Measure): Layout {
  const chart = normalize(input);
  const idx = indexChart(chart);
  const forest = buildForest(chart, idx);
  const { settings } = chart;

  /* ---------- 1. box sizes: one width and height per row ---------- */
  const rowWidth: number[] = [];
  const rowHeight: number[] = [];
  const boxLines = new Map<string, string[]>();
  const boxStyle = new Map<string, BoxStyle>();
  chart.rows.forEach((row, r) => {
    const fonts = row.boxes.map((b) => {
      const style = resolveBoxStyle(b, settings);
      boxStyle.set(b.id, style);
      return { size: style.fontSize, bold: style.bold, italic: style.italic } as FontSpec;
    });
    let textW = M.minBoxWidth - 2 * M.padX;
    row.boxes.forEach((b, i) => {
      textW = Math.max(textW, balancedWidth(b.text, settings.maxTextWidth, fonts[i], measure));
    });
    let h = 0;
    row.boxes.forEach((b, i) => {
      const lines = wrapText(b.text, textW + 0.01, fonts[i], measure);
      boxLines.set(b.id, lines);
      h = Math.max(h, lines.length * fonts[i].size * LINE_HEIGHT + 2 * M.padY);
    });
    rowWidth[r] = Math.ceil(textW + 2 * M.padX);
    rowHeight[r] = Math.ceil(h);
  });

  /* ---------- 2. labels: size, which stretch of line, which side ---------- */
  const labels = new Map<string, LabelInfo>();
  const labelFont: FontSpec = { size: settings.labelFontSize, bold: false, italic: false };
  for (const a of chart.arrows) {
    const text = a.label.trim();
    if (a.kind === 'default' && !text) continue;
    const textWidth = text ? balancedWidth(text, settings.maxLabelWidth, labelFont, measure) : 0;
    const lines = text ? wrapText(text, textWidth + 0.01, labelFont, measure) : [];
    const symW = a.kind === 'default' ? 0 : 2 * M.symbolR;
    const width = symW + (symW && lines.length ? M.symbolGap : 0) + textWidth;
    const height = Math.max(symW, lines.length * labelFont.size * LINE_HEIGHT);
    const { mode, side, owner } = labelPlacement(a, idx, forest);
    labels.set(a.id, { arrow: a, mode, side, owner, lines, textWidth, width, height, fontSize: labelFont.size });
  }
  // Labels sharing one stretch of line on the same side are stacked.
  const stacks = new Map<string, LabelInfo[]>();
  for (const info of labels.values()) {
    const key = `${info.mode === 'S1' ? 'S1' : 'S2'}|${info.owner}|${info.side}`;
    const list = stacks.get(key) ?? [];
    list.push(info);
    stacks.set(key, list);
  }

  /* ---------- 3. horizontal placement (tidy, mirrored tree) ---------- */
  const rowOf = (id: string) => idx.rowOf.get(id)!;
  const widthOf = (id: string) => rowWidth[rowOf(id)];

  const labelExtent = (info: LabelInfo): [number, number] =>
    info.side === 'right' ? [-M.lineClear, M.labelOffset + info.width] : [-(M.labelOffset + info.width), M.lineClear];

  const items = new Map<string, Item[]>();
  for (const row of chart.rows) {
    for (const b of row.boxes) {
      const r = rowOf(b.id);
      const w = widthOf(b.id);
      const list: Item[] = [{ key: boxKey(r), lo: -w / 2, hi: w / 2, what: 'box' }];
      if (idx.incoming.get(b.id)!.length) list.push({ key: gapKey(r - 1), lo: -M.lineClear, hi: M.lineClear, what: 'line' });
      if (idx.outgoing.get(b.id)!.length) list.push({ key: gapKey(r), lo: -M.lineClear, hi: M.lineClear, what: 'line' });
      items.set(b.id, list);
    }
  }
  for (const info of labels.values()) {
    const r = rowOf(info.arrow.from);
    const [lo, hi] = labelExtent(info);
    items.get(info.owner)!.push({ key: gapKey(r), lo, hi, what: 'label' });
  }

  const offset = new Map<string, number>();
  const layoutNode = (id: string): Contour => {
    const c: Contour = new Map();
    for (const it of items.get(id)!) addExtent(c, it.key, it.lo, it.hi);
    const kids = forest.children.get(id)!;
    const contours = kids.map(layoutNode);
    let d = 0;
    for (let i = 0; i < kids.length; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        const s = separation(contours[i], contours[j]);
        if (Number.isFinite(s)) d = Math.max(d, s / (j - i));
      }
    }
    kids.forEach((k, i) => {
      const o = (i - (kids.length - 1) / 2) * d;
      offset.set(k, o);
      for (const [key, [lo, hi]] of contours[i]) addExtent(c, key, lo + o, hi + o);
    });
    return c;
  };

  const x = new Map<string, number>();
  const rootContours = forest.roots.map(layoutNode);
  const rootPos: number[] = [];
  forest.roots.forEach((_, k) => {
    let p = k === 0 ? 0 : rootPos[k - 1];
    for (let i = 0; i < k; i++) {
      const s = separation(rootContours[i], rootContours[k]);
      if (Number.isFinite(s)) p = Math.max(p, rootPos[i] + s);
    }
    rootPos.push(p);
  });
  const place = (id: string, at: number) => {
    x.set(id, at);
    for (const k of forest.children.get(id)!) place(k, at + offset.get(k)!);
  };
  forest.roots.forEach((r, k) => place(r, rootPos[k]));

  centreMergeChildren(chart, idx, forest, items, x);

  // Shift so the leftmost thing sits on the margin.
  let minX = Infinity;
  let maxX = -Infinity;
  for (const [id, list] of items) {
    for (const it of list) {
      minX = Math.min(minX, x.get(id)! + it.lo);
      maxX = Math.max(maxX, x.get(id)! + it.hi);
    }
  }
  const shift = M.margin - minX;
  for (const [id, v] of x) x.set(id, v + shift);

  /* ---------- 4. vertical placement and arrow routing ---------- */
  interface Gap {
    tracks: number;
    trackOf: Map<string, number>; // source box -> track
    lone: Set<string>; // arrow ids drawn as one straight line
    /** Straight arrows crossed by another arrow's horizontal run: label goes below the runs. */
    crossed: Set<string>;
    s1Need: number;
    s2Need: number;
    wholeNeed: number;
  }
  const stackHeight = (list: LabelInfo[]) =>
    list.reduce((s, l) => s + l.height, 0) + (list.length - 1) * M.stackGap;

  const gaps: Gap[] = [];
  for (let r = 0; r < chart.rows.length - 1; r++) {
    const arrows = chart.arrows.filter((a) => rowOf(a.from) === r);
    const lone = new Set<string>();
    const groups = new Map<string, { lo: number; hi: number }>();
    for (const a of arrows) {
      const xs = x.get(a.from)!;
      const xt = x.get(a.to)!;
      if (idx.outgoing.get(a.from)!.length === 1 && idx.incoming.get(a.to)!.length === 1 && Math.abs(xs - xt) < EPS) {
        lone.add(a.id);
        continue;
      }
      const g = groups.get(a.from) ?? { lo: xs, hi: xs };
      g.lo = Math.min(g.lo, xt);
      g.hi = Math.max(g.hi, xt);
      groups.set(a.from, g);
    }
    // Give overlapping horizontal runs their own track so lines never run on top of each other.
    const trackOf = new Map<string, number>();
    const trackSpans: { lo: number; hi: number }[][] = [];
    [...groups.entries()]
      .sort((p, q) => p[1].lo - q[1].lo)
      .forEach(([src, span]) => {
        let t = 0;
        while (trackSpans[t]?.some((s) => Math.min(s.hi, span.hi) - Math.max(s.lo, span.lo) > EPS)) t++;
        (trackSpans[t] ??= []).push(span);
        trackOf.set(src, t);
      });

    const crossed = new Set<string>();
    for (const id of lone) {
      const lx = x.get(chart.arrows.find((a) => a.id === id)!.from)!;
      if ([...groups.values()].some((g) => g.lo + EPS < lx && lx < g.hi - EPS)) crossed.add(id);
    }

    let s1Need = 0;
    let s2Need = 0;
    let wholeNeed = 0;
    for (const list of stacks.values()) {
      if (rowOf(list[0].arrow.from) !== r) continue;
      const need = stackHeight(list) + 2 * M.labelPadY;
      if (list.some((l) => lone.has(l.arrow.id) && !crossed.has(l.arrow.id))) wholeNeed = Math.max(wholeNeed, need);
      else if (list[0].mode === 'S1') s1Need = Math.max(s1Need, need);
      else s2Need = Math.max(s2Need, need);
    }
    gaps.push({ tracks: trackSpans.length, trackOf, lone, crossed, s1Need, s2Need, wholeNeed });
  }

  let gapHeight = M.minRowGap;
  for (const g of gaps) {
    const routed = g.tracks > 0 ? Math.max(M.s1Min, g.s1Need) + (g.tracks - 1) * M.trackSpacing + Math.max(M.s2Min, g.s2Need) : 0;
    gapHeight = Math.max(gapHeight, routed, g.wholeNeed);
  }
  gapHeight = Math.ceil(gapHeight);

  const rowTop: number[] = [];
  let y = M.margin;
  chart.rows.forEach((_, r) => {
    rowTop[r] = y;
    y += rowHeight[r] + gapHeight;
  });
  const height = Math.ceil(y - gapHeight + M.margin);

  /* ---------- 5. boxes ---------- */
  const boxes: LaidBox[] = [];
  const laidById = new Map<string, LaidBox>();
  chart.rows.forEach((row, r) => {
    for (const b of row.boxes) {
      const style = boxStyle.get(b.id)!;
      const lines = boxLines.get(b.id)!;
      const lh = style.fontSize * LINE_HEIGHT;
      const cx = x.get(b.id)!;
      const lb: LaidBox = {
        id: b.id,
        row: r,
        x: cx - rowWidth[r] / 2,
        y: rowTop[r],
        width: rowWidth[r],
        height: rowHeight[r],
        cx,
        style,
        lines,
        lineHeight: lh,
        textTop: rowTop[r] + (rowHeight[r] - lines.length * lh) / 2,
      };
      boxes.push(lb);
      laidById.set(b.id, lb);
    }
  });

  /* ---------- 6. arrows ---------- */
  const arrows: LaidArrow[] = [];
  const regions = new Map<number, { s1: [number, number]; s2: [number, number]; whole: [number, number] }>();
  gaps.forEach((g, r) => {
    const top = rowTop[r] + rowHeight[r];
    const bottom = rowTop[r + 1];
    let s1 = (gapHeight - Math.max(0, g.tracks - 1) * M.trackSpacing) / 2;
    if (g.s1Need > 0 || g.s2Need > 0) s1 = Math.max(M.s1Min, g.s1Need);
    const lastTrack = top + s1 + Math.max(0, g.tracks - 1) * M.trackSpacing;
    regions.set(r, { s1: [top, top + s1], s2: [lastTrack, bottom], whole: [top, bottom] });
    for (const a of chart.arrows) {
      if (rowOf(a.from) !== r) continue;
      const src = laidById.get(a.from)!;
      const dst = laidById.get(a.to)!;
      const y0 = src.y + src.height + src.style.strokeWidth / 2;
      const tip = dst.y - dst.style.strokeWidth / 2;
      let points: Pt[];
      if (g.lone.has(a.id)) {
        points = [
          { x: src.cx, y: y0 },
          { x: dst.cx, y: tip },
        ];
      } else {
        const ty = top + s1 + g.trackOf.get(a.from)! * M.trackSpacing;
        points = [
          { x: src.cx, y: y0 },
          { x: src.cx, y: ty },
          { x: dst.cx, y: ty },
          { x: dst.cx, y: tip },
        ];
      }
      arrows.push({ id: a.id, from: a.from, to: a.to, kind: a.kind, color: ARROW_COLORS[a.kind], points });
    }
  });

  /* ---------- 7. labels ---------- */
  const arrowById = new Map(arrows.map((a) => [a.id, a]));
  for (const list of stacks.values()) {
    const first = list[0];
    const r = rowOf(first.arrow.from);
    const reg = regions.get(r)!;
    const gap = gaps[r];
    const isWhole = list.some((l) => gap.lone.has(l.arrow.id) && !gap.crossed.has(l.arrow.id));
    const span = isWhole ? reg.whole : first.mode === 'S1' ? reg.s1 : reg.s2;
    const lineX = x.get(first.owner)!;
    let top = (span[0] + span[1]) / 2 - stackHeight(list) / 2;
    for (const info of list) {
      const laid = arrowById.get(info.arrow.id)!;
      laid.label = placeLabel(info, lineX, top + info.height / 2);
      top += info.height + M.stackGap;
    }
  }

  /* ---------- 8. lines: draw shared stretches once ---------- */
  const segments = unionSegments(arrows);
  const heads: ArrowHead[] = [];
  for (const b of boxes) {
    const incoming = arrows.filter((a) => a.to === b.id);
    if (!incoming.length) continue;
    const kinds = new Set(incoming.map((a) => a.kind));
    const color = kinds.size === 1 ? ARROW_COLORS[incoming[0].kind] : ARROW_COLORS.default;
    heads.push({ toBox: b.id, x: b.cx, y: b.y - b.style.strokeWidth / 2, color });
  }

  const width = Math.ceil(maxX - minX + 2 * M.margin);
  return { width, height, boxes, arrows, segments, heads, stroke: M.stroke };
}

/**
 * Decides where an arrow's label goes.
 *  - Arrow into a box with one parent: beside the stretch entering the box,
 *    on the outer side of its branch (left branches left, right branches right).
 *  - Arrow into a box with several parents, from a box with one child: beside
 *    the stretch leaving the parent, on the outer side.
 *  - Otherwise beside the stretch entering the box.
 */
function labelPlacement(a: Arrow, idx: ChartIndex, forest: Forest): { mode: LabelMode; side: Side; owner: string } {
  const inCount = idx.incoming.get(a.to)!.length;
  const outCount = idx.outgoing.get(a.from)!.length;
  if (inCount === 1) {
    const sibs = forest.children.get(a.from)!;
    const k = sibs.indexOf(a.to);
    const side: Side = k >= 0 && k < (sibs.length - 1) / 2 ? 'left' : 'right';
    return { mode: 'S2', side, owner: a.to };
  }
  const parents = orderedParents(a.to, idx);
  const i = parents.indexOf(a.from);
  const side: Side = i < (parents.length - 1) / 2 ? 'left' : 'right';
  if (outCount === 1) return { mode: 'S1', side, owner: a.from };
  return { mode: 'S2', side, owner: a.to };
}

function placeLabel(info: LabelInfo, lineX: number, cy: number): LaidLabel {
  const a = info.arrow;
  const color = ARROW_COLORS[a.kind];
  const hasSym = a.kind !== 'default';
  const symW = hasSym ? 2 * M.symbolR : 0;
  const gap = hasSym && info.lines.length ? M.symbolGap : 0;
  const lh = info.fontSize * LINE_HEIGHT;
  const right = info.side === 'right';
  const x0 = right ? lineX + M.labelOffset : lineX - M.labelOffset - info.width;
  const symCx = right ? x0 + M.symbolR : x0 + info.width - M.symbolR;
  const textX = right ? x0 + symW + gap : x0 + info.width - symW - gap;
  return {
    arrowId: a.id,
    side: info.side,
    kind: a.kind,
    color,
    fontSize: info.fontSize,
    lines: info.lines,
    lineHeight: lh,
    x: x0,
    y: cy - info.height / 2,
    width: info.width,
    height: info.height,
    textX,
    textAnchor: right ? 'start' : 'end',
    textTop: cy - (info.lines.length * lh) / 2,
    symbol: hasSym ? { cx: symCx, cy, r: M.symbolR, kind: a.kind as 'positive' | 'negative' } : undefined,
  };
}

/**
 * A box fed by several boxes is pulled to the middle of them, along with
 * everything hanging below it, as far as its neighbours allow. Only done when
 * the box is its primary parent's only child, so no fork loses its symmetry.
 */
function centreMergeChildren(
  chart: Chart,
  idx: ChartIndex,
  forest: Forest,
  items: Map<string, Item[]>,
  x: Map<string, number>,
) {
  for (const row of chart.rows) {
    for (const b of row.boxes) {
      const parents = orderedParents(b.id, idx);
      if (parents.length < 2) continue;
      const primary = forest.primary.get(b.id)!;
      if (forest.children.get(primary)!.length !== 1) continue;
      const want = (x.get(parents[0])! + x.get(parents[parents.length - 1])!) / 2;
      const raw = want - x.get(b.id)!;
      if (Math.abs(raw) < EPS) continue;

      const subtree = new Set<string>();
      const collect = (id: string) => {
        subtree.add(id);
        for (const k of forest.children.get(id)!) collect(k);
      };
      collect(b.id);

      const ext = new Map<number, [number, number]>();
      for (const id of subtree) for (const it of items.get(id)!) addExtent(ext, it.key, x.get(id)! + it.lo, x.get(id)! + it.hi);
      const parentGap = gapKey(idx.rowOf.get(b.id)! - 1);
      let lowest = -Infinity;
      let highest = Infinity;
      for (const [id, list] of items) {
        if (subtree.has(id)) continue;
        const ux = x.get(id)!;
        const isParent = parents.includes(id);
        for (const it of list) {
          // The parents' lines down to this box join it; they are not in the way.
          if (isParent && it.key === parentGap && it.what === 'line') continue;
          const e = ext.get(it.key);
          if (!e) continue;
          const g = gapFor(it.key);
          if (ux <= (e[0] + e[1]) / 2) lowest = Math.max(lowest, ux + it.hi + g - e[0]);
          else highest = Math.min(highest, ux + it.lo - g - e[1]);
        }
      }
      if (lowest > highest) continue;
      const delta = Math.min(Math.max(raw, lowest), highest);
      // Move towards the middle as far as there is room; never away from it or past it.
      if (raw > 0 ? delta < EPS || delta > raw + EPS : delta > -EPS || delta < raw - EPS) continue;
      for (const id of subtree) x.set(id, x.get(id)! + delta);
    }
  }
}

/**
 * Splits all arrow polylines into horizontal and vertical runs, overlays them,
 * and returns each stretch once. A stretch shared by arrows of different
 * kinds is drawn black; otherwise it takes its arrows' colour.
 */
export function unionSegments(arrows: LaidArrow[]): LineSeg[] {
  interface Iv {
    a: number;
    b: number;
    kind: ArrowKind;
  }
  const vert = new Map<string, { at: number; ivs: Iv[] }>();
  const horiz = new Map<string, { at: number; ivs: Iv[] }>();
  const push = (map: typeof vert, at: number, a: number, b: number, kind: ArrowKind) => {
    if (Math.abs(b - a) < 0.01) return;
    const key = at.toFixed(2);
    const e = map.get(key) ?? { at, ivs: [] };
    e.ivs.push({ a: Math.min(a, b), b: Math.max(a, b), kind });
    map.set(key, e);
  };
  for (const arrow of arrows) {
    const pts = arrow.points.map((p) => ({ ...p }));
    // Stop the line where the arrowhead starts.
    const last = pts[pts.length - 1];
    last.y -= M.arrowLen;
    for (let i = 0; i + 1 < pts.length; i++) {
      const p = pts[i];
      const q = pts[i + 1];
      if (Math.abs(p.x - q.x) < 0.01) push(vert, p.x, p.y, q.y, arrow.kind);
      else if (Math.abs(p.y - q.y) < 0.01) push(horiz, p.y, p.x, q.x, arrow.kind);
    }
  }
  const out: LineSeg[] = [];
  const sweep = (map: typeof vert, vertical: boolean) => {
    for (const { at, ivs } of map.values()) {
      const cuts = [...new Set(ivs.flatMap((iv) => [iv.a, iv.b]))].sort((p, q) => p - q);
      let cur: { a: number; b: number; color: string } | null = null;
      const flush = () => {
        if (!cur) return;
        out.push(
          vertical
            ? { x1: at, y1: cur.a, x2: at, y2: cur.b, color: cur.color }
            : { x1: cur.a, y1: at, x2: cur.b, y2: at, color: cur.color },
        );
        cur = null;
      };
      for (let i = 0; i + 1 < cuts.length; i++) {
        const u = cuts[i];
        const v = cuts[i + 1];
        const kinds = new Set(ivs.filter((iv) => iv.a <= u + 0.01 && iv.b >= v - 0.01).map((iv) => iv.kind));
        if (kinds.size === 0) {
          flush();
          continue;
        }
        const color = kinds.size === 1 ? ARROW_COLORS[[...kinds][0]] : ARROW_COLORS.default;
        if (cur && cur.color === color && Math.abs(cur.b - u) < 0.01) cur.b = v;
        else {
          flush();
          cur = { a: u, b: v, color };
        }
      }
      flush();
    }
  };
  sweep(vert, true);
  sweep(horiz, false);
  return out;
}
