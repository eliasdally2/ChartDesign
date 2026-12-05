/**
 * The layout engine: turns a chart (rows, boxes, arrows) into coordinates.
 *
 * Rules it guarantees:
 *  - every box in a row has the same width and height; text wraps to fit
 *  - an arrow between neighbouring rows joins the middle of the higher box's
 *    bottom edge and the middle of the lower box's top edge, pointing down
 *    or up, using only vertical and horizontal lines
 *  - an arrow that skips rows leaves the middle of its tail box's bottom
 *    edge, runs around the outside of the chart and enters the middle of its
 *    head box's top edge (pointing up, that is a feedback loop)
 *  - the children of a box are spaced evenly and centred under it, so arrows
 *    on either side mirror each other
 *  - a box fed by several boxes sits centred between them when there is room
 *  - labels sit beside their arrow, level with the middle of the arrow's own
 *    vertical stretch, never on the line; in the left half of the chart they
 *    go on the left of the line, in the right half on the right
 *  - a label box sits beyond its label, further out, with a short arrow
 *    pointing at the label; label and box are kept clear of everything else
 *  - where arrows into one box run together, the joined stretch can carry a
 *    label of its own, beside that stretch; a green or red one colours it
 */
import { buildForest, indexChart, joinOf, normalize, orderedParents, sideLevels, type ChartIndex, type Forest } from '../model/graph';
import {
  ARROW_COLORS,
  resolveBoxStyle,
  type Arrow,
  type ArrowKind,
  type BoxStyle,
  type Chart,
  type LineDash,
  type LineStyle,
  type SideBox,
  LINE_WIDTH,
} from '../model/types';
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
  /** Half the length of the flat bar that ends an inhibiting (red) arrow. */
  barHalf: 7,
  /** Space between that bar and the box. */
  barGap: 1.2,
  stroke: LINE_WIDTH,
  minRowGap: 56,
  s1Min: 18,
  s2Min: 28,
  trackSpacing: 12,
  labelPadY: 6,
  stackGap: 4,
  margin: 24,
  /** Length of the short arrow from a label box to its label. */
  sideArrowLen: 26,
  /** Space between that arrow's tip and the label. */
  sideTipGap: 3,
  /** Space between its tip and the line, when the arrow has no label. */
  lineTip: 3,
  sideMinBoxWidth: 60,
  /** Space between label boxes stacked one above the other in a chain. */
  sideStackGap: 8,
  /** Space between the chart and the nearest feedback loop. */
  loopGap: 22,
  /** Depth of a loop's first lane below the box it leaves. */
  loopOutPad: 10,
  /** Height of a loop's last lane above the box it enters. */
  loopInPad: 22,
  /** Clearance between loop lanes and the rest of a gap. */
  loopLanePad: 8,
  /** Space between the chart and its legend of categories. */
  legendGap: 18,
  /** Space between one legend entry and the next. */
  legendItemGap: 18,
  /** Space between a legend swatch and its name. */
  legendSwatchGap: 6,
};

export interface Pt {
  x: number;
  y: number;
}

export interface LaidBox {
  id: string;
  /** Row index; -1 for a label box. */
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
  /** Set on a label box: the arrow whose label it points at. */
  labelFor?: string;
  /** Set on a label box in a chain: the label box it points at. */
  pointsAt?: string;
  /** Set on a label box: its column out from the label (1 = next to it). */
  level?: number;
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
  /** x of the line the label sits beside. */
  lineX: number;
  symbol?: { cx: number; cy: number; r: number; kind: 'positive' | 'negative' };
}

export interface LaidArrow {
  id: string;
  /** The higher box. */
  from: string;
  /** The lower box. */
  to: string;
  kind: ArrowKind;
  color: string;
  /** Polyline from the tail to the tip of the arrowhead. */
  points: Pt[];
  /** Points up, from the lower box to the higher one. */
  up?: boolean;
  /** Skips rows, so it is drawn around the outside of the chart. */
  loop?: boolean;
  label?: LaidLabel;
  /** Dashes and thickness, when not a plain line. */
  line?: LineStyle;
}

/** The short arrow from a label box to its label, or to the label box it points at. */
export interface LaidPointer {
  boxId: string;
  arrowId: string;
  /** The label box it points at; absent when it points at the label. */
  target?: string;
  kind: ArrowKind;
  color: string;
  /** Tail at the label box, tip at the label (or at the box it points at). */
  points: Pt[];
}

/** The stretch of line where arrows into one box run together. */
export interface LaidJoin {
  /** The box the arrows point at. */
  boxId: string;
  edge: 'top' | 'bottom';
  kind: ArrowKind;
  color: string;
  /** From where the last arrow joins to the tip at the box. */
  points: [Pt, Pt];
  label?: LaidLabel;
}

export interface LineSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  /** Dashed or dotted; solid when absent. */
  dash?: LineDash;
  /** Thickness, when not the normal one. */
  width?: number;
}

export type HeadDir = 'down' | 'up' | 'left' | 'right';

export interface ArrowHead {
  /** The tip (where the line would touch the box). */
  x: number;
  y: number;
  dir: HeadDir;
  color: string;
  /** An arrowhead, or the flat bar ⊣ that ends an inhibiting arrow. */
  shape: 'arrow' | 'bar';
  /** Thickness of the line it ends. */
  width: number;
}

/** Size of an end: arrowheads and bars grow with the line's thickness. */
export function headSize(shape: 'arrow' | 'bar', width: number) {
  const extra = Math.max(0, width - LINE_WIDTH);
  if (shape === 'bar') {
    const stroke = Math.max(2.4, width + 0.8);
    // The line stops at the middle of the bar.
    return { len: M.barGap + stroke / 2, half: M.barHalf + extra, stroke };
  }
  return { len: M.arrowLen + extra * 1.6, half: M.arrowHalfWidth + extra, stroke: 0.6 };
}

/** One category in the legend: a swatch of its colour and its name. */
export interface LegendItem {
  categoryId: string;
  name: string;
  color: string;
  /** The swatch. */
  x: number;
  y: number;
  size: number;
  textX: number;
  textTop: number;
}

export interface LaidLegend {
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  lineHeight: number;
  /** Border colour of the swatches (the boxes' border colour). */
  stroke: string;
  items: LegendItem[];
}

export interface Layout {
  width: number;
  height: number;
  /** The categories used in the chart, below it; absent when there are none. */
  legend?: LaidLegend;
  /** Row boxes, then label boxes. */
  boxes: LaidBox[];
  arrows: LaidArrow[];
  pointers: LaidPointer[];
  /** Every joined stretch, labelled or not. */
  joins: LaidJoin[];
  /** Arrow lines with shared stretches drawn once. */
  segments: LineSeg[];
  heads: ArrowHead[];
  stroke: number;
}

type LabelMode = 'S1' | 'S2' | 'whole';

/** A label box, with the label boxes pointing at it. */
interface SideNode {
  box: SideBox;
  style: BoxStyle;
  lines: string[];
  width: number;
  height: number;
  /** Column out from the label, 1 = next to it. */
  level: number;
  kids: SideNode[];
  /** Height of the box or of everything pointing at it, stacked, whichever is taller. */
  band: number;
}

/** An arrow's label boxes: a tree growing outward from the label, one column per level. */
interface SideInfo {
  roots: SideNode[];
  /** Width of each column (index 0 = level 1), border included. */
  colWidth: number[];
}

/** An arrow's label and its label box, which are always placed together. */
interface LabelInfo {
  arrow: Arrow;
  mode: LabelMode;
  side: Side;
  /** Box whose line the label sits beside (target for S2/whole, source for S1). */
  owner: string;
  lines: string[];
  /** Width of the symbol and text; 0 when the label shows neither. */
  width: number;
  height: number;
  fontSize: number;
  chain?: SideInfo;
  /** How far the label and its box reach out from the line. */
  reach: number;
  /** Height of the label or its box, whichever is taller. */
  unitHeight: number;
  /** Its side marks which arrow it belongs to, so it never moves to face outwards. */
  fixed?: boolean;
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

interface Unit {
  arrowId: string;
  side: Side;
  lineX: number;
  /** Keeps its side whichever half of the chart it is in. */
  fixed: boolean;
}

interface Pass {
  layout: Layout;
  units: Unit[];
}

const M = METRICS;
const EPS = 0.5;

/** Id under which a joined line's label is laid out alongside arrow labels. */
export const joinKey = (boxId: string) => `join:${boxId}`;

/**
 * Band keys: box row r is 2r; the gap between rows r and r+1 is 2r+1. A gap
 * also has zones, one above the other, whose labels can never meet: above
 * the arrows' horizontal runs (S1), below them (S2), and just above the next
 * row, under the lanes of arrows coming around the outside (in). Lines run
 * through every zone of their gap; a label sits in one.
 */
type Zone = 'S1' | 'S2' | 'in';
const boxKey = (r: number) => 2 * r;
const gapKey = (r: number) => 2 * r + 1;
const zoneKey = (r: number, z: Zone) => gapKey(r) + (z === 'S1' ? 0.25 : z === 'S2' ? 0.5 : 0.75);
const gapKeys = (r: number) => [gapKey(r), zoneKey(r, 'S1'), zoneKey(r, 'S2'), zoneKey(r, 'in')];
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
  let sides = new Map<string, Side>();
  let pass = layoutPass(chart, measure, sides);
  // Labels then move to the side of their line that faces outwards; that can
  // move things, so check once more.
  for (let i = 0; i < 2; i++) {
    const want = wantedSides(pass);
    if (!want) break;
    sides = want;
    pass = layoutPass(chart, measure, sides);
  }
  return pass.layout;
}

/**
 * Labels in the left half of the chart go on the left of their line, labels
 * in the right half on the right, so they and their label boxes face
 * outwards. A label on the middle line keeps its side. Returns the sides to
 * use, or null when every label already has its side.
 */
function wantedSides({ layout, units }: Pass): Map<string, Side> | null {
  const rowBoxes = layout.boxes.filter((b) => b.labelFor === undefined);
  if (!rowBoxes.length) return null;
  const lo = Math.min(...rowBoxes.map((b) => b.x));
  const hi = Math.max(...rowBoxes.map((b) => b.x + b.width));
  const centre = (lo + hi) / 2;
  const want = new Map<string, Side>();
  let changed = false;
  for (const u of units) {
    if (u.fixed) continue;
    const side: Side = u.lineX < centre - 1 ? 'left' : u.lineX > centre + 1 ? 'right' : u.side;
    want.set(u.arrowId, side);
    if (side !== u.side) changed = true;
  }
  return changed ? want : null;
}

/** Distance from the line to the tip of a label box's arrow. */
const tipOffset = (labelWidth: number) => (labelWidth > 0 ? M.labelOffset + labelWidth + M.sideTipGap : M.lineTip);

const stackOf = (nodes: SideNode[]) => nodes.reduce((h, n) => h + n.band, 0) + Math.max(0, nodes.length - 1) * M.sideStackGap;

/** Sizes an arrow's label and its label boxes. */
function measureUnit(a: Arrow, sbs: SideBox[], chart: Chart, measure: Measure) {
  const { settings } = chart;
  const labelFont: FontSpec = { size: settings.labelFontSize, bold: false, italic: false };
  const text = a.label.trim();
  const textWidth = text ? balancedWidth(text, settings.maxLabelWidth, labelFont, measure) : 0;
  const lines = text ? wrapText(text, textWidth + 0.01, labelFont, measure) : [];
  const symW = a.kind === 'default' ? 0 : 2 * M.symbolR;
  const width = symW + (symW && lines.length ? M.symbolGap : 0) + textWidth;
  const height = Math.max(symW, lines.length * labelFont.size * LINE_HEIGHT);
  let reach = width > 0 ? M.labelOffset + width : 0;
  let unitHeight = height;
  let chain: SideInfo | undefined;
  if (sbs.length) {
    const levels = sideLevels(sbs);
    const nodes = new Map<string, SideNode>();
    for (const sb of sbs) {
      const style = resolveBoxStyle(sb, settings, chart.categories);
      const font: FontSpec = { size: style.fontSize, bold: style.bold, italic: style.italic };
      const textW = Math.max(M.sideMinBoxWidth - 2 * M.padX, balancedWidth(sb.text, settings.maxLabelWidth, font, measure));
      const blines = wrapText(sb.text, textW + 0.01, font, measure);
      const bw = Math.ceil(textW + 2 * M.padX);
      const bh = Math.ceil(blines.length * font.size * LINE_HEIGHT + 2 * M.padY);
      nodes.set(sb.id, { box: sb, style, lines: blines, width: bw, height: bh, level: levels.get(sb.id)!, kids: [], band: bh });
    }
    const roots: SideNode[] = [];
    for (const sb of sbs) {
      const n = nodes.get(sb.id)!;
      const t = sb.target ? nodes.get(sb.target) : undefined;
      (t ? t.kids : roots).push(n);
    }
    const band = (n: SideNode): number => {
      n.kids.forEach(band);
      n.band = Math.max(n.height, stackOf(n.kids));
      return n.band;
    };
    roots.forEach(band);
    const colWidth: number[] = [];
    for (const n of nodes.values()) colWidth[n.level - 1] = Math.max(colWidth[n.level - 1] ?? 0, n.width + n.style.strokeWidth);
    for (let i = 0; i < colWidth.length; i++) colWidth[i] ??= 0;
    chain = { roots, colWidth };
    reach = tipOffset(width) + colWidth.reduce((w, c) => w + M.sideArrowLen + c, 0);
    unitHeight = Math.max(height, stackOf(roots));
  }
  return { lines, width, height, fontSize: labelFont.size, chain, reach, unitHeight };
}

function layoutPass(chart: Chart, measure: Measure, sides: Map<string, Side>): Pass {
  const idx = indexChart(chart);
  const forest = buildForest(chart, idx);
  const { settings } = chart;
  const nRows = chart.rows.length;
  const rowOf = (id: string) => idx.rowOf.get(id)!;

  /* ---------- 1. box sizes: one width and height per row ---------- */
  const rowWidth: number[] = [];
  const rowHeight: number[] = [];
  const boxLines = new Map<string, string[]>();
  const boxStyle = new Map<string, BoxStyle>();
  chart.rows.forEach((row, r) => {
    const fonts = row.boxes.map((b) => {
      const style = resolveBoxStyle(b, settings, chart.categories);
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
  const loopIds = new Set(idx.loops.map((a) => a.id));
  const structural = chart.arrows.filter((a) => !loopIds.has(a.id));
  const sideByArrow = new Map<string, SideBox[]>();
  for (const sb of chart.sideBoxes ?? []) sideByArrow.set(sb.arrowId, [...(sideByArrow.get(sb.arrowId) ?? []), sb]);
  const labels = new Map<string, LabelInfo>();
  const loopLabels = new Map<string, LabelInfo>();
  for (const a of chart.arrows) {
    const sb = sideByArrow.get(a.id) ?? [];
    if (a.kind === 'default' && !a.label.trim() && !sb.length) continue;
    const m = measureUnit(a, sb, chart, measure);
    if (loopIds.has(a.id)) {
      loopLabels.set(a.id, { arrow: a, mode: 'whole', side: 'right', owner: '', ...m });
      continue;
    }
    const p = labelPlacement(a, idx, forest);
    const side = p.fixed ? p.side : (sides.get(a.id) ?? p.side);
    labels.set(a.id, { arrow: a, mode: p.mode, side, owner: p.owner, fixed: p.fixed, ...m });
  }
  // Joined lines. Their labels sit beside the shared stretch: below the
  // arrows' horizontal runs (stacked with labels already there, nearest the
  // box), beside the stem under a box that upward arrows join into, or, when
  // an arrow from around the outside joins, just above the box, in room made
  // there for it.
  interface JoinPlan {
    boxId: string;
    edge: 'top' | 'bottom';
    arrows: Arrow[];
    kind: ArrowKind;
    /** Joined just above the box, where arrows from around the outside come in. */
    stub: boolean;
    info?: LabelInfo;
  }
  const joinPlans: JoinPlan[] = [];
  for (const row of chart.rows) {
    for (const b of row.boxes) {
      const j = joinOf(idx, b.id);
      if (!j) continue;
      const kind = b.join?.kind ?? 'default';
      const plan: JoinPlan = {
        boxId: b.id,
        edge: j.edge,
        arrows: j.arrows,
        kind,
        stub: j.edge === 'top' && j.arrows.some((a) => loopIds.has(a.id)),
      };
      joinPlans.push(plan);
      if (!b.join) continue;
      const id = joinKey(b.id);
      const neighbour = j.arrows.find((a) => !loopIds.has(a.id));
      // `from` sets the gap the label sits in (the gap above `to`).
      const [from, to] = j.edge === 'bottom' ? [b.id, j.arrows[0].to] : [neighbour?.from ?? b.id, b.id];
      const pseudo: Arrow = { id, from, to, kind, label: b.join.label };
      const m = measureUnit(pseudo, [], chart, measure);
      if (m.width === 0) continue;
      const mode: LabelMode = plan.stub ? 'whole' : j.edge === 'bottom' ? 'S1' : 'S2';
      plan.info = { arrow: pseudo, mode, side: sides.get(id) ?? 'right', owner: b.id, ...m };
      if (!plan.stub) labels.set(id, plan.info);
    }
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
  const widthOf = (id: string) => rowWidth[rowOf(id)];
  const labelExtent = (info: LabelInfo): [number, number] =>
    info.side === 'right' ? [-M.lineClear, info.reach] : [-info.reach, M.lineClear];

  const items = new Map<string, Item[]>();
  for (const row of chart.rows) {
    for (const b of row.boxes) {
      const r = rowOf(b.id);
      const w = widthOf(b.id);
      const list: Item[] = [{ key: boxKey(r), lo: -w / 2, hi: w / 2, what: 'box' }];
      const line = (key: number) => list.push({ key, lo: -M.lineClear, hi: M.lineClear, what: 'line' });
      // A line out of a box runs down to the arrows' horizontal runs, a line
      // into one from them; a straight arrow alone runs through the whole gap.
      const ins = idx.incoming.get(b.id)!;
      const outs = idx.outgoing.get(b.id)!;
      if (ins.length) {
        const lone = ins.length === 1 && idx.outgoing.get(ins[0].from)!.length === 1;
        (lone ? gapKeys(r - 1) : [gapKey(r - 1), zoneKey(r - 1, 'S2'), zoneKey(r - 1, 'in')]).forEach(line);
      }
      if (outs.length) {
        const lone = outs.length === 1 && idx.incoming.get(outs[0].to)!.length === 1;
        (lone ? gapKeys(r) : [gapKey(r), zoneKey(r, 'S1')]).forEach(line);
      }
      items.set(b.id, list);
    }
  }
  // The last stretch of an arrow coming around the outside, into a box.
  for (const a of idx.loops) {
    const head = a.up ? a.from : a.to;
    items.get(head)!.push({ key: zoneKey(rowOf(head) - 1, 'in'), lo: -M.lineClear, hi: M.lineClear, what: 'line' });
  }
  for (const info of labels.values()) {
    const r = rowOf(info.arrow.from);
    const [lo, hi] = labelExtent(info);
    // A straight arrow alone between two boxes has its label level with the
    // middle of the whole gap.
    const lone =
      !info.arrow.id.startsWith('join:') &&
      idx.outgoing.get(info.arrow.from)!.length === 1 &&
      idx.incoming.get(info.arrow.to)!.length === 1;
    const keys = lone ? gapKeys(r) : [zoneKey(r, info.mode === 'S1' ? 'S1' : 'S2')];
    for (const key of keys) items.get(info.owner)!.push({ key, lo, hi, what: 'label' });
  }
  for (const p of joinPlans) {
    if (!p.stub || !p.info) continue;
    const [lo, hi] = labelExtent(p.info);
    items.get(p.boxId)!.push({ key: zoneKey(rowOf(p.boxId) - 1, 'in'), lo, hi, what: 'label' });
  }

  const offset = new Map<string, number>();
  const layoutNode = (id: string): Contour => {
    const c: Contour = new Map();
    for (const it of items.get(id)!) addExtent(c, it.key, it.lo, it.hi);
    const own = new Map([...c].map(([k, [lo, hi]]) => [k, [lo, hi] as [number, number]]));
    const kids = forest.children.get(id)!;
    const contours = kids.map(layoutNode);
    let d = 0;
    for (let i = 0; i < kids.length; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        const s = separation(contours[i], contours[j]);
        if (Number.isFinite(s)) d = Math.max(d, s / (j - i));
      }
      // Nothing of a child's (such as a label above its arrow's run) may
      // cover this box's own line down to the runs.
      const t = i - (kids.length - 1) / 2;
      const s = t > 0 ? separation(own, contours[i]) : t < 0 ? separation(contours[i], own) : -Infinity;
      if (Number.isFinite(s)) d = Math.max(d, s / Math.abs(t));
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

  let minX = Infinity;
  let maxX = -Infinity;
  for (const [id, list] of items) {
    for (const it of list) {
      minX = Math.min(minX, x.get(id)! + it.lo);
      maxX = Math.max(maxX, x.get(id)! + it.hi);
    }
  }

  /* ---------- 4. arrows that skip rows: side, channel, lanes ---------- */
  interface Loop {
    arrow: Arrow;
    /** The box it leaves (from its bottom) and the box it points at (into its top). */
    tail: string;
    head: string;
    side: Side;
    /** Position among the loops on its side, inner first. */
    order: number;
    /** x of the vertical channel outside the chart. */
    x: number;
    /** Lane in the gap below the tail box (0 = nearest the box). */
    outLane: number;
    /** Lane in the gap above the head box (0 = nearest the box). */
    inLane: number;
    label?: LabelInfo;
  }
  const centre = (minX + maxX) / 2;
  const loops: Loop[] = idx.loops.map((a) => {
    const mid = (x.get(a.from)! + x.get(a.to)!) / 2;
    const [tail, head] = a.up ? [a.to, a.from] : [a.from, a.to];
    return {
      arrow: a,
      tail,
      head,
      side: mid < centre - EPS ? 'left' : 'right',
      order: 0,
      x: 0,
      outLane: 0,
      inLane: 0,
      label: loopLabels.get(a.id),
    };
  });
  const span = (l: Loop) => rowOf(l.arrow.to) - rowOf(l.arrow.from);
  /** The row a loop's label sits level with: halfway along it. */
  const loopLabelRow = (a: Arrow) => Math.floor((rowOf(a.from) + rowOf(a.to)) / 2);
  for (const side of ['left', 'right'] as const) {
    const dir = side === 'right' ? 1 : -1;
    const outer = (l: Loop) => dir * Math.max(dir * x.get(l.arrow.from)!, dir * x.get(l.arrow.to)!);
    // Shorter loops run closer to the chart, so longer ones wrap around them.
    const list = loops.filter((l) => l.side === side).sort((p, q) => span(p) - span(q) || dir * (outer(q) - outer(p)));
    let at = (side === 'right' ? maxX : minX) + dir * M.loopGap;
    list.forEach((l, k) => {
      l.order = k;
      l.x = at;
      if (l.label) l.label.side = side;
      at += dir * (M.trackSpacing + (l.label?.reach ?? 0));
    });
    if (list.length) {
      const last = list[list.length - 1];
      const edge = last.x + dir * (last.label?.reach ?? 0);
      if (side === 'right') maxX = Math.max(maxX, edge);
      else minX = Math.min(minX, edge);
    }
  }
  const outCount = new Array<number>(nRows).fill(0);
  const inCount = new Array<number>(nRows).fill(0);
  const laneOrder = (p: Loop, q: Loop) => p.order - q.order || (p.side === q.side ? 0 : p.side === 'left' ? -1 : 1);
  for (let r = 0; r < nRows; r++) {
    const out = loops.filter((l) => rowOf(l.tail) === r).sort(laneOrder);
    out.forEach((l, i) => (l.outLane = i));
    outCount[r] = out.length;
    const inn = loops.filter((l) => rowOf(l.head) === r).sort(laneOrder);
    inn.forEach((l, j) => (l.inLane = j));
    inCount[r] = inn.length;
  }

  // Shift so the leftmost thing sits on the margin.
  const shift = M.margin - minX;
  for (const [id, v] of x) x.set(id, v + shift);
  for (const l of loops) l.x += shift;

  /* ---------- 5. vertical placement ---------- */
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
    list.reduce((s, l) => s + l.unitHeight, 0) + (list.length - 1) * M.stackGap;

  const gaps: Gap[] = [];
  for (let r = 0; r < nRows - 1; r++) {
    const arrows = structural.filter((a) => rowOf(a.from) === r);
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
      .forEach(([src, sp]) => {
        let t = 0;
        while (trackSpans[t]?.some((s) => Math.min(s.hi, sp.hi) - Math.max(s.lo, sp.lo) > EPS)) t++;
        (trackSpans[t] ??= []).push(sp);
        trackOf.set(src, t);
      });

    const crossed = new Set<string>();
    for (const id of lone) {
      const lx = x.get(structural.find((a) => a.id === id)!.from)!;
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

  // A gap holds, top to bottom: the lanes of loops leaving the row above, its
  // own arrows and labels (the core), and the lanes of loops entering the row below.
  // Below a row's last lane there is room for joined-line labels.
  const inPad = new Array<number>(nRows).fill(M.loopInPad);
  for (const p of joinPlans) {
    if (!p.stub || !p.info) continue;
    const r = rowOf(p.boxId);
    inPad[r] = Math.max(inPad[r], Math.ceil(p.info.unitHeight + 2 * M.labelPadY));
  }
  // A loop's label sits level with the middle of a row; where it (with its
  // label boxes) is taller than the row, the lanes next to that row run
  // above and below it, so other loops' lines keep clear.
  const spill = new Array<number>(nRows).fill(0);
  for (const l of loops) {
    if (!l.label) continue;
    const r = loopLabelRow(l.arrow);
    spill[r] = Math.max(spill[r], Math.ceil((l.label.unitHeight - rowHeight[r]) / 2 + M.labelPadY));
  }
  const outPad = spill.map((sp) => Math.max(M.loopOutPad, sp));
  spill.forEach((sp, r) => (inPad[r] = Math.max(inPad[r], sp)));
  const outBlock = (r: number) => (outCount[r] ? outPad[r] + (outCount[r] - 1) * M.trackSpacing + M.loopLanePad : spill[r]);
  const inBlock = (r: number) => (inCount[r] ? inPad[r] + (inCount[r] - 1) * M.trackSpacing + M.loopLanePad : spill[r]);
  let gapHeight = M.minRowGap;
  gaps.forEach((g, r) => {
    const routed = g.tracks > 0 ? Math.max(M.s1Min, g.s1Need) + (g.tracks - 1) * M.trackSpacing + Math.max(M.s2Min, g.s2Need) : 0;
    gapHeight = Math.max(gapHeight, outBlock(r) + Math.max(routed, g.wholeNeed) + inBlock(r + 1));
  });
  gapHeight = Math.ceil(gapHeight);

  const rowTop: number[] = [];
  let y = M.margin + (inCount[0] ? inPad[0] + (inCount[0] - 1) * M.trackSpacing : spill[0]);
  chart.rows.forEach((_, r) => {
    rowTop[r] = y;
    y += rowHeight[r] + gapHeight;
  });
  const lastBottom = y - gapHeight;
  const last = nRows - 1;
  let height = lastBottom + (outCount[last] ? outPad[last] + (outCount[last] - 1) * M.trackSpacing : spill[last]) + M.margin;

  /* ---------- 6. boxes ---------- */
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
  const bottomOf = (b: LaidBox) => b.y + b.height + b.style.strokeWidth / 2;
  const topOf = (b: LaidBox) => b.y - b.style.strokeWidth / 2;

  /* ---------- 7. arrows between neighbouring rows ---------- */
  const arrows: LaidArrow[] = [];
  const regions = new Map<number, { s1: [number, number]; s2: [number, number]; whole: [number, number] }>();
  gaps.forEach((g, r) => {
    const top = rowTop[r] + rowHeight[r] + outBlock(r);
    const bottom = rowTop[r + 1] - inBlock(r + 1);
    let s1 = (bottom - top - Math.max(0, g.tracks - 1) * M.trackSpacing) / 2;
    if (g.s1Need > 0 || g.s2Need > 0) s1 = Math.max(M.s1Min, g.s1Need);
    const lastTrack = top + s1 + Math.max(0, g.tracks - 1) * M.trackSpacing;
    regions.set(r, { s1: [top, top + s1], s2: [lastTrack, bottom], whole: [top, bottom] });
    for (const a of structural) {
      if (rowOf(a.from) !== r) continue;
      const upper = laidById.get(a.from)!;
      const lower = laidById.get(a.to)!;
      const y0 = bottomOf(upper);
      const y1 = topOf(lower);
      let points: Pt[];
      if (g.lone.has(a.id)) {
        points = [
          { x: upper.cx, y: y0 },
          { x: lower.cx, y: y1 },
        ];
      } else {
        const ty = top + s1 + g.trackOf.get(a.from)! * M.trackSpacing;
        points = [
          { x: upper.cx, y: y0 },
          { x: upper.cx, y: ty },
          { x: lower.cx, y: ty },
          { x: lower.cx, y: y1 },
        ];
      }
      const laid: LaidArrow = { id: a.id, from: a.from, to: a.to, kind: a.kind, color: ARROW_COLORS[a.kind], points };
      if (a.line) laid.line = a.line;
      if (a.up) {
        points.reverse();
        laid.up = true;
      }
      arrows.push(laid);
    }
  });

  /* ---------- 8. arrows around the outside ---------- */
  for (const l of loops) {
    const tail = laidById.get(l.tail)!;
    const head = laidById.get(l.head)!;
    const outY = tail.y + tail.height + outPad[rowOf(l.tail)] + l.outLane * M.trackSpacing;
    const inY = head.y - inPad[rowOf(l.head)] - l.inLane * M.trackSpacing;
    arrows.push({
      id: l.arrow.id,
      from: l.arrow.from,
      to: l.arrow.to,
      kind: l.arrow.kind,
      color: ARROW_COLORS[l.arrow.kind],
      points: [
        { x: tail.cx, y: bottomOf(tail) },
        { x: tail.cx, y: outY },
        { x: l.x, y: outY },
        { x: l.x, y: inY },
        { x: head.cx, y: inY },
        { x: head.cx, y: topOf(head) },
      ],
      ...(l.arrow.up ? { up: true } : {}),
      ...(l.arrow.line ? { line: l.arrow.line } : {}),
      loop: true,
    });
  }

  /* ---------- 9. joined stretches ---------- */
  const arrowById = new Map(arrows.map((a) => [a.id, a]));
  const joins: LaidJoin[] = joinPlans.map((p) => {
    const box = laidById.get(p.boxId)!;
    const tipY = p.edge === 'top' ? topOf(box) : bottomOf(box);
    // Every arrow's last stretch runs straight into the box; they all share
    // the part from where the last of them comes in.
    const starts = p.arrows.map((a) => {
      const pts = arrowById.get(a.id)!.points;
      return pts[pts.length - 2].y;
    });
    const joinY = p.edge === 'top' ? Math.max(...starts) : Math.min(...starts);
    return {
      boxId: p.boxId,
      edge: p.edge,
      kind: p.kind,
      color: ARROW_COLORS[p.kind],
      points: [
        { x: box.cx, y: joinY },
        { x: box.cx, y: tipY },
      ],
    };
  });

  /* ---------- 10. labels and label boxes ---------- */
  const labelled = new Map<string, { label?: LaidLabel }>([
    ...arrows.map((a) => [a.id, a] as const),
    ...joins.map((j) => [joinKey(j.boxId), j] as const),
  ]);
  const pointers: LaidPointer[] = [];
  const units: Unit[] = [];
  const sideBoxes: LaidBox[] = [];
  const putUnit = (info: LabelInfo, lineX: number, cy: number, loop: boolean) => {
    const placed = placeUnit(info, lineX, cy);
    if (placed.label) labelled.get(info.arrow.id)!.label = placed.label;
    sideBoxes.push(...placed.boxes);
    pointers.push(...placed.pointers);
    units.push({ arrowId: info.arrow.id, side: info.side, lineX, fixed: loop || !!info.fixed });
  };
  for (const list of stacks.values()) {
    const first = list[0];
    const r = rowOf(first.arrow.from);
    const reg = regions.get(r)!;
    const gap = gaps[r];
    const isWhole = list.some((l) => gap.lone.has(l.arrow.id) && !gap.crossed.has(l.arrow.id));
    const sp = isWhole ? reg.whole : first.mode === 'S1' ? reg.s1 : reg.s2;
    const lineX = x.get(first.owner)!;
    let top = (sp[0] + sp[1]) / 2 - stackHeight(list) / 2;
    for (const info of list) {
      putUnit(info, lineX, top + info.unitHeight / 2, false);
      top += info.unitHeight + M.stackGap;
    }
  }
  // A loop's label sits outside its channel, level with the middle of a row
  // the loop passes (rows have no lanes running through them).
  for (const l of loops) {
    if (!l.label) continue;
    const mid = loopLabelRow(l.arrow);
    putUnit(l.label, l.x, rowTop[mid] + rowHeight[mid] / 2, true);
  }
  // Joined just above the box: between the row's last lane and the box.
  for (const p of joinPlans) {
    if (!p.stub || !p.info) continue;
    const box = laidById.get(p.boxId)!;
    putUnit(p.info, box.cx, (box.y - inPad[rowOf(p.boxId)] + topOf(box)) / 2, false);
  }
  for (const b of sideBoxes) {
    boxes.push(b);
    height = Math.max(height, b.y + b.height + M.margin);
  }

  /* ---------- 11. lines: draw shared stretches once ---------- */
  // A green or red joined line takes its colour, arrowhead included.
  const recolour = joins.filter((j) => j.kind !== 'default');
  const heads = headsOf([...arrows, ...pointers], recolour);
  const segments = [...unionSegments(arrows, recolour, heads), ...unionSegments(pointers, [], heads)];

  let width = Math.ceil(maxX - minX + 2 * M.margin);

  /* ---------- 12. legend: the categories in use, below the chart ---------- */
  const legend = layoutLegend(chart, measure, width, height);
  if (legend) {
    height = legend.y + legend.height + M.margin;
    width = Math.max(width, Math.ceil(legend.x + legend.width + M.margin));
  }
  return {
    layout: {
      width,
      height: Math.ceil(height),
      ...(legend ? { legend } : {}),
      boxes,
      arrows,
      pointers,
      joins,
      segments,
      heads,
      stroke: M.stroke,
    },
    units,
  };
}

/**
 * The legend: one swatch and name per category that has boxes, left to
 * right, wrapping at the chart's width. `bottom` is where the chart ends,
 * its margin included.
 */
function layoutLegend(chart: Chart, measure: Measure, chartWidth: number, bottom: number): LaidLegend | undefined {
  const used = new Set([...chart.rows.flatMap((r) => r.boxes), ...(chart.sideBoxes ?? [])].map((b) => b.category));
  const cats = (chart.categories ?? []).filter((c) => used.has(c.id));
  if (!cats.length) return undefined;
  const font: FontSpec = { size: chart.settings.labelFontSize, bold: false, italic: false };
  const lh = font.size * LINE_HEIGHT;
  const size = Math.round(font.size * 1.1);
  const rowH = Math.max(size, lh);
  const maxW = Math.max(220, chartWidth - 2 * M.margin);
  const x0 = M.margin;
  const y0 = bottom - M.margin + M.legendGap;
  const items: LegendItem[] = [];
  let x = x0;
  let y = y0;
  let right = x0;
  for (const c of cats) {
    const name = c.name.trim() || 'Unnamed category';
    const w = size + M.legendSwatchGap + measure(name, font);
    if (x > x0 && x + w > x0 + maxW) {
      x = x0;
      y += rowH + 6;
    }
    items.push({
      categoryId: c.id,
      name,
      color: c.color,
      x,
      y: y + (rowH - size) / 2,
      size,
      textX: x + size + M.legendSwatchGap,
      textTop: y + (rowH - lh) / 2,
    });
    right = Math.max(right, x + w);
    x += w + M.legendItemGap;
  }
  return {
    x: x0,
    y: y0,
    width: right - x0,
    height: y + rowH - y0,
    fontSize: font.size,
    lineHeight: lh,
    stroke: chart.settings.boxStyle.stroke,
    items,
  };
}

/**
 * Decides where an arrow's label goes: always beside a stretch that is the
 * arrow's own, never beside the line where it joins others into a box.
 *  - Arrow into a box with one parent: beside the stretch entering the box,
 *    on the outer side of its branch (left branches left, right branches right).
 *  - Arrow into a box with several parents, from a box with one child: beside
 *    the stretch leaving the parent, on the outer side.
 *  - Otherwise (both ends shared): above the arrow's own horizontal run, by
 *    the corner where it turns down into the box, on the parent's side.
 */
function labelPlacement(
  a: Arrow,
  idx: ChartIndex,
  forest: Forest,
): { mode: LabelMode; side: Side; owner: string; fixed?: boolean } {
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
  return { mode: 'S1', side, owner: a.to, fixed: true };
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
    lineX,
    symbol: hasSym ? { cx: symCx, cy, r: M.symbolR, kind: a.kind as 'positive' | 'negative' } : undefined,
  };
}

/**
 * Places a label beside its line and its label boxes beyond it, further out:
 * boxes pointing at the label in the first column, boxes pointing at those in
 * the next, and so on. Each box sits level with the middle of the boxes
 * pointing at it, and their short arrows run inward along horizontal and
 * vertical lines into the side of the box (or the label) they point at.
 */
function placeUnit(info: LabelInfo, lineX: number, cy: number): { label?: LaidLabel; boxes: LaidBox[]; pointers: LaidPointer[] } {
  const label = info.width > 0 ? placeLabel(info, lineX, cy) : undefined;
  const side = info.chain;
  if (!side) return { label, boxes: [], pointers: [] };
  const dir = info.side === 'right' ? 1 : -1;
  const tipX = lineX + dir * tipOffset(info.width);
  // Inner edge of each column (the side facing the label).
  const inner: number[] = [];
  let at = tipX + dir * M.sideArrowLen;
  side.colWidth.forEach((w, i) => {
    inner[i] = at;
    at += dir * (w + M.sideArrowLen);
  });
  const boxes: LaidBox[] = [];
  const pointers: LaidPointer[] = [];
  /** Where an arrow into it ends, and the x of the channel its feeders come down. */
  const point = (n: SideNode, ncy: number, tip: { x: number; chan: number; target?: string }) => {
    const sb = n.style.strokeWidth;
    const near = inner[n.level - 1] + (dir * sb) / 2;
    const bx = dir > 0 ? near : near - n.width;
    const lh = n.style.fontSize * LINE_HEIGHT;
    const box: LaidBox = {
      id: n.box.id,
      row: -1,
      x: bx,
      y: ncy - n.height / 2,
      width: n.width,
      height: n.height,
      cx: bx + n.width / 2,
      style: n.style,
      lines: n.lines,
      lineHeight: lh,
      textTop: ncy - (n.lines.length * lh) / 2,
      labelFor: info.arrow.id,
      level: n.level,
      ...(tip.target ? { pointsAt: tip.target } : {}),
    };
    boxes.push(box);
    const tail = inner[n.level - 1];
    const straight = Math.abs(ncy - cyOf.get(tip.target ?? '')!) < 0.01;
    const tcy = cyOf.get(tip.target ?? '')!;
    pointers.push({
      boxId: n.box.id,
      arrowId: info.arrow.id,
      ...(tip.target ? { target: tip.target } : {}),
      kind: n.box.kind,
      color: ARROW_COLORS[n.box.kind],
      points: straight
        ? [
            { x: tail, y: ncy },
            { x: tip.x, y: tcy },
          ]
        : [
            { x: tail, y: ncy },
            { x: tip.chan, y: ncy },
            { x: tip.chan, y: tcy },
            { x: tip.x, y: tcy },
          ],
    });
    // Its own feeders, stacked level with it.
    const col = n.level - 1;
    const outer = dir > 0 ? bx + n.width + sb / 2 : bx - sb / 2;
    const chan = inner[col] + dir * (side.colWidth[col] + M.sideArrowLen / 2);
    stack(n.kids, ncy, { x: outer, chan, target: n.box.id });
    cyOf.set(n.box.id, ncy);
  };
  const cyOf = new Map<string, number>([['', cy]]);
  const stack = (kids: SideNode[], mid: number, tip: { x: number; chan: number; target?: string }) => {
    if (tip.target) cyOf.set(tip.target, mid);
    let top = mid - stackOf(kids) / 2;
    for (const k of kids) {
      point(k, top + k.band / 2, tip);
      top += k.band + M.sideStackGap;
    }
  };
  stack(side.roots, cy, { x: tipX, chan: tipX + (dir * M.sideArrowLen) / 2 });
  return { label, boxes, pointers };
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

interface Path {
  kind: ArrowKind;
  points: Pt[];
  line?: LineStyle;
}

/** A vertical stretch drawn in a colour of its own: `points` top or bottom first, ending at the tip. */
interface Recolour {
  kind: ArrowKind;
  color: string;
  points: [Pt, Pt];
}

const styleKey = (line: LineStyle | undefined) => `${line?.dash ?? ''}|${line?.width ?? LINE_WIDTH}`;
const near = (p: Pt, q: Pt) => Math.abs(p.x - q.x) < 0.01 && Math.abs(p.y - q.y) < 0.01;

/**
 * Splits all arrow polylines into horizontal and vertical runs, overlays them,
 * and returns each stretch once. A stretch shared by arrows of different
 * kinds is drawn black; otherwise it takes its arrows' colour. A stretch
 * inside one of `recolour` takes that colour instead. A shared stretch is
 * dashed or thick only when every arrow on it is. Each line stops where the
 * end (`heads`) at its tip starts.
 */
export function unionSegments(paths: Path[], recolour: Recolour[] = [], heads: ArrowHead[] = []): LineSeg[] {
  interface Iv {
    a: number;
    b: number;
    kind: ArrowKind;
    style: string;
  }
  const vert = new Map<string, { at: number; ivs: Iv[] }>();
  const horiz = new Map<string, { at: number; ivs: Iv[] }>();
  const push = (map: typeof vert, at: number, a: number, b: number, kind: ArrowKind, style: string) => {
    if (Math.abs(b - a) < 0.01) return;
    const key = at.toFixed(2);
    const e = map.get(key) ?? { at, ivs: [] };
    e.ivs.push({ a: Math.min(a, b), b: Math.max(a, b), kind, style });
    map.set(key, e);
  };
  const lineOf = new Map<string, LineStyle | undefined>();
  for (const path of paths) {
    const pts = path.points.map((p) => ({ ...p }));
    // Stop the line where the arrowhead (or bar) starts.
    const tip = pts[pts.length - 1];
    const prev = pts[pts.length - 2];
    const len = Math.hypot(tip.x - prev.x, tip.y - prev.y);
    if (len > 0) {
      const h = heads.find((e) => near(e, tip));
      const cut = Math.min(h ? headSize(h.shape, h.width).len : M.arrowLen, len);
      tip.x -= ((tip.x - prev.x) / len) * cut;
      tip.y -= ((tip.y - prev.y) / len) * cut;
    }
    const style = styleKey(path.line);
    lineOf.set(style, path.line);
    for (let i = 0; i + 1 < pts.length; i++) {
      const p = pts[i];
      const q = pts[i + 1];
      if (Math.abs(p.x - q.x) < 0.01) push(vert, p.x, p.y, q.y, path.kind, style);
      else if (Math.abs(p.y - q.y) < 0.01) push(horiz, p.y, p.x, q.x, path.kind, style);
    }
  }
  const out: LineSeg[] = [];
  const sweep = (map: typeof vert, vertical: boolean) => {
    for (const { at, ivs } of map.values()) {
      const own = vertical
        ? recolour
            .filter((r) => Math.abs(r.points[0].x - at) < 0.01)
            .map((r) => ({ a: Math.min(r.points[0].y, r.points[1].y), b: Math.max(r.points[0].y, r.points[1].y), color: r.color }))
        : [];
      const cuts = [...new Set([...ivs, ...own].flatMap((iv) => [iv.a, iv.b]))].sort((p, q) => p - q);
      let cur: { a: number; b: number; color: string; style: string } | null = null;
      const flush = () => {
        if (!cur) return;
        const seg: LineSeg = vertical
          ? { x1: at, y1: cur.a, x2: at, y2: cur.b, color: cur.color }
          : { x1: cur.a, y1: at, x2: cur.b, y2: at, color: cur.color };
        const line = lineOf.get(cur.style);
        if (line?.dash) seg.dash = line.dash;
        if (line?.width !== undefined && Math.abs(line.width - LINE_WIDTH) > 0.01) seg.width = line.width;
        out.push(seg);
        cur = null;
      };
      for (let i = 0; i + 1 < cuts.length; i++) {
        const u = cuts[i];
        const v = cuts[i + 1];
        const here = ivs.filter((iv) => iv.a <= u + 0.01 && iv.b >= v - 0.01);
        const kinds = new Set(here.map((iv) => iv.kind));
        if (kinds.size === 0) {
          flush();
          continue;
        }
        const color =
          own.find((o) => o.a <= u + 0.01 && o.b >= v - 0.01)?.color ??
          (kinds.size === 1 ? ARROW_COLORS[[...kinds][0]] : ARROW_COLORS.default);
        const styles = new Set(here.map((iv) => iv.style));
        const style = styles.size === 1 ? [...styles][0] : styleKey(undefined);
        if (cur && cur.color === color && cur.style === style && Math.abs(cur.b - u) < 0.01) cur.b = v;
        else {
          flush();
          cur = { a: u, b: v, color, style };
        }
      }
      flush();
    }
  };
  sweep(vert, true);
  sweep(horiz, false);
  return out;
}

/**
 * One end per tip, facing the way the line's last stretch runs: a flat bar
 * when every arrow there inhibits (red), otherwise an arrowhead. Arrows of
 * different kinds meeting at one tip share a black head, unless the tip ends
 * a recoloured stretch, which sets the colour and the end.
 */
export function headsOf(paths: Path[], recolour: Recolour[] = []): ArrowHead[] {
  const map = new Map<string, { x: number; y: number; dir: HeadDir; kinds: Set<ArrowKind>; widths: number[] }>();
  for (const p of paths) {
    const tip = p.points[p.points.length - 1];
    const prev = p.points[p.points.length - 2];
    const dir: HeadDir =
      Math.abs(tip.x - prev.x) < 0.01 ? (tip.y > prev.y ? 'down' : 'up') : tip.x > prev.x ? 'right' : 'left';
    const key = `${tip.x.toFixed(1)}|${tip.y.toFixed(1)}|${dir}`;
    const e = map.get(key) ?? { x: tip.x, y: tip.y, dir, kinds: new Set<ArrowKind>(), widths: [] };
    e.kinds.add(p.kind);
    e.widths.push(p.line?.width ?? LINE_WIDTH);
    map.set(key, e);
  }
  return [...map.values()].map((e) => {
    const re = recolour.find((r) => near(r.points[1], e));
    const kind: ArrowKind = re ? re.kind : e.kinds.size === 1 ? [...e.kinds][0] : 'default';
    // Arrows of mixed thickness share the normal one.
    const width = e.widths.every((w) => Math.abs(w - e.widths[0]) < 0.01) ? e.widths[0] : LINE_WIDTH;
    return {
      x: e.x,
      y: e.y,
      dir: e.dir,
      color: re?.color ?? ARROW_COLORS[kind],
      shape: kind === 'negative' ? 'bar' : 'arrow',
      width,
    };
  });
}
