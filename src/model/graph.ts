import type { Arrow, Box, Chart, SideBox } from './types';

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
  return { boxById, rowOf, posOf, incoming, outgoing, loops };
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
  const top = (idx.incoming.get(boxId) ?? []).filter((a) => !a.up && !a.hidden);
  if (top.length >= 2) return { edge: 'top', arrows: top };
  const bottom = (idx.outgoing.get(boxId) ?? []).filter((a) => a.up && !a.hidden);
  if (bottom.length >= 2) return { edge: 'bottom', arrows: bottom };
  return null;
}

/** The box at the other end of a joined arrow, seen from the box it points at. */
export const otherEnd = (a: Arrow, boxId: string) => (a.from === boxId ? a.to : a.from);

/** Drops the joined-line label of every box whose arrows no longer join. */
export function cleanJoins(chart: Chart): Chart {
  if (!chart.rows.some((r) => r.boxes.some((b) => b.join))) return chart;
  const idx = indexChart(chart);
  const stale = (b: Box) => !!b.join && !joinOf(idx, b.id);
  if (!chart.rows.some((r) => r.boxes.some(stale))) return chart;
  return {
    ...chart,
    rows: chart.rows.map((row) =>
      row.boxes.some(stale)
        ? {
            ...row,
            boxes: row.boxes.map((b) => {
              if (!stale(b)) return b;
              const { join: _gone, ...rest } = b;
              return rest;
            }),
          }
        : row,
    ),
  };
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

  const rootOf = (id: string): string => {
    let cur = id;
    for (let guard = 0; guard < 10000; guard++) {
      const p = primary.get(cur);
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
      if (primary.has(b.id)) return;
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
  return { primary, children, roots };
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
 * Removes arrows that point at missing boxes, join two boxes of one row, run
 * backwards (`from` must be the higher box) or repeat another arrow (two
 * boxes have one arrow down and one up at most). Label
 * boxes whose arrow is gone go too (see cleanSideBoxes).
 */
export function cleanArrows(chart: Chart): Chart {
  const idx = indexChart(chart);
  const seen = new Set<string>();
  const arrows = chart.arrows.filter((a) => {
    const rf = idx.rowOf.get(a.from);
    const rt = idx.rowOf.get(a.to);
    if (rf === undefined || rt === undefined || rt <= rf) return false;
    const key = arrowKey(a);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  let next = arrows.length === chart.arrows.length ? chart : { ...chart, arrows };
  if (next.sideBoxes) {
    const sideBoxes = cleanSideBoxes(next.sideBoxes, new Set(arrows.map((a) => a.id)));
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
  chart = cleanJoins(cleanArrows(chart));
  // Primary parents depend on the order of the row above, so each pass can
  // settle one more row; repeat until nothing moves.
  for (let pass = 0; pass < chart.rows.length + 2; pass++) {
    const idx = indexChart(chart);
    const forest = buildForest(chart, idx);
    const order: string[][] = chart.rows.map(() => []);
    const visit = (id: string) => {
      order[idx.rowOf.get(id)!].push(id);
      for (const c of forest.children.get(id)!) visit(c);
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
