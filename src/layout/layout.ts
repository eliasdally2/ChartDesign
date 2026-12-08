/**
 * The layout engine: turns a chart (rows, boxes, arrows) into coordinates.
 *
 * Rules it guarantees:
 *  - every box in a row has the same width and height; text wraps to fit
 *  - an arrow between neighbouring rows joins the higher box's bottom edge
 *    and the lower box's top edge, pointing down or up, using only vertical
 *    and horizontal lines
 *  - lines always come out of boxes, never out of other lines: each line
 *    meets a box at a place of its own, a small gap from the next, the set
 *    centred on the box's middle (a line running straight to a box directly
 *    above or below, or a joined line, keeps the middle); lines heading the
 *    same way take their own horizontal runs, so none run on top of another
 *  - an arrow that skips rows runs around the outside of the chart. Alone on
 *    its box's edge (the tail box's bottom, the head box's top) it meets the
 *    middle of that edge; otherwise the middle of the box's side facing the
 *    way round, or, where another box or label is in the way, a place of its
 *    own on the edge beside the others (pointing up, it is a feedback loop)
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
 *  - a box beside another box sits in its row, on its left or right, as near
 *    as the arrow between them and what hangs under either allows; that arrow
 *    runs straight between the two facing sides, its label above the line
 *  - a flow chart beside an arrow is laid out as a chart of its own, in a
 *    frame that stands where a label box would (stacked with the arrow's
 *    label boxes), with a short arrow from the frame to the label; arrows
 *    from its boxes into the main chart run along horizontal and vertical
 *    lines, the way that crosses the fewest boxes and labels
 */
import { buildForest, indexChart, joinOf, normalize, orderedParents, pointingInto, sideLevels, type ChartIndex, type Forest } from '../model/graph';
import {
  APART_GAP,
  ARROW_COLORS,
  arrowColor,
  resolveBoxStyle,
  type Arrow,
  type ArrowKind,
  type BoxStyle,
  type Chart,
  type LineDash,
  type LineStyle,
  type SideBox,
  type SideChart,
  type SideLink,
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
  /** Space between lines meeting one edge of a box, side by side. */
  portGap: 10,
  /** Clear space between arrowheads (or bars) side by side at one edge. */
  portClear: 3,
  /** Least space between two lines leaving one edge side by side, where they crowd it. */
  tightGap: 6,
  /** Least space between a box's corner and the outermost of the arrows kept apart into it. */
  apartInset: 12,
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
  /** Clear space between a box and the box beside it, for the arrow between them. */
  besideGap: 48,
  /** Space between a sideways arrow's line and its label above it. */
  besideLabelGap: 5,
  /** Space between a flow chart beside an arrow and its frame. */
  framePad: 10,
  /** Thickness of that frame's border. */
  frameStroke: 1,
  /** Space between the tip of an arrow into a line and that line. */
  linkTip: 2,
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
  /** Runs sideways between two boxes of one row: the side of `from` that `to` sits on. */
  beside?: Side;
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

/** A flow chart beside an arrow: its frame, and its own layout moved into place inside it. */
export interface LaidSideChart {
  arrowId: string;
  frame: { x: number; y: number; width: number; height: number };
  layout: Layout;
}

/** An arrow from a box of a flow chart beside an arrow into a box, or an arrow's line, of the main chart. */
export interface LaidLink {
  id: string;
  /** The arrow whose flow chart it comes from. */
  arrowId: string;
  /** Its own box, in that flow chart. */
  from: string;
  to: string;
  toArrow?: true;
  kind: ArrowKind;
  color: string;
  /** Tail at its box, tip at the box or line it points at. */
  points: Pt[];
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
  /** Flow charts beside arrows, and the arrows from their boxes into the chart. */
  sideCharts: LaidSideChart[];
  links: LaidLink[];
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
  /** For the frame of a flow chart beside the arrow: its own layout, not yet moved into place. */
  frame?: Layout;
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
  /** The layout, without the arrows from flow charts beside arrows into the chart. */
  layout: Layout;
  units: Unit[];
  /** The layout with those arrows: they are routed once, for the pass that is kept. */
  finish: () => Layout;
}

type Edge = 'top' | 'bottom';

/**
 * One line meeting the top or bottom edge of a box between neighbouring rows:
 * an arrow of its own, or arrows joined into one stretch. Each has its own
 * place on the edge, `offset` from the box's middle.
 */
interface EdgeUnit {
  id: string;
  box: string;
  edge: Edge;
  arrows: Arrow[];
  joined: boolean;
  /** Half the width of the arrowhead or bar drawn here; 0 where a line starts. */
  half: number;
  offset: number;
}

/** Where an arrow around the outside meets one of its boxes. */
interface LoopEnd {
  /** On the middle of the box's side facing the loop's channel, rather than its top or bottom edge. */
  side: boolean;
  /** Along the edge from the box's middle, or down the side from the side's middle. */
  offset: number;
  half: number;
}

/** A stretch of line across a gap between rows, from an arrow's end at the upper box to its end at the lower. */
export interface Run {
  id: string;
  lo: number;
  hi: number;
  /** x of the line's end at the upper box, and at the lower box. */
  topX: number;
  botX: number;
}

/**
 * Gives each run in a gap a track (0 = highest). Runs that overlap never
 * share one, and where it can be helped no run crosses another arrow's line:
 * a run with another arrow's upper end inside it goes below that arrow's run,
 * one with another's lower end inside it goes above.
 */
export function assignTracks(runs: Run[]): Map<string, number> {
  const n = runs.length;
  const below = runs.map(() => new Set<number>());
  const reaches = (from: number, to: number) => {
    const seen = new Set<number>();
    const stack = [from];
    while (stack.length) {
      const u = stack.pop()!;
      if (u === to) return true;
      if (seen.has(u)) continue;
      seen.add(u);
      stack.push(...below[u]);
    }
    return false;
  };
  /** `i` above `j`, unless `j` is already above `i`. */
  const above = (i: number, j: number) => {
    if (!reaches(j, i)) below[i].add(j);
  };
  const inside = (v: number, r: Run) => r.lo + EPS < v && v < r.hi - EPS;
  const order = runs.map((_, i) => i).sort((i, j) => runs[i].lo - runs[j].lo || (runs[i].id < runs[j].id ? -1 : 1));
  // Where one line leaves the box above at the very x where another enters
  // the box below, the first runs above the second, or they would share a
  // stretch. That comes before any crossing.
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i !== j && Math.abs(runs[i].topX - runs[j].botX) < EPS) above(i, j);
    }
  }
  for (let p = 0; p < n; p++) {
    for (let q = p + 1; q < n; q++) {
      const i = order[p];
      const j = order[q];
      const a = runs[i];
      const b = runs[j];
      if (Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) <= EPS) continue;
      if (inside(b.topX, a)) above(j, i);
      else if (inside(b.botX, a)) above(i, j);
      else if (inside(a.topX, b)) above(i, j);
      else if (inside(a.botX, b)) above(j, i);
      else above(i, j);
    }
  }
  const track = new Array<number>(n).fill(0);
  for (let round = 0; round < n; round++) {
    let moved = false;
    for (let i = 0; i < n; i++) {
      for (const j of below[i]) {
        if (track[j] <= track[i]) {
          track[j] = track[i] + 1;
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  return new Map(runs.map((r, i) => [r.id, track[i]]));
}

const M = METRICS;
const EPS = 0.5;

const edgeKey = (id: string, edge: Edge) => `${id}|${edge}`;
/** Half the width of the end drawn where an arrow meets its head box. */
const endHalf = (a: Arrow) => headSize(a.kind === 'negative' ? 'bar' : 'arrow', a.line?.width ?? LINE_WIDTH).half;
/** Half the width of the widest end at normal thickness. */
const HEAD_MAX = M.barHalf;
/** Distance between two neighbouring lines at one edge, given half the width of the end drawn on each. */
const portSpacing = (h1: number, h2: number) => Math.max(M.portGap, h1 + h2 + (h1 && h2 ? M.portClear : 0));

/**
 * The lines between neighbouring rows meeting one edge of a box: one for each
 * arrow, except that arrows joined into the box share one.
 */
function edgeUnits(idx: ChartIndex, id: string, edge: Edge): EdgeUnit[] {
  const j = joinOf(idx, id);
  const joined = j && j.edge === edge ? j.arrows : [];
  const arrows = edge === 'top' ? idx.incoming.get(id)! : idx.outgoing.get(id)!;
  /** Pointing at this box: down into its top, or up into its bottom. */
  const into = (a: Arrow) => (edge === 'top' ? !a.up : !!a.up);
  const list: EdgeUnit[] = [];
  if (joined.length) {
    const kind = idx.boxById.get(id)!.join?.kind;
    const half = Math.max(...joined.map(endHalf), kind === 'negative' ? M.barHalf : 0);
    list.push({ id: joinKey(id), box: id, edge, arrows: joined, joined: true, half, offset: 0 });
  }
  for (const a of arrows) {
    if (joined.includes(a)) continue;
    list.push({ id: a.id, box: id, edge, arrows: [a], joined: false, half: into(a) ? endHalf(a) : 0, offset: 0 });
  }
  return list;
}

/** The end of a line around the outside of the chart on a box's top or bottom edge, beside the lines there. */
interface OuterEnd {
  half: number;
  /** Its head is here, pointing into the box. */
  head: boolean;
  end: LoopEnd;
}

/**
 * Gives the lines at one edge their places, `offset` from the box's middle:
 * those between neighbouring rows in the order of the boxes at their other
 * ends, so they never cross, and beyond them the ends of lines around the
 * outside, `lefts` and `rights` (each left to right). A line alone in pointing
 * into the box at this edge comes into the middle, wherever it comes from; a
 * joined line keeps it too; else, with no line pointing in, or with no gap
 * chosen, the one line running straight to a box directly above or below.
 * Otherwise the lines between neighbouring rows are centred on it, so the gap
 * between two is in the true middle. With `even` (arrows kept apart), every
 * gap between two of those is that wide. A line kept in the middle keeps the
 * others within `room` of it by squeezing them closer, down to the least gaps
 * their ends allow; only beyond that does it move over, as little as it must.
 * Returns them left to right.
 */
function placePorts(
  units: EdgeUnit[],
  x: Map<string, number>,
  room: number,
  even?: number,
  lefts: OuterEnd[] = [],
  rights: OuterEnd[] = [],
): EdgeUnit[] {
  const cx = units.length ? x.get(units[0].box)! : 0;
  const toward = (u: EdgeUnit) => (u.joined ? cx : x.get(u.arrows[0].from === u.box ? u.arrows[0].to : u.arrows[0].from)!);
  const list = [...units].sort((p, q) => toward(p) - toward(q) || (p.id < q.id ? -1 : 1));
  const slots: { half: number; head: boolean; unit?: EdgeUnit; end?: LoopEnd }[] = [
    ...lefts,
    ...list.map((u) => ({ half: u.half, head: !u.joined && u.half > 0, unit: u })),
    ...rights,
  ];
  if (!slots.length) return list;
  const at = [0];
  for (let i = 1; i < slots.length; i++) {
    const [p, q] = [slots[i - 1], slots[i]];
    at.push(at[i - 1] + (even !== undefined && p.unit && q.unit ? even : portSpacing(p.half, q.half)));
  }
  const heads = slots.filter((s) => s.head);
  const straight = slots.filter((s) => s.unit && !s.unit.joined && Math.abs(toward(s.unit) - cx) < EPS);
  const anchor =
    slots.find((s) => s.unit?.joined) ?? (heads.length === 1 ? heads[0] : even === undefined && straight.length === 1 ? straight[0] : undefined);
  const inUnits = slots.flatMap((s, i) => (s.unit ? [i] : []));
  const [lo, hi] = inUnits.length ? [inUnits[0], inUnits[inUnits.length - 1]] : [0, slots.length - 1];
  let shift = -(at[lo] + at[hi]) / 2;
  if (anchor) {
    const ai = slots.indexOf(anchor);
    squeeze(slots, at, ai, room);
    const [first, last] = [at[0], at[at.length - 1]];
    // Kept on the box, if it can be: moved over only as far as it must.
    if (last - first <= 2 * room) shift = Math.min(Math.max(-at[ai], -room - first), room - last);
  }
  slots.forEach((s, i) => {
    if (s.unit) s.unit.offset = at[i] + shift;
    if (s.end) s.end.offset = at[i] + shift;
  });
  return list;
}

/**
 * Brings the places `at` of the lines either side of the one at `ai` closer
 * to it, where they reach further than `room`: each gap gives up its share
 * of what it has beyond the least it may be.
 */
function squeeze(slots: { half: number }[], at: number[], ai: number, room: number) {
  const least = (i: number) => {
    const [h1, h2] = [slots[i].half, slots[i + 1].half];
    return Math.max(M.tightGap, h1 + h2 + (h1 || h2 ? M.portClear : 0));
  };
  for (const dir of [1, -1]) {
    const end = dir > 0 ? at.length - 1 : 0;
    const over = dir * (at[end] - at[ai]) - room;
    if (over <= 0) continue;
    // Gaps out from the held line, nearest first: gap i is between i and i + 1.
    const gaps = dir > 0 ? Array.from({ length: end - ai }, (_, k) => ai + k) : Array.from({ length: ai }, (_, k) => ai - 1 - k);
    const spare = gaps.map((i) => Math.max(0, at[i + 1] - at[i] - least(i)));
    const total = spare.reduce((a, b) => a + b, 0);
    if (!total) continue;
    const take = Math.min(1, over / total);
    let moved = 0;
    gaps.forEach((i, k) => {
      moved += spare[k] * take;
      // Every place beyond this gap comes in by what the gaps so far give up.
      const j = dir > 0 ? i + 1 : i;
      at[j] -= dir * moved;
    });
  }
}

/** Offsets along a side of a box for ends spread around its middle, in order. */
function spread(halves: number[]): number[] {
  const gaps = halves.slice(1).map((h, i) => portSpacing(halves[i], h));
  let at = -gaps.reduce((s, g) => s + g, 0) / 2;
  return halves.map((_, i) => (i ? (at += gaps[i - 1]) : at));
}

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

export function computeLayout(input: Chart, measure: Measure, opts: { legend?: boolean } = {}): Layout {
  const chart = normalize(input);
  const legend = opts.legend !== false;
  let sides = new Map<string, Side>();
  let pass = layoutPass(chart, measure, sides, legend);
  // Labels then move to the side of their line that faces outwards; that can
  // move things, so check once more.
  for (let i = 0; i < 2; i++) {
    const want = wantedSides(pass);
    if (!want) break;
    sides = want;
    pass = layoutPass(chart, measure, sides, legend);
  }
  return pass.finish();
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
  const sub = a.sideChart && !a.side && a.sideChart.rows.some((r) => r.boxes.length) ? sideLayout(a.sideChart, chart, measure) : undefined;
  if (sbs.length || sub) {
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
    if (sub) {
      // The flow chart's frame stands below the label boxes pointing at the label.
      const fw = sub.width - 2 * M.margin + 2 * M.framePad;
      const fh = sub.height - 2 * M.margin + 2 * M.framePad;
      const box: SideBox = { id: frameKey(a.id), text: '', style: {}, arrowId: a.id, kind: 'default' };
      const frame: SideNode = { box, style: { ...settings.boxStyle, strokeWidth: M.frameStroke }, lines: [], width: fw, height: fh, level: 1, kids: [], band: fh, frame: sub };
      nodes.set(box.id, frame);
      roots.push(frame);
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

/** Key of the frame around an arrow's flow chart, where a label box would have its id. */
export const frameKey = (arrowId: string) => `frame:${arrowId}`;

const sideLayouts = new WeakMap<SideChart, { key: unknown[]; layout: Layout }>();

/** The layout of a flow chart beside an arrow, as a chart of its own with the main chart's settings and colours. */
function sideLayout(sc: SideChart, chart: Chart, measure: Measure): Layout {
  const key = [chart.settings, chart.categories, measure];
  const hit = sideLayouts.get(sc);
  if (hit && hit.key.every((k, i) => k === key[i])) return hit.layout;
  const view: Chart = {
    version: 1,
    name: '',
    rows: sc.rows,
    arrows: sc.arrows,
    settings: chart.settings,
    ...(sc.sideBoxes ? { sideBoxes: sc.sideBoxes } : {}),
    ...(chart.categories ? { categories: chart.categories } : {}),
  };
  const layout = computeLayout(view, measure, { legend: false });
  sideLayouts.set(sc, { key, layout });
  return layout;
}

function layoutPass(input: Chart, measure: Measure, sides: Map<string, Side>, withLegend: boolean): Pass {
  // Hidden arrows place boxes like any other (the forest), but none of them is
  // drawn: everything below works on the arrows that show.
  const forest = buildForest(input, indexChart(input));
  const chart = input.arrows.some((a) => a.hidden) ? { ...input, arrows: input.arrows.filter((a) => !a.hidden) } : input;
  const idx = indexChart(chart);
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
  /** Joins two boxes of one row: drawn sideways, with a label of its own kind. */
  const level = (a: Arrow) => rowOf(a.from) === rowOf(a.to);
  const structural = chart.arrows.filter((a) => !loopIds.has(a.id) && !level(a));
  const sideByArrow = new Map<string, SideBox[]>();
  for (const sb of chart.sideBoxes ?? []) sideByArrow.set(sb.arrowId, [...(sideByArrow.get(sb.arrowId) ?? []), sb]);
  const labels = new Map<string, LabelInfo>();
  const loopLabels = new Map<string, LabelInfo>();
  // The label of a sideways arrow stands above its line, between its two boxes.
  const besideLabels = new Map<string, ReturnType<typeof measureUnit>>();
  for (const a of idx.placedBy.values()) {
    if (a.kind !== 'default' || a.label.trim()) besideLabels.set(a.id, measureUnit(a, [], chart, measure));
  }
  const besideLift = (a: Arrow) => M.besideLabelGap + Math.max(0, ((a.line?.width ?? LINE_WIDTH) - LINE_WIDTH) / 2);
  /** Clear space between a box and its host: room for the arrow and its label; a hidden one keeps them a neighbour's distance apart. */
  const besideGap = (boxId: string) => {
    const a = idx.placedBy.get(boxId);
    if (!a) return M.hGap;
    const m = besideLabels.get(a.id);
    return Math.max(M.besideGap, m ? Math.ceil(m.width + 2 * (M.arrowLen + 3)) : 0);
  };
  for (const a of chart.arrows) {
    if (level(a)) continue;
    const sb = sideByArrow.get(a.id) ?? [];
    if (a.kind === 'default' && !a.label.trim() && !sb.length && !a.sideChart) continue;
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
  // box), or beside the stem under a box that upward arrows join into.
  interface JoinPlan {
    boxId: string;
    edge: Edge;
    arrows: Arrow[];
    kind: ArrowKind;
  }
  const joinPlans: JoinPlan[] = [];
  for (const row of chart.rows) {
    for (const b of row.boxes) {
      const j = joinOf(idx, b.id);
      if (!j) continue;
      const kind = b.join?.kind ?? 'default';
      joinPlans.push({ boxId: b.id, edge: j.edge, arrows: j.arrows, kind });
      if (!b.join) continue;
      const id = joinKey(b.id);
      // `from` sets the gap the label sits in (the gap above `to`); the label's
      // owner is `from` for a stem under the box, `to` for one above it.
      const [from, to] = j.edge === 'bottom' ? [b.id, j.arrows[0].to] : [j.arrows[0].from, b.id];
      const pseudo: Arrow = { id, from, to, kind, label: b.join.label };
      const m = measureUnit(pseudo, [], chart, measure);
      if (m.width === 0) continue;
      labels.set(id, { arrow: pseudo, mode: j.edge === 'bottom' ? 'S1' : 'S2', side: sides.get(id) ?? 'right', owner: b.id, ...m });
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

  // The lines meeting each box's top and bottom edges, each with a place of
  // its own. Where they will sit is known once the boxes are placed; until
  // then, room is kept for them spreading either way from the middle.
  const unitsOf = new Map<string, EdgeUnit[]>();
  for (const row of chart.rows) for (const b of row.boxes) for (const e of ['top', 'bottom'] as const) unitsOf.set(edgeKey(b.id, e), edgeUnits(idx, b.id, e));
  // Arrows into a box that does not join them are apart: the same gap between
  // each two at an edge they point at, as chosen, but kept on the box and wide
  // enough for their ends.
  const evenGap = new Map<string, number>();
  for (const row of chart.rows) {
    for (const b of row.boxes) {
      const j = joinOf(idx, b.id);
      for (const e of ['top', 'bottom'] as const) {
        if (j?.edge === e) continue;
        const us = unitsOf.get(edgeKey(b.id, e))!;
        if (pointingInto(idx, b.id, e).length < 2) continue;
        const half = Math.max(...us.map((u) => u.half));
        const fit = (widthOf(b.id) - 2 * M.apartInset) / (us.length - 1);
        evenGap.set(edgeKey(b.id, e), Math.max(portSpacing(half, half), Math.min(b.apart ?? APART_GAP.start, fit)));
      }
    }
  }
  const spreadOf = (id: string, edge: Edge) => {
    const us = unitsOf.get(edgeKey(id, edge))!;
    if (us.length < 2) return 0;
    const half = Math.max(...us.map((u) => u.half));
    return (us.length - 1) * (evenGap.get(edgeKey(id, edge)) ?? portSpacing(half, half));
  };
  const labelEdge = (info: LabelInfo): Edge => (info.owner === info.arrow.from ? 'bottom' : 'top');
  /** How far a label may have to stand off its line to clear the other lines out of the same box. */
  const labelSpread = (info: LabelInfo) => {
    let s = spreadOf(info.owner, labelEdge(info));
    // Above the runs, beside the corner into a box: the lines down from the row above are near.
    if (info.fixed) for (const p of orderedParents(info.owner, idx)) s = Math.max(s, spreadOf(p, 'bottom'));
    return s;
  };

  const items = new Map<string, Item[]>();
  for (const row of chart.rows) {
    for (const b of row.boxes) {
      const r = rowOf(b.id);
      const w = widthOf(b.id);
      const list: Item[] = [{ key: boxKey(r), lo: -w / 2, hi: w / 2, what: 'box' }];
      const line = (s: number) => (key: number) => list.push({ key, lo: -M.lineClear - s, hi: M.lineClear + s, what: 'line' });
      // A line out of a box runs down to the arrows' horizontal runs, a line
      // into one from them; a straight arrow alone runs through the whole gap.
      const ins = idx.incoming.get(b.id)!;
      const outs = idx.outgoing.get(b.id)!;
      if (ins.length) {
        const lone = ins.length === 1 && idx.outgoing.get(ins[0].from)!.length === 1;
        (lone ? gapKeys(r - 1) : [gapKey(r - 1), zoneKey(r - 1, 'S2'), zoneKey(r - 1, 'in')]).forEach(line(spreadOf(b.id, 'top')));
      }
      if (outs.length) {
        const lone = outs.length === 1 && idx.incoming.get(outs[0].to)!.length === 1;
        (lone ? gapKeys(r) : [gapKey(r), zoneKey(r, 'S1')]).forEach(line(spreadOf(b.id, 'bottom')));
      }
      items.set(b.id, list);
    }
  }
  // The last stretch of an arrow coming around the outside, into a box: in
  // the middle, or beside the lines already there.
  for (const a of idx.loops) {
    const head = a.up ? a.from : a.to;
    const us = unitsOf.get(edgeKey(head, 'top'))!.length;
    const s = us ? spreadOf(head, 'top') + portSpacing(HEAD_MAX, HEAD_MAX) : 0;
    items.get(head)!.push({ key: zoneKey(rowOf(head) - 1, 'in'), lo: -M.lineClear - s, hi: M.lineClear + s, what: 'line' });
  }
  for (const info of labels.values()) {
    const r = rowOf(info.arrow.from);
    const [lo, hi] = labelExtent(info);
    const s = labelSpread(info);
    // A straight arrow alone between two boxes has its label level with the
    // middle of the whole gap.
    const lone =
      !info.arrow.id.startsWith('join:') &&
      idx.outgoing.get(info.arrow.from)!.length === 1 &&
      idx.incoming.get(info.arrow.to)!.length === 1;
    const keys = lone ? gapKeys(r) : [zoneKey(r, info.mode === 'S1' ? 'S1' : 'S2')];
    for (const key of keys) items.get(info.owner)!.push({ key, lo: lo - s, hi: hi + s, what: 'label' });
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
    // The boxes beside it, each with everything under it: as near as the
    // arrow between them and whatever hangs under either allows.
    const beside = forest.beside.get(id);
    for (const side of ['left', 'right'] as const) {
      const sid = beside?.[side];
      if (!sid) continue;
      const sc = layoutNode(sid);
      const apart = side === 'right' ? separation(c, sc) : separation(sc, c);
      const o = Math.max(widthOf(id) + besideGap(sid), Number.isFinite(apart) ? apart : 0) * (side === 'right' ? 1 : -1);
      offset.set(sid, o);
      for (const [key, [lo, hi]] of sc) addExtent(c, key, lo + o, hi + o);
    }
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
    const beside = forest.beside.get(id);
    for (const k of [beside?.left, beside?.right]) if (k) place(k, at + offset.get(k)!);
  };
  forest.roots.forEach((r, k) => place(r, rootPos[k]));

  centreMergeChildren(chart, idx, forest, items, x);

  /** Where each arrow between neighbouring rows meets each of its boxes, from the box's middle; set once the loops' ends are placed. */
  const portOff = new Map<string, number>();
  const portX = (a: Arrow, box: string) => x.get(box)! + (portOff.get(`${a.id}@${box}`) ?? 0);
  const joinX = (box: string) => x.get(box)! + (unitsOf.get(edgeKey(box, 'top'))!.concat(unitsOf.get(edgeKey(box, 'bottom'))!).find((u) => u.joined)?.offset ?? 0);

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
    /** The box it leaves (from its bottom or side) and the box it points at (into its top or side). */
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
    tailEnd: LoopEnd;
    headEnd: LoopEnd;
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
      tailEnd: { side: false, offset: 0, half: 0 },
      headEnd: { side: false, offset: 0, half: endHalf(a) },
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
  // Where each loop meets its boxes. Alone on the edge it would use (the tail
  // box's bottom, the head box's top), in the middle of it. Otherwise from
  // the middle of the box's side facing the loop's channel, straight out,
  // unless another box or another loop's label is in the way: then from a
  // place of its own on the edge, beyond the lines already there.
  interface End {
    l: Loop;
    box: string;
    head: boolean;
    end: LoopEnd;
  }
  const ends: End[] = loops.flatMap((l) => [
    { l, box: l.tail, head: false, end: l.tailEnd },
    { l, box: l.head, head: true, end: l.headEnd },
  ]);
  const endEdge = (e: End): Edge => (e.head ? 'top' : 'bottom');
  const onEdge = new Map<string, number>();
  for (const e of ends) onEdge.set(edgeKey(e.box, endEdge(e)), (onEdge.get(edgeKey(e.box, endEdge(e))) ?? 0) + 1);
  const sideFree = (l: Loop, id: string) => {
    const r = rowOf(id);
    const pos = idx.posOf.get(id)!;
    if (l.side === 'right' ? pos !== chart.rows[r].boxes.length - 1 : pos !== 0) return false;
    return !loops.some((o) => o.side === l.side && o.order < l.order && o.label && loopLabelRow(o.arrow) === r);
  };
  const bySide = new Map<string, End[]>();
  const byEdge = new Map<string, End[]>();
  const put = (m: Map<string, End[]>, k: string, e: End) => m.set(k, [...(m.get(k) ?? []), e]);
  for (const e of ends) {
    const k = edgeKey(e.box, endEdge(e));
    const crowded = unitsOf.get(k)!.length + onEdge.get(k)! > 1;
    if (crowded && sideFree(e.l, e.box)) put(bySide, `${e.box}|${e.l.side}`, e);
    else put(byEdge, k, e);
  }
  // On a side: ends whose loop runs on up the channel at the top, inner loops
  // highest; then those whose loop runs on down it, outer loops highest. So
  // no loop crosses another one leaving the same side.
  const goesUp = (e: End) => e.head !== !!e.l.arrow.up;
  /** Offsets down a side for its ends, in order: around its middle, or the one head among them in it. */
  const sideAt = (list: End[]) => {
    const at = spread(list.map((e) => e.end.half));
    const heads = list.filter((e) => e.head);
    const shift = heads.length === 1 ? -at[list.indexOf(heads[0])] : 0;
    return at.map((o) => o + shift);
  };
  for (const list of bySide.values()) {
    list.sort((p, q) => (goesUp(p) !== goesUp(q) ? (goesUp(p) ? -1 : 1) : goesUp(p) ? p.l.order - q.l.order : q.l.order - p.l.order));
    const room = rowHeight[rowOf(list[0].box)] - 2 * M.labelPadY;
    const fits = () => Math.max(...sideAt(list).map(Math.abs)) <= room / 2;
    while (list.length > 1 && !fits()) {
      const e = list.pop()!;
      put(byEdge, edgeKey(e.box, endEdge(e)), e);
    }
    sideAt(list).forEach((o, i) => {
      list[i].end.side = true;
      list[i].end.offset = o;
    });
  }
  // On the top and bottom edges: the lines between neighbouring rows, and
  // beyond them the loops' ends, inner loops furthest out (their lanes are
  // nearest the box, so they cross no other loop's line).
  const outer = (e: End): OuterEnd => ({ half: e.end.half, head: e.head, end: e.end });
  for (const row of chart.rows) {
    for (const b of row.boxes) {
      for (const edge of ['top', 'bottom'] as const) {
        const k = edgeKey(b.id, edge);
        const list = byEdge.get(k) ?? [];
        const lefts = list.filter((e) => e.l.side === 'left').sort((p, q) => p.l.order - q.l.order);
        const rights = list.filter((e) => e.l.side === 'right').sort((p, q) => q.l.order - p.l.order);
        const placed = placePorts(unitsOf.get(k)!, x, widthOf(b.id) / 2 - M.apartInset, evenGap.get(k), lefts.map(outer), rights.map(outer));
        unitsOf.set(k, placed);
        for (const u of placed) for (const a of u.arrows) portOff.set(`${a.id}@${u.box}`, u.offset);
      }
    }
  }

  // Lanes, for the loops that meet a box at its edge.
  const outCount = new Array<number>(nRows).fill(0);
  const inCount = new Array<number>(nRows).fill(0);
  const laneOrder = (p: Loop, q: Loop) => p.order - q.order || (p.side === q.side ? 0 : p.side === 'left' ? -1 : 1);
  for (let r = 0; r < nRows; r++) {
    const out = loops.filter((l) => rowOf(l.tail) === r && !l.tailEnd.side).sort(laneOrder);
    out.forEach((l, i) => (l.outLane = i));
    outCount[r] = out.length;
    const inn = loops.filter((l) => rowOf(l.head) === r && !l.headEnd.side).sort(laneOrder);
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
    /** Arrow id -> track of its horizontal run. */
    trackOf: Map<string, number>;
    /** Arrows drawn as one straight line: their ends are level with each other. */
    straight: Set<string>;
    /** Straight arrows alone between their two boxes; a label goes level with the middle of the gap. */
    lone: Set<string>;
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
    const straight = new Set<string>();
    const runs: Run[] = [];
    for (const a of arrows) {
      const topX = portX(a, a.from);
      const botX = portX(a, a.to);
      if (Math.abs(topX - botX) < EPS) {
        straight.add(a.id);
        if (idx.outgoing.get(a.from)!.length === 1 && idx.incoming.get(a.to)!.length === 1) lone.add(a.id);
        continue;
      }
      runs.push({ id: a.id, lo: Math.min(topX, botX), hi: Math.max(topX, botX), topX, botX });
    }
    // Every horizontal run has its own track where it would overlap another, ordered so lines cross as little as they can.
    const trackOf = assignTracks(runs);
    const tracks = runs.length ? Math.max(...trackOf.values()) + 1 : 0;

    const crossed = new Set<string>();
    for (const id of lone) {
      const lx = portX(structural.find((a) => a.id === id)!, structural.find((a) => a.id === id)!.from);
      if (runs.some((g) => g.lo + EPS < lx && lx < g.hi - EPS)) crossed.add(id);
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
    gaps.push({ tracks, trackOf, straight, lone, crossed, s1Need, s2Need, wholeNeed });
  }

  // A gap holds, top to bottom: the lanes of loops leaving the row above, its
  // own arrows and labels (the core), and the lanes of loops entering the row below.
  const inPad = new Array<number>(nRows).fill(M.loopInPad);
  // A loop's label sits level with the middle of a row; where it (with its
  // label boxes) is taller than the row, the lanes next to that row run
  // above and below it, so other loops' lines keep clear.
  const spill = new Array<number>(nRows).fill(0);
  for (const l of loops) {
    if (!l.label) continue;
    const r = loopLabelRow(l.arrow);
    spill[r] = Math.max(spill[r], Math.ceil((l.label.unitHeight - rowHeight[r]) / 2 + M.labelPadY));
  }
  // A sideways arrow's label stands above its line; where it is taller than
  // the half of the row above the line, everything in the gap above keeps
  // clear of what sticks out.
  const rise = new Array<number>(nRows).fill(0);
  for (const a of idx.placedBy.values()) {
    const m = besideLabels.get(a.id);
    const r = rowOf(a.from);
    if (m) rise[r] = Math.max(rise[r], Math.ceil(m.height + besideLift(a) - rowHeight[r] / 2 + M.labelPadY));
  }
  const outPad = spill.map((sp) => Math.max(M.loopOutPad, sp));
  spill.forEach((sp, r) => (inPad[r] = Math.max(inPad[r], sp, rise[r])));
  const outBlock = (r: number) => (outCount[r] ? outPad[r] + (outCount[r] - 1) * M.trackSpacing + M.loopLanePad : spill[r]);
  const inBlock = (r: number) => (inCount[r] ? inPad[r] + (inCount[r] - 1) * M.trackSpacing + M.loopLanePad : Math.max(spill[r], rise[r]));
  let gapHeight = M.minRowGap;
  gaps.forEach((g, r) => {
    const routed =
      g.tracks > 0 || g.s1Need > 0 || g.s2Need > 0
        ? Math.max(M.s1Min, g.s1Need) + Math.max(0, g.tracks - 1) * M.trackSpacing + Math.max(M.s2Min, g.s2Need)
        : 0;
    gapHeight = Math.max(gapHeight, outBlock(r) + Math.max(routed, g.wholeNeed) + inBlock(r + 1));
  });
  gapHeight = Math.ceil(gapHeight);

  const rowTop: number[] = [];
  let y = M.margin + (inCount[0] ? inPad[0] + (inCount[0] - 1) * M.trackSpacing : Math.max(spill[0], rise[0]));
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
      const y0 = bottomOf(laidById.get(a.from)!);
      const y1 = topOf(laidById.get(a.to)!);
      const x0 = portX(a, a.from);
      const x1 = portX(a, a.to);
      let points: Pt[];
      if (g.straight.has(a.id)) {
        points = [
          { x: x0, y: y0 },
          { x: x0, y: y1 },
        ];
      } else {
        const ty = top + s1 + g.trackOf.get(a.id)! * M.trackSpacing;
        points = [
          { x: x0, y: y0 },
          { x: x0, y: ty },
          { x: x1, y: ty },
          { x: x1, y: y1 },
        ];
      }
      const laid: LaidArrow = { id: a.id, from: a.from, to: a.to, kind: a.kind, color: arrowColor(a), points };
      if (a.line) laid.line = a.line;
      if (a.up) {
        points.reverse();
        laid.up = true;
      }
      arrows.push(laid);
    }
  });

  /* ---------- 8. arrows around the outside ---------- */
  /** Where a loop meets the middle of a box's side facing its channel. */
  const sidePoint = (b: LaidBox, side: Side, offset: number): Pt => ({
    x: side === 'right' ? b.x + b.width + b.style.strokeWidth / 2 : b.x - b.style.strokeWidth / 2,
    y: b.y + b.height / 2 + offset,
  });
  for (const l of loops) {
    const tail = laidById.get(l.tail)!;
    const head = laidById.get(l.head)!;
    const outY = tail.y + tail.height + outPad[rowOf(l.tail)] + l.outLane * M.trackSpacing;
    const inY = head.y - inPad[rowOf(l.head)] - l.inLane * M.trackSpacing;
    const t = l.tailEnd;
    const h = l.headEnd;
    const start = t.side ? sidePoint(tail, l.side, t.offset) : { x: tail.cx + t.offset, y: bottomOf(tail) };
    const tip = h.side ? sidePoint(head, l.side, h.offset) : { x: head.cx + h.offset, y: topOf(head) };
    arrows.push({
      id: l.arrow.id,
      from: l.arrow.from,
      to: l.arrow.to,
      kind: l.arrow.kind,
      color: arrowColor(l.arrow),
      points: [
        start,
        ...(t.side ? [{ x: l.x, y: start.y }] : [{ x: start.x, y: outY }, { x: l.x, y: outY }]),
        ...(h.side ? [{ x: l.x, y: tip.y }] : [{ x: l.x, y: inY }, { x: tip.x, y: inY }]),
        tip,
      ],
      ...(l.arrow.up ? { up: true } : {}),
      ...(l.arrow.line ? { line: l.arrow.line } : {}),
      loop: true,
    });
  }

  /* ---------- 8b. sideways arrows, from a box to the box beside it ---------- */
  for (const a of idx.placedBy.values()) {
    const host = laidById.get(a.from)!;
    const other = laidById.get(a.to)!;
    const right = a.side === 'right';
    const y = host.y + host.height / 2;
    const atHost = sidePoint(host, right ? 'right' : 'left', 0);
    const atOther = sidePoint(other, right ? 'left' : 'right', 0);
    const laid: LaidArrow = {
      id: a.id,
      from: a.from,
      to: a.to,
      kind: a.kind,
      color: arrowColor(a),
      points: a.up ? [atOther, atHost] : [atHost, atOther],
      beside: right ? 'right' : 'left',
      ...(a.up ? { up: true } : {}),
      ...(a.line ? { line: a.line } : {}),
    };
    const m = besideLabels.get(a.id);
    if (m && m.width > 0) laid.label = placeLabelAbove(a, m, (atHost.x + atOther.x) / 2, y - besideLift(a));
    arrows.push(laid);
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
    const jx = joinX(p.boxId);
    return {
      boxId: p.boxId,
      edge: p.edge,
      kind: p.kind,
      color: ARROW_COLORS[p.kind],
      points: [
        { x: jx, y: joinY },
        { x: jx, y: tipY },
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
  const sideCharts: LaidSideChart[] = [];
  /** The vertical stretches of every arrow. */
  const verticals = arrows.flatMap((a) =>
    a.points.slice(1).flatMap((q, i) => {
      const p = a.points[i];
      return Math.abs(p.x - q.x) < 0.01 ? [{ x: p.x, lo: Math.min(p.y, q.y), hi: Math.max(p.y, q.y) }] : [];
    }),
  );
  /**
   * A label goes beside its own line. Where other lines out of the same box
   * run close beside it, on the label's side, it stands beyond them, so it
   * crosses none.
   */
  const clearOf = (info: LabelInfo, lineX: number, cy: number) => {
    const dir = info.side === 'right' ? 1 : -1;
    const lo = cy - info.unitHeight / 2;
    const hi = cy + info.unitHeight / 2;
    let at = lineX;
    for (let guard = 0; guard < verticals.length; guard++) {
      const near = verticals.filter((v) => v.lo < hi && v.hi > lo && dir * (v.x - at) > 0.01 && dir * (v.x - at) < info.reach + M.lineClear - 0.01);
      if (!near.length) break;
      at = dir > 0 ? Math.max(...near.map((v) => v.x)) : Math.min(...near.map((v) => v.x));
    }
    return at;
  };
  const putUnit = (info: LabelInfo, lineX: number, cy: number, loop: boolean) => {
    const placed = placeUnit(info, loop ? lineX : clearOf(info, lineX, cy), cy);
    if (placed.label) {
      placed.label.lineX = lineX;
      labelled.get(info.arrow.id)!.label = placed.label;
    }
    sideBoxes.push(...placed.boxes);
    pointers.push(...placed.pointers);
    sideCharts.push(...placed.sideCharts);
    units.push({ arrowId: info.arrow.id, side: info.side, lineX, fixed: loop || !!info.fixed });
  };
  for (const list of stacks.values()) {
    const first = list[0];
    const r = rowOf(first.arrow.from);
    const reg = regions.get(r)!;
    const gap = gaps[r];
    const isWhole = list.some((l) => gap.lone.has(l.arrow.id) && !gap.crossed.has(l.arrow.id));
    const sp = isWhole ? reg.whole : first.mode === 'S1' ? reg.s1 : reg.s2;
    let top = (sp[0] + sp[1]) / 2 - stackHeight(list) / 2;
    for (const info of list) {
      const lineX = info.arrow.id === joinKey(info.owner) ? joinX(info.owner) : portX(info.arrow, info.owner);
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
  for (const b of sideBoxes) {
    boxes.push(b);
    height = Math.max(height, b.y + b.height + M.margin);
  }
  for (const sc of sideCharts) height = Math.max(height, sc.frame.y + sc.frame.height + M.margin);

  /* ---------- 11. lines: draw shared stretches once ---------- */
  // A green or red joined line takes its colour, arrowhead included.
  const recolour = joins.filter((j) => j.kind !== 'default');
  const lines = (links: LaidLink[]) => {
    const heads = headsOf([...arrows, ...pointers, ...links], recolour);
    const segments = [...unionSegments(arrows, recolour, heads), ...unionSegments(pointers, [], heads), ...unionSegments(links, [], heads)];
    return { links, segments, heads };
  };

  let width = Math.ceil(maxX - minX + 2 * M.margin);

  /* ---------- 12. legend: the categories in use, below the chart ---------- */
  const legend = withLegend ? layoutLegend(chart, measure, width, height) : undefined;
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
      sideCharts,
      ...lines([]),
      stroke: M.stroke,
    },
    units,
    finish() {
      const links = routeLinks(chart, sideCharts, boxes, arrows, joins, pointers);
      return links.length ? { ...this.layout, ...lines(links) } : this.layout;
    },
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

/** The label of a sideways arrow: centred on `cx`, its bottom at `bottom`, the symbol before the text. */
function placeLabelAbove(a: Arrow, m: { lines: string[]; width: number; height: number; fontSize: number }, cx: number, bottom: number): LaidLabel {
  const hasSym = a.kind !== 'default';
  const symW = hasSym ? 2 * M.symbolR : 0;
  const gap = hasSym && m.lines.length ? M.symbolGap : 0;
  const lh = m.fontSize * LINE_HEIGHT;
  const x0 = cx - m.width / 2;
  const cy = bottom - m.height / 2;
  return {
    arrowId: a.id,
    side: a.side ?? 'right',
    kind: a.kind,
    color: arrowColor(a),
    fontSize: m.fontSize,
    lines: m.lines,
    lineHeight: lh,
    x: x0,
    y: bottom - m.height,
    width: m.width,
    height: m.height,
    textX: x0 + symW + gap,
    textAnchor: 'start',
    textTop: cy - (m.lines.length * lh) / 2,
    lineX: cx,
    symbol: hasSym ? { cx: x0 + M.symbolR, cy, r: M.symbolR, kind: a.kind as 'positive' | 'negative' } : undefined,
  };
}

function placeLabel(info: LabelInfo, lineX: number, cy: number): LaidLabel {
  const a = info.arrow;
  const color = arrowColor(a);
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
function placeUnit(
  info: LabelInfo,
  lineX: number,
  cy: number,
): { label?: LaidLabel; boxes: LaidBox[]; pointers: LaidPointer[]; sideCharts: LaidSideChart[] } {
  const label = info.width > 0 ? placeLabel(info, lineX, cy) : undefined;
  const side = info.chain;
  if (!side) return { label, boxes: [], pointers: [], sideCharts: [] };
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
  const sideCharts: LaidSideChart[] = [];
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
    if (n.frame) {
      // The flow chart's own layout has a margin all round; inside the frame it has the frame's padding.
      const frame = { x: bx, y: ncy - n.height / 2, width: n.width, height: n.height };
      const moved = moveLayout(n.frame, frame.x + M.framePad - M.margin, frame.y + M.framePad - M.margin);
      sideCharts.push({ arrowId: info.arrow.id, frame, layout: moved });
    } else boxes.push(box);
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
  return { label, boxes, pointers, sideCharts };
}

/** A layout with everything in it moved by (dx, dy). */
export function moveLayout(l: Layout, dx: number, dy: number): Layout {
  const pt = (p: Pt): Pt => ({ x: p.x + dx, y: p.y + dy });
  const label = (lb: LaidLabel): LaidLabel => ({
    ...lb,
    x: lb.x + dx,
    y: lb.y + dy,
    textX: lb.textX + dx,
    textTop: lb.textTop + dy,
    lineX: lb.lineX + dx,
    ...(lb.symbol ? { symbol: { ...lb.symbol, cx: lb.symbol.cx + dx, cy: lb.symbol.cy + dy } } : {}),
  });
  return {
    ...l,
    boxes: l.boxes.map((b) => ({ ...b, x: b.x + dx, y: b.y + dy, cx: b.cx + dx, textTop: b.textTop + dy })),
    arrows: l.arrows.map((a) => ({ ...a, points: a.points.map(pt), ...(a.label ? { label: label(a.label) } : {}) })),
    pointers: l.pointers.map((p) => ({ ...p, points: p.points.map(pt) })),
    joins: l.joins.map((j) => ({ ...j, points: [pt(j.points[0]), pt(j.points[1])], ...(j.label ? { label: label(j.label) } : {}) })),
    segments: l.segments.map((g) => ({ ...g, x1: g.x1 + dx, y1: g.y1 + dy, x2: g.x2 + dx, y2: g.y2 + dy })),
    heads: l.heads.map((h) => ({ ...h, x: h.x + dx, y: h.y + dy })),
    sideCharts: l.sideCharts.map((c) => ({ ...c, frame: { ...c.frame, x: c.frame.x + dx, y: c.frame.y + dy }, layout: moveLayout(c.layout, dx, dy) })),
    links: l.links.map((k) => ({ ...k, points: k.points.map(pt) })),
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
      // A box beside another goes where that box goes.
      const primary = forest.primary.get(b.id);
      if (!primary || forest.children.get(primary)!.length !== 1) continue;
      const want = (x.get(parents[0])! + x.get(parents[parents.length - 1])!) / 2;
      const raw = want - x.get(b.id)!;
      if (Math.abs(raw) < EPS) continue;

      const subtree = new Set<string>();
      const collect = (id: string) => {
        subtree.add(id);
        for (const k of forest.children.get(id)!) collect(k);
        const beside = forest.beside.get(id);
        for (const k of [beside?.left, beside?.right]) if (k) collect(k);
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
  color: string;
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
 * colours is drawn black; otherwise it takes its arrows' colour. A stretch
 * inside one of `recolour` takes that colour instead. A shared stretch is
 * dashed or thick only when every arrow on it is. Each line stops where the
 * end (`heads`) at its tip starts.
 */
export function unionSegments(paths: Path[], recolour: Recolour[] = [], heads: ArrowHead[] = []): LineSeg[] {
  interface Iv {
    a: number;
    b: number;
    color: string;
    style: string;
  }
  const vert = new Map<string, { at: number; ivs: Iv[] }>();
  const horiz = new Map<string, { at: number; ivs: Iv[] }>();
  const push = (map: typeof vert, at: number, a: number, b: number, color: string, style: string) => {
    if (Math.abs(b - a) < 0.01) return;
    const key = at.toFixed(2);
    const e = map.get(key) ?? { at, ivs: [] };
    e.ivs.push({ a: Math.min(a, b), b: Math.max(a, b), color, style });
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
      if (Math.abs(p.x - q.x) < 0.01) push(vert, p.x, p.y, q.y, path.color, style);
      else if (Math.abs(p.y - q.y) < 0.01) push(horiz, p.y, p.x, q.x, path.color, style);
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
        const colors = new Set(here.map((iv) => iv.color));
        if (colors.size === 0) {
          flush();
          continue;
        }
        const color =
          own.find((o) => o.a <= u + 0.01 && o.b >= v - 0.01)?.color ?? (colors.size === 1 ? [...colors][0] : ARROW_COLORS.default);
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
 * when every arrow there inhibits, otherwise an arrowhead. Arrows of
 * different colours meeting at one tip share a black head, unless the tip
 * ends a recoloured stretch, which sets the colour and the end.
 */
export function headsOf(paths: Path[], recolour: Recolour[] = []): ArrowHead[] {
  const map = new Map<string, { x: number; y: number; dir: HeadDir; kinds: Set<ArrowKind>; colors: Set<string>; widths: number[] }>();
  for (const p of paths) {
    const tip = p.points[p.points.length - 1];
    const prev = p.points[p.points.length - 2];
    const dir: HeadDir =
      Math.abs(tip.x - prev.x) < 0.01 ? (tip.y > prev.y ? 'down' : 'up') : tip.x > prev.x ? 'right' : 'left';
    const key = `${tip.x.toFixed(1)}|${tip.y.toFixed(1)}|${dir}`;
    const e = map.get(key) ?? { x: tip.x, y: tip.y, dir, kinds: new Set<ArrowKind>(), colors: new Set<string>(), widths: [] };
    e.kinds.add(p.kind);
    e.colors.add(p.color);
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
      color: re?.color ?? (e.colors.size === 1 ? [...e.colors][0] : ARROW_COLORS.default),
      shape: kind === 'negative' ? 'bar' : 'arrow',
      width,
    };
  });
}

/* ---------- arrows from a flow chart beside an arrow into the main chart ---------- */

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where a link can end: its tip, and the way its last run heads. */
interface Port extends Pt {
  dir: HeadDir;
}

type Run2 = readonly [Pt, Pt];

const runsOf = (pts: Pt[]): Run2[] => pts.slice(1).map((q, i) => [pts[i], q] as const);

/** Length two runs lie on top of each other or close beside each other, or -1 when they cross each other. */
function meeting([p, q]: Run2, [r, s]: Run2): number {
  const near = 5;
  const vert = (u: Pt, v: Pt) => Math.abs(u.x - v.x) < 0.01;
  const [v1, v2] = [vert(p, q), vert(r, s)];
  if (v1 && v2) return Math.abs(p.x - r.x) < near ? Math.min(Math.max(p.y, q.y), Math.max(r.y, s.y)) - Math.max(Math.min(p.y, q.y), Math.min(r.y, s.y)) : 0;
  if (!v1 && !v2) return Math.abs(p.y - r.y) < near ? Math.min(Math.max(p.x, q.x), Math.max(r.x, s.x)) - Math.max(Math.min(p.x, q.x), Math.min(r.x, s.x)) : 0;
  const [a, b] = v1 ? [[p, q], [r, s]] : [[r, s], [p, q]];
  const x = a[0].x;
  const y = b[0].y;
  const inside = (u: number, lo: number, hi: number) => u > Math.min(lo, hi) + 0.01 && u < Math.max(lo, hi) - 0.01;
  return inside(x, b[0].x, b[1].x) && inside(y, a[0].y, a[1].y) ? -1 : 0;
}

/**
 * Places on a box's edges for a link to end, apart from where lines meet the
 * box (`ends`). On an edge no line points into yet (`tips` are where lines
 * point in), only its middle: a line alone in pointing into an edge comes
 * into its middle. Those, or anywhere free if no edge offers a place that
 * way; and anywhere free.
 */
function boxPorts(b: LaidBox, ends: Pt[], tips: Pt[]): { middles: Port[]; all: Port[] } {
  const h = b.style.strokeWidth / 2;
  const edges: { dir: Port['dir']; at: (f: number) => Pt; fs: number[] }[] = [
    { dir: 'down', at: (f) => ({ x: b.x + b.width * f, y: b.y - h }), fs: [0.5, 0.3, 0.7, 0.15, 0.85] },
    { dir: 'up', at: (f) => ({ x: b.x + b.width * f, y: b.y + b.height + h }), fs: [0.5, 0.3, 0.7, 0.15, 0.85] },
    { dir: 'right', at: (f) => ({ x: b.x - h, y: b.y + b.height * f }), fs: [0.5, 0.3, 0.7] },
    { dir: 'left', at: (f) => ({ x: b.x + b.width + h, y: b.y + b.height * f }), fs: [0.5, 0.3, 0.7] },
  ];
  const free = (p: Pt) => ends.every((e) => Math.hypot(e.x - p.x, e.y - p.y) >= M.portGap);
  /** On the edge's line, between its corners. */
  const onEdge = (p: Pt, a: Pt, z: Pt) =>
    Math.abs(a.x - z.x) < 1e-6
      ? Math.abs(p.x - a.x) < 1e-6 && p.y > Math.min(a.y, z.y) - 1e-6 && p.y < Math.max(a.y, z.y) + 1e-6
      : Math.abs(p.y - a.y) < 1e-6 && p.x > Math.min(a.x, z.x) - 1e-6 && p.x < Math.max(a.x, z.x) + 1e-6;
  const all: Port[] = [];
  const out: Port[] = [];
  for (const e of edges) {
    const places = e.fs.map((f) => ({ ...e.at(f), dir: e.dir })).filter(free);
    all.push(...places);
    const pointedInto = tips.some((t) => onEdge(t, e.at(0), e.at(1)));
    out.push(...(pointedInto ? places : places.filter((p) => onEdge(p, e.at(0.5), e.at(0.5)))));
  }
  return { middles: out.length ? out : all, all };
}

/** Places along an arrow's line for a link to end just short of: away from its ends, its label and any joined stretch. */
function linePorts(a: LaidArrow, joins: LaidJoin[]): Port[] {
  const gap = (a.line?.width ?? LINE_WIDTH) / 2 + M.linkTip;
  const keep = M.arrowLen + 8;
  const out: Port[] = [];
  const onJoin = (x: number, y: number) =>
    joins.some((j) => Math.abs(j.points[0].x - x) < 0.01 && y >= Math.min(j.points[0].y, j.points[1].y) - 6 && y <= Math.max(j.points[0].y, j.points[1].y) + 6);
  for (const [p, q] of runsOf(a.points)) {
    const vertical = Math.abs(p.x - q.x) < 0.01;
    const [lo, hi] = vertical ? [Math.min(p.y, q.y) + keep, Math.max(p.y, q.y) - keep] : [Math.min(p.x, q.x) + keep, Math.max(p.x, q.x) - keep];
    if (hi <= lo) continue;
    // The label's stretch is left to the label.
    let free: [number, number][] = [[lo, hi]];
    const lb = a.label;
    if (vertical && lb && Math.abs(lb.lineX - p.x) < 0.01) {
      const [a0, a1] = [lb.y - 6, lb.y + lb.height + 6];
      free = free.flatMap(([u, v]) => [[u, Math.min(v, a0)], [Math.max(u, a1), v]] as [number, number][]).filter(([u, v]) => v - u >= 0);
    }
    for (const [u, v] of free) {
      const at = v - u > 40 ? [(u + v) / 2, u + (v - u) / 4, v - (v - u) / 4] : [(u + v) / 2];
      for (const t of at) {
        if (vertical) {
          if (onJoin(p.x, t)) continue;
          out.push({ x: p.x - gap, y: t, dir: 'right' }, { x: p.x + gap, y: t, dir: 'left' });
        } else out.push({ x: t, y: p.y - gap, dir: 'down' }, { x: t, y: p.y + gap, dir: 'up' });
      }
    }
  }
  return out;
}

/**
 * Right-angled ways from a box to a port, with up to four bends: straight,
 * one bend, or through channels near the port, just outside the box, or just
 * outside its frame, and through the channels `more` gives.
 */
function routesTo(s: LaidBox, frame: Rect, port: Port, more: { xs: number[]; ys: number[] } = { xs: [], ys: [] }): Pt[][] {
  const h = s.style.strokeWidth / 2;
  const [L, R, T, B] = [s.x - h, s.x + s.width + h, s.y - h, s.y + s.height + h];
  const cx = s.cx;
  const cy = s.y + s.height / 2;
  const { x: px, y: py, dir } = port;
  // The last run is long enough for its arrowhead.
  const need = M.arrowLen + 6;
  const across = dir === 'left' || dir === 'right';
  const d = dir === 'right' || dir === 'down' ? 1 : -1;
  const xs = [L - 10, R + 10, frame.x - 10, frame.x + frame.width + 10, ...(across ? [px - d * (need + 6)] : []), ...more.xs];
  const ys = [T - 10, B + 10, frame.y - 10, frame.y + frame.height + 10, ...(across ? [] : [py - d * (need + 6)]), ...more.ys];
  const out: Pt[][] = [];
  /** Leaves the box by the side the first run heads to, and ends with a run long enough, the right way. */
  const ok = (pts: Pt[]) => {
    for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y) < 1) return false;
    const [a, b] = pts;
    const out1 = (Math.abs(a.x - R) < 0.01 && b.x > R) || (Math.abs(a.x - L) < 0.01 && b.x < L) || (Math.abs(a.y - B) < 0.01 && b.y > B) || (Math.abs(a.y - T) < 0.01 && b.y < T);
    const [y, z] = pts.slice(-2);
    const last = across ? Math.abs(y.y - z.y) < 0.01 && d * (z.x - y.x) >= need : Math.abs(y.x - z.x) < 0.01 && d * (z.y - y.y) >= need;
    return out1 && last;
  };
  const sideAt = (x: number) => (x > R ? R : L);
  const endAt = (y: number) => (y > B ? B : T);
  const add = (pts: Pt[]) => {
    if (ok(pts)) out.push(pts);
  };
  if (across) {
    // Straight, or down/up then across.
    if (py > s.y + 6 && py < s.y + s.height - 6) add([{ x: px > cx ? R : L, y: py }, { x: px, y: py }]);
    if (py > B || py < T) add([{ x: cx, y: endAt(py) }, { x: cx, y: py }, { x: px, y: py }]);
    for (const xm of xs) {
      add([{ x: sideAt(xm), y: cy }, { x: xm, y: cy }, { x: xm, y: py }, { x: px, y: py }]);
      for (const ym of ys) add([{ x: cx, y: endAt(ym) }, { x: cx, y: ym }, { x: xm, y: ym }, { x: xm, y: py }, { x: px, y: py }]);
    }
  } else {
    // Straight, or across then down/up.
    if (px > s.x + 6 && px < s.x + s.width - 6) add([{ x: px, y: py > cy ? B : T }, { x: px, y: py }]);
    if (px > R || px < L) add([{ x: sideAt(px), y: cy }, { x: px, y: cy }, { x: px, y: py }]);
    for (const ym of ys) {
      add([{ x: cx, y: endAt(ym) }, { x: cx, y: ym }, { x: px, y: ym }, { x: px, y: py }]);
      for (const xm of xs) add([{ x: sideAt(xm), y: cy }, { x: xm, y: cy }, { x: xm, y: ym }, { x: px, y: ym }, { x: px, y: py }]);
    }
  }
  return out;
}

/** What lies on one line through the chart: stretches through boxes and labels, stretches of lines along it, and where lines cross it. */
interface Track {
  block: [number, number][];
  along: [number, number][];
  cross: number[];
}

/**
 * How bad a route is: boxes and labels it runs through, lines it runs along
 * or crosses, then its length and bends. What lies on each line a route can
 * take is found once, so a route costs only what is on its own runs.
 * Counting stops once it reaches `limit`: the route is no better than one
 * already found.
 */
function routeCoster(blocks: { r: Rect; pad: number }[], lines: Run2[]): (pts: Pt[], limit: number) => number {
  const vert = (u: Pt, v: Pt) => Math.abs(u.x - v.x) < 0.01;
  const tracks = [new Map<number, Track>(), new Map<number, Track>()];
  /** The track of the vertical line at x = c, or the level line at y = c. */
  const track = (v: boolean, c: number): Track => {
    const known = tracks[v ? 0 : 1].get(c);
    if (known) return known;
    const t: Track = { block: [], along: [], cross: [] };
    for (const { r, pad } of blocks) {
      const [lo, hi, a, b] = v ? [r.x, r.x + r.width, r.y, r.y + r.height] : [r.y, r.y + r.height, r.x, r.x + r.width];
      if (c > lo + pad && c < hi - pad) t.block.push([a + pad, b - pad]);
    }
    for (const [p, q] of lines) {
      const lv = vert(p, q);
      // Along: the same way and within 5; across: the other way, over the track.
      const [at, a, b] = lv ? [p.x, p.y, q.y] : [p.y, p.x, q.x];
      const [o, m, n] = lv ? [p.y, p.x, q.x] : [p.x, p.y, q.y];
      if (lv === v) {
        if (Math.abs(at - c) < 5) t.along.push([Math.min(a, b), Math.max(a, b)]);
      } else if (c > Math.min(m, n) + 0.01 && c < Math.max(m, n) - 0.01) t.cross.push(o);
    }
    tracks[v ? 0 : 1].set(c, t);
    return t;
  };
  return (pts, limit) => {
    let cost = (pts.length - 2) * 2;
    for (let i = 1; i < pts.length; i++) {
      const [p, q] = [pts[i - 1], pts[i]];
      const v = vert(p, q);
      const t = track(v, v ? p.x : p.y);
      const [lo, hi] = v ? [Math.min(p.y, q.y), Math.max(p.y, q.y)] : [Math.min(p.x, q.x), Math.max(p.x, q.x)];
      cost += (hi - lo) / 100;
      for (const [a, b] of t.block) if (hi > a && lo < b) cost += 1000;
      for (const [a, b] of t.along) if (Math.min(hi, b) - Math.max(lo, a) > 0.5) cost += 500;
      for (const o of t.cross) if (o > lo + 0.01 && o < hi - 0.01) cost += 10;
      if (cost >= limit) return cost;
    }
    return cost;
  };
}

/** Channels a little to each side of some lines. */
function beside(runs: Run2[]): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [p, q] of runs) {
    if (Math.abs(p.x - q.x) < 0.01) xs.push(p.x - 8, p.x + 8);
    else if (Math.abs(p.y - q.y) < 0.01) ys.push(p.y - 8, p.y + 8);
  }
  return { xs, ys };
}

/**
 * Channels across the whole chart, for links the nearer channels cannot
 * take round a box or label: just outside everything, in the gaps between
 * rows, and in the gaps between boxes of a row.
 */
function chartChannels(boxes: LaidBox[], others: Rect[]): { xs: number[]; ys: number[] } {
  const all: Rect[] = [...boxes, ...others];
  if (!all.length) return { xs: [], ys: [] };
  const xs = [Math.min(...all.map((r) => r.x)) - 12, Math.max(...all.map((r) => r.x + r.width)) + 12];
  const ys = [Math.min(...all.map((r) => r.y)) - 12, Math.max(...all.map((r) => r.y + r.height)) + 12];
  const rows = new Map<number, LaidBox[]>();
  for (const b of boxes) if (b.labelFor === undefined && b.row >= 0) rows.set(b.row, [...(rows.get(b.row) ?? []), b]);
  const order = [...rows.keys()].sort((a, b) => a - b);
  for (let i = 0; i < order.length; i++) {
    const row = rows.get(order[i])!.sort((a, b) => a.x - b.x);
    for (let j = 1; j < row.length; j++) {
      const [l, r] = [row[j - 1].x + row[j - 1].width, row[j].x];
      if (r - l >= 8) xs.push((l + r) / 2);
    }
    if (i === 0) continue;
    const above = Math.max(...rows.get(order[i - 1])!.map((b) => b.y + b.height));
    const below = Math.min(...row.map((b) => b.y));
    if (below - above >= 8) ys.push((above + below) / 2);
  }
  const apart = (v: number[]) => v.sort((a, b) => a - b).filter((x, i, a) => i === 0 || x - a[i - 1] > 3);
  return { xs: apart(xs), ys: apart(ys) };
}

/**
 * The arrows from the boxes of flow charts beside arrows into boxes, or
 * arrows' lines, of the main chart: each the way that runs through the fewest
 * boxes and labels and along or across the fewest lines.
 */
function routeLinks(chart: Chart, sideCharts: LaidSideChart[], boxes: LaidBox[], arrows: LaidArrow[], joins: LaidJoin[], pointers: LaidPointer[]): LaidLink[] {
  const out: LaidLink[] = [];
  if (!sideCharts.length) return out;
  const byArrow = new Map(sideCharts.map((s) => [s.arrowId, s]));
  const boxById = new Map(boxes.map((b) => [b.id, b]));
  const arrowById = new Map(arrows.map((a) => [a.id, a]));
  const labels = [...arrows, ...joins].flatMap((a) => (a.label ? [a.label] : []));
  const lines = [...arrows, ...pointers, ...joins].flatMap((p) => runsOf(p.points));
  const ends = arrows.flatMap((a) => [a.points[0], a.points.at(-1)!]);
  /** Where lines point into boxes. */
  const tips = [...arrows.map((a) => a.points.at(-1)!), ...joins.map((j) => j.points[1])];
  let wide: { xs: number[]; ys: number[] } | undefined;
  for (const a of chart.arrows) {
    const sc = byArrow.get(a.id);
    const list: SideLink[] = a.sideChart?.links ?? [];
    if (!sc || !list.length) continue;
    const own = sc.layout;
    const ownLabels = [...own.arrows, ...own.joins].flatMap((x) => (x.label ? [x.label] : []));
    const f = sc.frame;
    const border = [
      { x: f.x, y: f.y },
      { x: f.x + f.width, y: f.y },
      { x: f.x + f.width, y: f.y + f.height },
      { x: f.x, y: f.y + f.height },
      { x: f.x, y: f.y },
    ];
    const ownLines = [...own.arrows, ...own.pointers, ...own.joins].flatMap((p) => runsOf(p.points)).concat(runsOf(border));
    for (const k of list) {
      const from = own.boxes.find((b) => b.id === k.from && b.labelFor === undefined);
      const target = k.toArrow ? arrowById.get(k.to) : boxById.get(k.to);
      if (!from || !target) continue;
      const blocks = [
        // Clear of boxes by a little more than a touch, but into the one it points at.
        ...boxes.map((r) => ({ r, pad: r === target ? 1 : -5 })),
        ...labels.map((r) => ({ r, pad: 0 })),
        ...sideCharts.filter((o) => o !== sc).map((o) => ({ r: o.frame, pad: 0 })),
        ...own.boxes.filter((b) => b !== from).map((r) => ({ r, pad: 1 })),
        ...ownLabels.map((r) => ({ r, pad: 0 })),
      ];
      const taken = [...lines, ...ownLines, ...out.flatMap((l) => runsOf(l.points))];
      const linked = out.flatMap((l) => [l.points[0], l.points.at(-1)!]);
      const places = k.toArrow
        ? { middles: linePorts(target as LaidArrow, joins), all: [] }
        : boxPorts(target as LaidBox, [...ends, ...linked], [...tips, ...out.map((l) => l.points.at(-1)!)]);
      const routeCost = routeCoster(blocks, taken);
      const route = (ports: Port[]) => {
        let best: { pts: Pt[]; cost: number } | undefined;
        const search = (more: { xs: number[]; ys: number[] }) => {
          for (const port of ports) {
            for (const pts of routesTo(from, sc.frame, port, more)) {
              const cost = routeCost(pts, best ? best.cost - 1e-9 : Infinity);
              if (!best || cost < best.cost - 1e-9) best = { pts, cost };
            }
          }
        };
        let more = { xs: [] as number[], ys: [] as number[] };
        search(more);
        if (best && best.cost >= 500) {
          // Along a line (of the chart, or a link already drawn): beside the lines it runs along.
          more = beside(taken.filter((l) => runsOf(best!.pts).some((run) => meeting(run, l) > 0.5)));
          search(more);
        }
        if (!best || best.cost >= 1000) {
          // Through a box or label: channels across the whole chart.
          wide ??= chartChannels(boxes, [...labels, ...sideCharts.map((o) => o.frame)]);
          search({ xs: [...more.xs, ...wide.xs], ys: [...more.ys, ...wide.ys] });
        }
        return best;
      };
      let best = route(places.middles);
      // Into the middle of an edge unless every way there runs through a box or label.
      if (places.all.length && (!best || best.cost >= 1000)) {
        const other = route(places.all);
        if (other && (!best || other.cost < best.cost - 1e-9)) best = other;
      }
      if (!best) continue;
      out.push({
        id: k.id,
        arrowId: a.id,
        from: k.from,
        to: k.to,
        ...(k.toArrow ? { toArrow: true as const } : {}),
        kind: k.kind,
        color: ARROW_COLORS[k.kind],
        points: best.pts,
      });
    }
  }
  return out;
}
