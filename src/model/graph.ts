import type { Arrow, Box, Chart, SideBox, SideChart, SideLink } from './types';

/** Lookup tables derived from a chart. Cheap to build; rebuild after every change. */
export interface ChartIndex {
  boxById: Map<string, Box>;
  rowOf: Map<string, number>;
  /** Position of the box within its row (0 = leftmost). */
  posOf: Map<string, number>;
  /**
   * Arrows from the row above, per box, in chart order. These are the arrows
   * between neighbouring rows, whichever way they point; they shape the layout.
   */
  incoming: Map<string, Arrow[]>;
  /** Arrows to the row below, per box, in chart order. */
  outgoing: Map<string, Arrow[]>;
  /**
   * Arrows that skip rows, either way (an upward one is a feedback loop),
   * and the upward one of two boxes joined both ways. They are drawn around
   * the outside of the chart.
   */
  loops: Arrow[];
  /**
   * Per box that sits beside another box of its row: the sideways arrow from
   * that box (its host). Such an arrow is in none of the lists above.
   */
  placedBy: Map<string, Arrow>;
}

/** The two boxes an arrow joins, higher first, whichever way it points. */
const pairKey = (a: Pick<Arrow, 'from' | 'to'>) => `${a.from}->${a.to}`;
/** An arrow's two boxes and its direction: two boxes have one arrow each way at most. */
export const arrowKey = (a: Pick<Arrow, 'from' | 'to' | 'up'>) => `${pairKey(a)}${a.up ? ':up' : ''}`;

export function indexChart(chart: Chart): ChartIndex {
  const boxById = new Map<string, Box>();
  const rowOf = new Map<string, number>();
  const posOf = new Map<string, number>();
  const incoming = new Map<string, Arrow[]>();
  const outgoing = new Map<string, Arrow[]>();
  chart.rows.forEach((row, r) => {
    row.boxes.forEach((box, i) => {
      boxById.set(box.id, box);
      rowOf.set(box.id, r);
      posOf.set(box.id, i);
      incoming.set(box.id, []);
      outgoing.set(box.id, []);
    });
  });
  const loops: Arrow[] = [];
  const placedBy = sidewaysArrows(chart.arrows, rowOf);
  const down = new Set(chart.arrows.filter((a) => !a.up).map(pairKey));
  for (const a of chart.arrows) {
    if (!boxById.has(a.from) || !boxById.has(a.to)) continue;
    const span = rowOf.get(a.to)! - rowOf.get(a.from)!;
    if (span < 1) continue;
    if (span > 1 || (a.up && down.has(pairKey(a)))) {
      loops.push(a);
      continue;
    }
    outgoing.get(a.from)!.push(a);
    incoming.get(a.to)!.push(a);
  }
  return { boxById, rowOf, posOf, incoming, outgoing, loops, placedBy };
}

/**
 * The sideways arrows that hold: both boxes in one row, one box on each side
 * of a host at most, each box beside one host only. A box beside its host has
 * the host on its other side, so a line of boxes only goes on outwards, and
 * never comes back to where it started. Of two that cannot both hold, the
 * first in the chart stays. Keyed by the box each one places.
 */
function sidewaysArrows(arrows: Arrow[], rowOf: Map<string, number>): Map<string, Arrow> {
  const placedBy = new Map<string, Arrow>();
  const taken = new Set<string>();
  for (const a of arrows) {
    if (!a.side || a.from === a.to) continue;
    const rf = rowOf.get(a.from);
    if (rf === undefined || rf !== rowOf.get(a.to)) continue;
    if (placedBy.has(a.to) || taken.has(`${a.from}|${a.side}`)) continue;
    placedBy.set(a.to, a);
    taken.add(`${a.from}|${a.side}`);
  }
  for (let again = true; again; ) {
    again = false;
    for (const a of [...placedBy.values()].reverse()) {
      const host = placedBy.get(a.from);
      let cur: string | undefined = a.from;
      for (let i = 0; cur && cur !== a.to && i <= placedBy.size; i++) cur = placedBy.get(cur)?.from;
      if ((host && host.side !== a.side) || cur === a.to) {
        placedBy.delete(a.to);
        again = true;
        break;
      }
    }
  }
  return placedBy;
}

/** Arrows pointing at one box that run together into the same edge of it. */
export interface Join {
  /** Top: arrows coming down into the box. Bottom: arrows coming up into it from the row below. */
  edge: 'top' | 'bottom';
  arrows: Arrow[];
}

/**
 * Where two or more arrows from neighbouring rows end at the same edge of a
 * box, the last stretch of line is shared: they are joined. Arrows coming
 * down into the top count first; otherwise upward arrows from the row below,
 * which join under the box. Arrows around the outside never join: they come
 * into a box on a line of their own. Hidden arrows are not drawn, so they
 * join nothing.
 */
export function joinOf(idx: ChartIndex, boxId: string): Join | null {
  return idx.boxById.get(boxId)?.joined ? meetingOf(idx, boxId) : null;
}

/**
 * The arrows pointing at one edge of a box that would join there, whether or
 * not the box keeps them apart: two or more into its top, or else into its bottom.
 */
export function meetingOf(idx: ChartIndex, boxId: string): Join | null {
  for (const edge of ['top', 'bottom'] as const) {
    const arrows = pointingInto(idx, boxId, edge);
    if (arrows.length >= 2) return { edge, arrows };
  }
  return null;
}

/** The drawn arrows from neighbouring rows pointing at one edge of a box: down into its top, or up into its bottom. */
export function pointingInto(idx: ChartIndex, boxId: string, edge: 'top' | 'bottom'): Arrow[] {
  if (edge === 'top') return (idx.incoming.get(boxId) ?? []).filter((a) => !a.up && !a.hidden);
  return (idx.outgoing.get(boxId) ?? []).filter((a) => a.up && !a.hidden);
}

/** The box at the other end of a joined arrow, seen from the box it points at. */
export const otherEnd = (a: Arrow, boxId: string) => (a.from === boxId ? a.to : a.from);

/**
 * Drops the joined-line label, the join and the gap of every box that two or
 * more arrows no longer point at. A box from a chart saved when arrows into
 * one box always joined, whose joined line has a label (and no gap: setting
 * arrows apart writes one down), stays joined.
 */
export function cleanJoins(chart: Chart): Chart {
  if (!chart.rows.some((r) => r.boxes.some((b) => b.join || b.joined || b.apart !== undefined))) return chart;
  const idx = indexChart(chart);
  const fix = (b: Box): Box => {
    if (!b.join && !b.joined && b.apart === undefined) return b;
    if (!meetingOf(idx, b.id)) {
      const { join: _gone, joined: _joined, apart: _apart, ...rest } = b;
      return rest;
    }
    return b.join && !b.joined && b.apart === undefined ? { ...b, joined: true } : b;
  };
  if (chart.rows.every((r) => r.boxes.every((b) => fix(b) === b))) return chart;
  return { ...chart, rows: chart.rows.map((row) => (row.boxes.some((b) => fix(b) !== b) ? { ...row, boxes: row.boxes.map(fix) } : row)) };
}

/** Parents of a box, ordered left to right as they sit in the row above. */
export function orderedParents(id: string, idx: ChartIndex): string[] {
  return (idx.incoming.get(id) ?? [])
    .map((a) => a.from)
    .sort((a, b) => idx.posOf.get(a)! - idx.posOf.get(b)!);
}

/** Children of a box, ordered left to right as they sit in the row below. */
export function orderedChildren(id: string, idx: ChartIndex): string[] {
  return (idx.outgoing.get(id) ?? [])
    .map((a) => a.to)
    .sort((a, b) => idx.posOf.get(a)! - idx.posOf.get(b)!);
}

/**
 * Every box with at least one parent gets one "primary" parent: the middle
 * one (left-middle for an even count). The primary parents turn the chart
 * into a forest, which is what the layout centres and mirrors.
 */
export function primaryParents(idx: ChartIndex): Map<string, string> {
  const result = new Map<string, string>();
  for (const id of idx.boxById.keys()) {
    // A box beside another is placed by that box, whatever arrows come down to it.
    if (idx.placedBy.has(id)) continue;
    const parents = orderedParents(id, idx);
    if (parents.length > 0) result.set(id, parents[Math.floor((parents.length - 1) / 2)]);
  }
  return result;
}

export interface Forest {
  primary: Map<string, string>;
  /** Tree children (via primary parent), left to right. */
  children: Map<string, string[]>;
  /** Tree roots, left to right. */
  roots: string[];
  /** The boxes sitting on the left and right of a box, in its row; they are no one's children and no roots. */
  beside: Map<string, { left?: string; right?: string }>;
}

/**
 * Builds the primary-parent forest. Row 0 boxes are roots in row order. A box
 * further down with no parent becomes its own root, placed right after the
 * tree of its left neighbour so it keeps its spot in the row.
 */
export function buildForest(chart: Chart, idx: ChartIndex): Forest {
  const primary = primaryParents(idx);
  const children = new Map<string, string[]>();
  for (const row of chart.rows) for (const b of row.boxes) children.set(b.id, []);
  for (const row of chart.rows) {
    for (const b of row.boxes) {
      const p = primary.get(b.id);
      if (p) children.get(p)!.push(b.id);
    }
  }

  const beside = new Map<string, { left?: string; right?: string }>();
  for (const [id, a] of idx.placedBy) beside.set(a.from, { ...beside.get(a.from), [a.side!]: id });

  const rootOf = (id: string): string => {
    let cur = id;
    for (let guard = 0; guard < 10000; guard++) {
      const p = primary.get(cur) ?? idx.placedBy.get(cur)?.from;
      if (!p) return cur;
      cur = p;
    }
    return cur;
  };

  const roots: string[] = [];
  /** Anchor of each parentless box below row 0, keyed with its row. */
  const anchorOf = new Map<string, string>();
  const START = '\u0000start';
  chart.rows.forEach((row, r) => {
    row.boxes.forEach((b, i) => {
      if (primary.has(b.id) || idx.placedBy.has(b.id)) return;
      if (r === 0) {
        roots.push(b.id);
        return;
      }
      const anchor = i > 0 ? rootOf(row.boxes[i - 1].id) : START;
      // Right after the anchor's tree, and after any box of this same row that
      // was already put there (so they keep their order). Parentless boxes of
      // earlier rows with the same anchor sit further right in this row.
      const key = `${r}|${anchor}`;
      let pos = anchor === START ? 0 : roots.indexOf(anchor) + 1;
      while (pos < roots.length && anchorOf.get(roots[pos]) === key) pos++;
      roots.splice(pos, 0, b.id);
      anchorOf.set(b.id, key);
    });
  });
  return { primary, children, roots, beside };
}

/**
 * Each label box's column, counted outward from its label (1 = next to it):
 * one beyond the box it points at, or further out where set.
 */
export function sideLevels(boxes: SideBox[]): Map<string, number> {
  const byId = new Map(boxes.map((b) => [b.id, b]));
  const level = new Map<string, number>();
  const of = (b: SideBox, depth = 0): number => {
    const known = level.get(b.id);
    if (known !== undefined) return known;
    const t = b.target ? byId.get(b.target) : undefined;
    const min = t && depth < boxes.length ? of(t, depth + 1) + 1 : 1;
    const v = Math.max(min, b.level ?? min);
    level.set(b.id, v);
    return v;
  };
  for (const b of boxes) of(b);
  return level;
}

/**
 * Label boxes keep to what still exists: a box whose arrow is gone goes; one
 * pointing at a missing box, at a box of another arrow, or round in a circle
 * points at the label instead.
 */
function cleanSideBoxes(sideBoxes: SideBox[], arrowIds: Set<string>): SideBox[] {
  let list = sideBoxes.filter((s) => arrowIds.has(s.arrowId));
  const byId = new Map(list.map((s) => [s.id, s]));
  const drop = new Set<string>();
  for (const s of list) {
    if (!s.target) continue;
    const t = byId.get(s.target);
    if (!t || t.arrowId !== s.arrowId) {
      drop.add(s.id);
      continue;
    }
    // Follow the chain; coming back to this box means a circle.
    let cur: SideBox | undefined = t;
    for (let i = 0; cur && i <= list.length; i++) {
      if (cur.id === s.id) {
        drop.add(s.id);
        break;
      }
      cur = cur.target && !drop.has(cur.id) ? byId.get(cur.target) : undefined;
    }
  }
  const badLevel = (s: SideBox) => s.level !== undefined && !(Number.isInteger(s.level) && s.level >= 1);
  if (drop.size || list.some(badLevel)) {
    list = list.map((s) => {
      if (!drop.has(s.id) && !badLevel(s)) return s;
      const { target: t, level: l, ...rest } = s;
      return { ...rest, ...(!drop.has(s.id) && t ? { target: t } : {}), ...(!badLevel(s) && l !== undefined ? { level: l } : {}) };
    });
  }
  return list.length === sideBoxes.length && list.every((s, i) => s === sideBoxes[i]) ? sideBoxes : list;
}

/**
 * Removes arrows that point at missing boxes, join two boxes of one row
 * without one sitting beside the other (see sidewaysArrows), run backwards
 * (`from` must be the higher box) or repeat another arrow (two boxes have one
 * arrow down and one up at most). A sideways arrow whose boxes are no longer
 * in one row becomes an ordinary arrow pointing the same way. Label boxes
 * whose arrow is gone go too (see cleanSideBoxes).
 */
export function cleanArrows(chart: Chart): Chart {
  const idx = indexChart(chart);
  const seen = new Set<string>();
  const arrows: Arrow[] = [];
  for (const a of chart.arrows) {
    const rf = idx.rowOf.get(a.from);
    const rt = idx.rowOf.get(a.to);
    if (rf === undefined || rt === undefined) continue;
    let next = a;
    if (rf === rt) {
      if (idx.placedBy.get(a.to) !== a) continue;
    } else if (a.side) {
      const { side: _side, up, ...rest } = a;
      next = rt > rf ? { ...rest, ...(up ? { up } : {}) } : { ...rest, from: a.to, to: a.from, ...(up ? {} : { up: true as const }) };
    } else if (rt < rf) continue;
    const key = arrowKey(next);
    if (seen.has(key)) continue;
    seen.add(key);
    arrows.push(next);
  }
  let next = arrows.length === chart.arrows.length && arrows.every((a, i) => a === chart.arrows[i]) ? chart : { ...chart, arrows };
  if (next.sideBoxes) {
    // A sideways arrow's label stands between its two boxes: it has no label boxes.
    const sideBoxes = cleanSideBoxes(next.sideBoxes, new Set(arrows.filter((a) => !a.side).map((a) => a.id)));
    if (sideBoxes !== next.sideBoxes) next = { ...next, sideBoxes };
  }
  return next;
}

/**
 * Puts the boxes of every row in the order the layout will draw them: grouped
 * under their (primary) parent, so arrows never cross. Order among siblings is
 * kept as the user set it. Running it twice changes nothing.
 */
export function normalize(input: Chart): Chart {
  let chart = input;
  if (chart.rows.some((r) => r.boxes.length === 0) && chart.rows.some((r) => r.boxes.length > 0)) {
    chart = { ...chart, rows: chart.rows.filter((r) => r.boxes.length > 0) };
  }
  chart = cleanSideCharts(cleanJoins(cleanArrows(chart)));
  // Primary parents depend on the order of the row above, so each pass can
  // settle one more row; repeat until nothing moves.
  for (let pass = 0; pass < chart.rows.length + 2; pass++) {
    const idx = indexChart(chart);
    const forest = buildForest(chart, idx);
    const order: string[][] = chart.rows.map(() => []);
    // A box, with the box on its left before it and the one on its right
    // after it, each with everything under it.
    const visit = (id: string) => {
      const b = forest.beside.get(id);
      if (b?.left) visit(b.left);
      order[idx.rowOf.get(id)!].push(id);
      for (const c of forest.children.get(id)!) visit(c);
      if (b?.right) visit(b.right);
    };
    for (const r of forest.roots) visit(r);

    let changed = false;
    const rows = chart.rows.map((row, r) => {
      const ids = order[r];
      if (ids.length !== row.boxes.length) return row; // defensive; should not happen
      if (ids.every((id, i) => row.boxes[i].id === id)) return row;
      changed = true;
      return { ...row, boxes: ids.map((id) => idx.boxById.get(id)!) };
    });
    if (!changed) break;
    chart = { ...chart, rows };
  }
  return chart;
}

/**
 * Tidies every arrow's flow chart: its rows and arrows like any chart's, no
 * links to what is gone, and none at all where it has no boxes (or its arrow
 * runs sideways, where the label stands between two boxes). Gives back the
 * same chart when nothing changes.
 */
export function cleanSideCharts(chart: Chart): Chart {
  if (!chart.arrows.some((a) => a.sideChart)) return chart;
  const idx = indexChart(chart);
  const arrowIds = new Set(chart.arrows.map((a) => a.id));
  let changed = false;
  const arrows = chart.arrows.map((a): Arrow => {
    const sc = a.sideChart;
    if (!sc) return a;
    const next = cleanOne(a, sc, (l) => (l.toArrow ? arrowIds.has(l.to) : idx.rowOf.has(l.to)), chart);
    if (next === sc) return a;
    changed = true;
    const { sideChart: _old, ...rest } = a;
    return next ? { ...rest, sideChart: next } : rest;
  });
  return changed ? { ...chart, arrows } : chart;
}

function cleanOne(a: Arrow, sc: SideChart, reaches: (l: SideLink) => boolean, chart: Chart): SideChart | undefined {
  if (a.side || !sc.rows.some((r) => r.boxes.length)) return undefined;
  // Its arrows have no flow charts of their own.
  const own = sc.arrows.some((x) => x.sideChart) ? sc.arrows.map(({ sideChart: _nested, ...x }) => x) : sc.arrows;
  const view: Chart = { version: 1, name: '', rows: sc.rows, arrows: own, settings: chart.settings, ...(sc.sideBoxes ? { sideBoxes: sc.sideBoxes } : {}) };
  const n = normalize(view);
  const boxes = new Set(n.rows.flatMap((r) => r.boxes.map((b) => b.id)));
  const links = (sc.links ?? []).filter((l) => boxes.has(l.from) && reaches(l));
  const same = n.rows === sc.rows && n.arrows === sc.arrows && n.sideBoxes === sc.sideBoxes && links.length === (sc.links ?? []).length;
  if (same) return sc;
  return {
    rows: n.rows,
    arrows: n.arrows,
    ...(n.sideBoxes?.length ? { sideBoxes: n.sideBoxes } : {}),
    ...(links.length ? { links } : {}),
  };
}
