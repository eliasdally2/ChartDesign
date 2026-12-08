/**
 * The chart as a multi-level list, and the list's actions as chart changes.
 *
 * An item is a box. It sits one level under the box it hangs from: the box in
 * the row above whose arrow to it came first. That arrow is the item's own
 * arrow. Every other arrow is a link, listed under the box it starts at. A box
 * with no arrow from the row above sits at the level of its row, after the
 * boxes before it, so the list always reads like the chart: one level, one row.
 *
 * The one exception is a box beside another: it is in the row of its host, and
 * is listed under it, before the boxes that hang from the host. Its own arrow
 * is the sideways one between the two.
 */
import { buildForest, indexChart, normalize, type ChartIndex } from './graph';
import { keepRemoved } from './kept';
import { boxKey, parseNL, readModifier } from './nl';
import { addArrow, addChildBox, addUpArrow, moveBox, nextId, removeBox, updateArrow, updateBoxText } from './ops';
import type { Arrow, ArrowKind, Box, Chart, LineStyle, Row } from './types';

export type Side = 'left' | 'right';

export interface OutlineLink {
  arrow: Arrow;
  /** The box the arrow points at. */
  other: Box;
  /** Whether that box is in a higher or a lower row. */
  dir: 'up' | 'down';
}

export interface OutlineItem {
  box: Box;
  /** Level in the list, 0 at the top. */
  depth: number;
  /** Row in the chart. */
  row: number;
  /** The item it sits under: the box it hangs from, or with no arrow the nearest item one level up. */
  parent?: string;
  /** Its own arrow, between it and the box it hangs from or sits beside; may be hidden. */
  arrow?: Arrow;
  /** For a box beside another: the side of that box (`parent`) it is on. */
  side?: Side;
  /** The other arrows that start at this box. */
  links: OutlineLink[];
}

interface Ctx {
  chart: Chart;
  idx: ChartIndex;
  items: OutlineItem[];
  at: Map<string, number>;
  /** The items under each item: the boxes beside it, then the boxes that hang from it. */
  kids: Map<string, string[]>;
}

/** Whether an item hangs from the item it is listed under, in the row below it. */
const hangs = (c: Ctx, id: string) => !c.idx.placedBy.has(id);

function context(input: Chart): Ctx {
  const chart = normalize(input);
  const idx = indexChart(chart);
  const boxes = chart.rows.flatMap((r) => r.boxes);
  const forest = buildForest(chart, idx);
  // A box beside another belongs to it; any other hangs from the box whose arrow to it came first.
  const own = new Map<string, Arrow>(idx.placedBy);
  for (const a of chart.arrows) {
    if (!own.has(a.to) && idx.incoming.get(a.to)?.includes(a)) own.set(a.to, a);
  }
  const kids = new Map<string, string[]>(boxes.map((b) => [b.id, []]));
  for (const b of boxes) {
    const beside = forest.beside.get(b.id);
    for (const k of [beside?.left, beside?.right]) if (k) kids.get(b.id)!.push(k);
  }
  for (const b of boxes) {
    const a = own.get(b.id);
    if (a && !idx.placedBy.has(b.id)) kids.get(a.from)!.push(b.id);
  }
  const ownIds = new Set([...own.values()].map((a) => a.id));
  const linksOf = new Map<string, OutlineLink[]>();
  for (const a of chart.arrows) {
    if (ownIds.has(a.id) || !idx.boxById.has(a.from) || !idx.boxById.has(a.to)) continue;
    const [tail, head] = a.up ? [a.to, a.from] : [a.from, a.to];
    linksOf.set(tail, [...(linksOf.get(tail) ?? []), { arrow: a, other: idx.boxById.get(head)!, dir: a.up ? 'up' : 'down' }]);
  }
  const items: OutlineItem[] = [];
  const visit = (id: string, depth: number, parent: string | undefined) => {
    const side = idx.placedBy.get(id)?.side;
    items.push({ box: idx.boxById.get(id)!, depth, row: idx.rowOf.get(id)!, parent, arrow: own.get(id), ...(side ? { side } : {}), links: linksOf.get(id) ?? [] });
    for (const k of kids.get(id)!) visit(k, depth + 1, id);
  };
  // Boxes with no box to hang from, in the order the chart draws them; one
  // below the top row waits until a box of the row above it is listed, so it
  // has an item to sit under: the last one of that row (for a box beside
  // another, the box it is beside). It is listed after everything under that
  // item, so the list's levels never skip one.
  const root = (r: string) => {
    const row = idx.rowOf.get(r)!;
    let p = -1;
    for (let i = items.length - 1; i >= 0 && row > 0 && p < 0; i--) if (items[i].row === row - 1) p = i;
    while (p >= 0 && items[p].side) p = items.findIndex((it) => it.box.id === items[p].parent);
    if (p < 0) return visit(r, row, undefined);
    const under = items[p];
    let end = p + 1;
    while (end < items.length && items[end].depth > under.depth) end++;
    const after = items.splice(end);
    visit(r, under.depth + 1, under.box.id);
    items.push(...after);
  };
  const ready = (r: string) => idx.rowOf.get(r) === 0 || items.some((it) => it.row === idx.rowOf.get(r)! - 1);
  let waiting: string[] = [];
  for (const r of forest.roots) {
    if (!ready(r)) {
      waiting.push(r);
      continue;
    }
    root(r);
    for (let moved = true; moved; ) {
      moved = false;
      for (const w of waiting) {
        if (!ready(w)) continue;
        root(w);
        waiting = waiting.filter((x) => x !== w);
        moved = true;
        break;
      }
    }
  }
  waiting.forEach(root);
  return { chart, idx, items, at: new Map(items.map((it, i) => [it.box.id, i])), kids };
}

/** The chart as a list, top to bottom. */
export function outline(chart: Chart): OutlineItem[] {
  return context(chart).items;
}

/** The item before `i` at the same level, with nothing of a higher level between. */
function previousAtLevel(c: Ctx, i: number): OutlineItem | undefined {
  const d = c.items[i].depth;
  for (let j = i - 1; j >= 0; j--) {
    if (c.items[j].depth < d) return undefined;
    if (c.items[j].depth === d) return c.items[j];
  }
  return undefined;
}

/**
 * Moves a box, with everything under it, to `row`: right after `after` there,
 * right before `before`, or last. Its own arrow then comes down from `parent`
 * (a box that was beside another no longer is); with none it goes, and `link`
 * gives a box that had no arrow a new one. Other arrows keep pointing at the
 * same boxes the same way; one whose boxes end up in one row goes, unless it
 * holds one beside the other. With `side` the box goes right before (left) or
 * after (right) `parent` in its row, and its arrow keeps that side.
 */
function moveSubtree(
  c: Ctx,
  id: string,
  target: { parent?: string; row: number; after?: string; before?: string; link?: boolean; side?: Side },
): Chart {
  const { chart, idx } = c;
  const moved: string[] = [];
  const collect = (b: string) => {
    moved.push(b);
    for (const k of c.kids.get(b)!) collect(k);
  };
  collect(id);
  const set = new Set(moved);
  if (target.parent && set.has(target.parent)) return chart;
  const delta = target.row - idx.rowOf.get(id)!;
  const newRow = (b: string) => idx.rowOf.get(b)! + (set.has(b) ? delta : 0);
  if (moved.some((b) => newRow(b) < 0)) return chart;

  const count = Math.max(chart.rows.length, ...moved.map((b) => newRow(b) + 1));
  let scratch = chart;
  const rows: Row[] = [];
  for (let r = 0; r < count; r++) {
    const old = chart.rows[r];
    let rowId = old?.id;
    if (!rowId) {
      rowId = nextId(scratch, 'r');
      scratch = { ...scratch, rows: [...scratch.rows, { id: rowId, boxes: [] }] };
    }
    rows.push({ id: rowId, boxes: old ? old.boxes.filter((b) => !set.has(b.id)) : [] });
  }
  for (const row of chart.rows) for (const b of row.boxes) if (set.has(b.id) && b.id !== id) rows[newRow(b.id)].boxes.push(b);
  const list = rows[target.row].boxes;
  const k = list.findIndex((b) => b.id === (target.after ?? target.before));
  list.splice(k < 0 ? list.length : target.after ? k + 1 : k, 0, idx.boxById.get(id)!);
  // The boxes beside a moved box stay next to it, on their sides.
  for (const b of moved) {
    const side = b === id ? undefined : idx.placedBy.get(b);
    if (!side || !set.has(side.from)) continue;
    const row = rows[newRow(b)].boxes;
    const [box] = row.splice(row.findIndex((x) => x.id === b), 1);
    row.splice(row.findIndex((x) => x.id === side.from) + (side.side === 'right' ? 1 : 0), 0, box);
  }

  const own = c.items[c.at.get(id)!].arrow;
  const joined = (from: string, to: string, up: boolean) => chart.arrows.some((a) => a.id !== own?.id && a.from === from && a.to === to && !!a.up === up);
  const arrows: Arrow[] = [];
  for (const a of chart.arrows) {
    let next = a;
    if (a.id === own?.id) {
      if (!target.parent || joined(target.parent, id, !!a.up)) continue;
      const { side: _side, ...rest } = a;
      next = { ...rest, from: target.parent, ...(target.side ? { side: target.side } : {}) };
    }
    const rf = newRow(next.from);
    const rt = newRow(next.to);
    if (rf === rt) {
      if (next.side) arrows.push(next);
      continue;
    }
    if (rf > rt) {
      const { up, ...rest } = next;
      next = { ...rest, from: next.to, to: next.from, ...(up ? {} : { up: true as const }) };
    }
    arrows.push(next);
  }
  if (!own && target.link && target.parent && !joined(target.parent, id, false)) {
    const side = target.side ? { side: target.side } : {};
    arrows.push({ id: nextId(chart, 'e'), from: target.parent, to: id, kind: 'default', label: '', ...side });
  }
  // The labels of arrows it drops stay as terms.
  return keepRemoved(chart, normalize({ ...chart, rows, arrows }));
}

/* ---------- adding ---------- */

/** The first box that hangs from `id`, leaving out `but`. */
const firstUnder = (c: Ctx, id: string, but?: string) => c.kids.get(id)!.find((k) => k !== but && hangs(c, k));

/**
 * Adds an item right after `id`, at its level: an arrow from the same box, or
 * none at the top. After a box beside another, that is the first box under
 * the box it is beside.
 */
export function addItemAfter(input: Chart, id: string, text = ''): { chart: Chart; boxId: string } {
  const c = context(input);
  const it = c.items[c.at.get(id) ?? -1];
  if (!it) return { chart: input, boxId: '' };
  const { chart } = c;
  const box: Box = { id: nextId(chart, 'n'), text, style: {} };
  const r = it.side ? it.row + 1 : it.row;
  const before = it.side ? firstUnder(c, it.parent!) : undefined;
  const from = it.side ? it.parent : it.arrow?.from;
  const all = r < chart.rows.length ? chart.rows : [...chart.rows, { id: nextId(chart, 'r'), boxes: [] }];
  const rows = all.map((row, i) => {
    if (i !== r) return row;
    const boxes = [...row.boxes];
    const k = it.side ? boxes.findIndex((b) => b.id === before) : c.idx.posOf.get(id)! + 1;
    boxes.splice(k < 0 ? boxes.length : k, 0, box);
    return { ...row, boxes };
  });
  const arrows = from ? [...chart.arrows, { id: nextId(chart, 'e'), from, to: box.id, kind: 'default' as const, label: '' }] : chart.arrows;
  return { chart: normalize({ ...chart, rows, arrows }), boxId: box.id };
}

/** Adds an item under `parentId`, after the ones already there. */
export function addChildItem(input: Chart, parentId: string, text = ''): { chart: Chart; boxId: string } {
  return addChildBox(normalize(input), parentId, text);
}

/**
 * Whether a box can be added on that side of `id`, in its row: nothing is
 * beside it there yet, and it is not the side of the box it is itself beside.
 */
export function canAddBeside(input: Chart, id: string, side: Side): boolean {
  const c = context(input);
  const it = c.items[c.at.get(id) ?? -1];
  if (!it || (it.side && it.side !== side)) return false;
  return !c.kids.get(id)!.some((k) => c.idx.placedBy.get(k)?.side === side);
}

/** Adds a box beside `hostId`, in its row, with an arrow from the host to it. */
export function addBesideItem(input: Chart, hostId: string, side: Side, text = ''): { chart: Chart; boxId: string } {
  if (!canAddBeside(input, hostId, side)) return { chart: input, boxId: '' };
  const chart = normalize(input);
  const idx = indexChart(chart);
  const box: Box = { id: nextId(chart, 'n'), text, style: {} };
  const rows = chart.rows.map((row, r) => {
    if (r !== idx.rowOf.get(hostId)) return row;
    const boxes = [...row.boxes];
    boxes.splice(idx.posOf.get(hostId)! + (side === 'right' ? 1 : 0), 0, box);
    return { ...row, boxes };
  });
  const arrow: Arrow = { id: nextId(chart, 'e'), from: hostId, to: box.id, kind: 'default', label: '', side };
  return { chart: normalize({ ...chart, rows, arrows: [...chart.arrows, arrow] }), boxId: box.id };
}

/** Whether a box can go above `id`: any box but one beside another. */
export function canAddAbove(chart: Chart, id: string): boolean {
  const c = context(chart);
  const it = c.items[c.at.get(id) ?? -1];
  return !!it && !it.side;
}

/**
 * Adds a box above `id`, in its place, with an arrow down to it. The arrow
 * through the new box is `via`, else the box's own arrow from the box it hangs
 * from: it keeps its look and now ends at the new box. The box goes a row
 * down with everything under it, and so does any box an arrow from a box that
 * moved now needs lower, with the boxes beside it. No arrow is dropped.
 */
export function addAboveItem(input: Chart, id: string, text = '', via?: string): { chart: Chart; boxId: string } {
  const c = context(input);
  const it = c.items[c.at.get(id) ?? -1];
  if (!it || it.side) return { chart: input, boxId: '' };
  const { chart, idx } = c;
  const through = via ? chart.arrows.find((a) => a.id === via && a.to === id && !a.side) : hangs(c, id) ? it.arrow : undefined;
  if (via && !through) return { chart: input, boxId: '' };
  const box: Box = { id: nextId(chart, 'n'), text, style: {} };
  const arrows: Arrow[] = chart.arrows.map((a) => (a === through ? { ...a, to: box.id } : a));
  arrows.push({ id: nextId(chart, 'e'), from: box.id, to: id, kind: 'default', label: '' });

  const row = new Map(idx.rowOf).set(box.id, it.row);
  const collect = (b: string) => {
    row.set(b, idx.rowOf.get(b)! + 1);
    for (const k of c.kids.get(b)!) collect(k);
  };
  collect(id);
  // A box beside another stays in its row: the boxes of one line move together.
  const lineOf = (b: string) => {
    let h = b;
    while (idx.placedBy.has(h)) h = idx.placedBy.get(h)!.from;
    return h;
  };
  const lines = new Map<string, string[]>([[box.id, [box.id]]]);
  for (const b of idx.boxById.keys()) lines.set(lineOf(b), [...(lines.get(lineOf(b)) ?? []), b]);
  // Arrows went down the rows before, so no box goes more than one row down and this ends.
  for (let moved = true, pass = 0; moved; pass++) {
    if (pass > row.size) return { chart: input, boxId: '' };
    moved = false;
    for (const a of arrows) {
      const need = row.get(a.from)! + 1;
      if (a.side || row.get(a.to)! >= need) continue;
      for (const b of lines.get(lineOf(a.to))!) row.set(b, need);
      moved = true;
    }
  }

  const count = Math.max(...row.values()) + 1;
  let scratch = chart;
  const rows: Row[] = [];
  for (let r = 0; r < count; r++) {
    const old = chart.rows[r];
    let rowId = old?.id;
    if (!rowId) {
      rowId = nextId(scratch, 'r');
      scratch = { ...scratch, rows: [...scratch.rows, { id: rowId, boxes: [] }] };
    }
    const stayed = old ? old.boxes.flatMap((b) => (b.id === id ? (r === it.row ? [box] : []) : row.get(b.id) === r ? [b] : [])) : [];
    rows.push({ id: rowId, boxes: stayed });
  }
  rows[it.row + 1].boxes.push(idx.boxById.get(id)!);
  for (const old of chart.rows) for (const b of old.boxes) if (b.id !== id && row.get(b.id) !== idx.rowOf.get(b.id)) rows[row.get(b.id)!].boxes.push(b);
  return { chart: normalize({ ...chart, rows, arrows }), boxId: box.id };
}

/** Whether a box can go on an arrow: one that is drawn, points down and goes to the next row, to a box not beside another. */
export function canAddStep(chart: Chart, arrowId: string): boolean {
  const idx = indexChart(chart);
  const a = chart.arrows.find((x) => x.id === arrowId);
  if (!a || a.side || a.up || a.hidden || idx.placedBy.has(a.to)) return false;
  const rf = idx.rowOf.get(a.from);
  const rt = idx.rowOf.get(a.to);
  return rf !== undefined && rt === rf + 1;
}

/** Adds a box on an arrow: the arrow ends at it, and a new arrow goes on from it to the box the arrow went to. */
export function addStepOnArrow(input: Chart, arrowId: string, text = ''): { chart: Chart; boxId: string } {
  if (!canAddStep(input, arrowId)) return { chart: input, boxId: '' };
  return addAboveItem(input, input.arrows.find((a) => a.id === arrowId)!.to, text, arrowId);
}

/** Moves a box, with everything under it, under `parentId`, with its arrow from it. */
export function moveUnder(input: Chart, id: string, parentId: string): Chart {
  const c = context(input);
  const row = c.idx.rowOf.get(parentId);
  if (row === undefined || !c.at.has(id) || id === parentId) return input;
  return moveSubtree(c, id, { parent: parentId, row: row + 1, link: true });
}

/* ---------- levels ---------- */

export function canIndent(chart: Chart, id: string): boolean {
  const c = context(chart);
  const i = c.at.get(id);
  return i !== undefined && !!previousAtLevel(c, i);
}

/** One level down: the item hangs under the item before it at its level, one row lower, with everything under it. */
export function indentItem(input: Chart, id: string): Chart {
  const c = context(input);
  const i = c.at.get(id);
  const prev = i === undefined ? undefined : previousAtLevel(c, i);
  if (!prev) return input;
  return moveSubtree(c, id, { parent: prev.box.id, row: prev.row + 1, link: true });
}

export function canOutdent(chart: Chart, id: string): boolean {
  const c = context(chart);
  const it = c.items[c.at.get(id) ?? -1];
  return !!it?.parent;
}

/**
 * One level up: the item comes right after the item it sat under, one row
 * higher, with everything under it. A box beside another stays in its row and
 * is no longer beside it. A box under a box that is beside another goes under
 * the box that one is beside, in the row it is in.
 */
export function outdentItem(input: Chart, id: string): Chart {
  const c = context(input);
  const it = c.items[c.at.get(id) ?? -1];
  if (!it?.parent) return input;
  let p = c.items[c.at.get(it.parent)!];
  if (p.side && it.arrow) return moveSubtree(c, id, { parent: p.parent, row: p.row + 1, before: firstUnder(c, p.parent!, id) });
  // With no arrow there is nothing to hang it from: it goes up a row, past every box in that line.
  while (p.side) p = c.items[c.at.get(p.parent!)!];
  return moveSubtree(c, id, { parent: p.parent, row: p.row, after: p.box.id });
}

export type Place = 'under' | Side;

/**
 * Whether an item with a parent can be put under it (when it is beside it), or beside it on a side: there is room
 * there, the item is not on that side already, and its arrow has no note box or flow chart beside it.
 */
export function canPlaceItem(chart: Chart, id: string, place: Place): boolean {
  const c = context(chart);
  const it = c.items[c.at.get(id) ?? -1];
  if (!it?.parent) return false;
  if (place === 'under') return !!it.side;
  if (it.side === place || !canAddBeside(chart, it.parent, place)) return false;
  // A box on its other side would come between it and its parent.
  if (c.kids.get(id)!.some((k) => c.idx.placedBy.get(k)?.side === (place === 'left' ? 'right' : 'left'))) return false;
  const a = it.arrow;
  return !a || (!a.sideChart && !(chart.sideBoxes ?? []).some((s) => s.arrowId === a.id));
}

/** Puts an item, with everything under it, under its parent or in its row beside it. */
export function placeItem(input: Chart, id: string, place: Place): Chart {
  if (!canPlaceItem(input, id, place)) return input;
  const c = context(input);
  const parent = c.items[c.at.get(id)!].parent!;
  const row = c.idx.rowOf.get(parent)!;
  if (place === 'under') return moveSubtree(c, id, { parent, row: row + 1, before: firstUnder(c, parent, id), link: true });
  return moveSubtree(c, id, { parent, row, ...(place === 'left' ? { before: parent } : { after: parent }), link: true, side: place });
}

/** Where a dragged item lands: after the item `after` in the list (none: first), at level `depth`. */
export interface DropSpot {
  after?: string;
  depth: number;
}

/**
 * Moves an item, with everything under it, to a place and level of the list
 * without it. It hangs from the nearest item above the place that is one level
 * up, one row lower, and takes the place among the boxes of that row; a box and
 * the boxes beside it are never split. Unchanged where that is no place.
 */
export function dropItem(input: Chart, id: string, spot: DropSpot): Chart {
  const c = context(input);
  const i = c.at.get(id);
  if (i === undefined || spot.depth < 0) return input;
  let end = i + 1;
  while (end < c.items.length && c.items[end].depth > c.items[i].depth) end++;
  const list = [...c.items.slice(0, i), ...c.items.slice(end)];
  const gap = spot.after === undefined ? 0 : list.findIndex((it) => it.box.id === spot.after) + 1;
  if (spot.after !== undefined && gap === 0) return input;
  let parent: OutlineItem | undefined;
  for (let j = gap - 1; j >= 0 && spot.depth > 0 && !parent; j--) if (list[j].depth === spot.depth - 1) parent = list[j];
  if (spot.depth > 0 && !parent) return input;
  const row = parent ? parent.row + 1 : 0;
  // The last box of that row before the gap, else the first one after it.
  const before = list.slice(0, gap).filter((it) => it.row === row);
  const later = list.slice(gap).find((it) => it.row === row);
  const anchor = before.length ? before[before.length - 1].box.id : later?.box.id;
  // Widen it to its line: the boxes of the row beside each other, without the boxes being moved.
  const moving = new Set(c.items.slice(i, end).map((it) => it.box.id));
  const boxes = (c.chart.rows[row]?.boxes ?? []).map((b) => b.id);
  const joined = (a: string, b: string) => c.idx.placedBy.get(a)?.from === b || c.idx.placedBy.get(b)?.from === a;
  let k = boxes.indexOf(anchor ?? '');
  const step = before.length ? 1 : -1;
  while (k >= 0 && boxes[k + step] !== undefined && !moving.has(boxes[k + step]) && joined(boxes[k], boxes[k + step])) k += step;
  const at = k < 0 ? undefined : boxes[k];
  return moveSubtree(c, id, { parent: parent?.box.id, row, ...(before.length ? { after: at } : { before: at }), link: true });
}

/** Moves an item before the previous item of its level (-1) or after the next (+1). */
export function moveItem(input: Chart, id: string, dir: -1 | 1): Chart {
  return moveBox(input, id, dir);
}

/**
 * Removes an item; the items under it move up to the box it hung from, in its
 * place. Under a box that was beside another, they go to that other box: the
 * boxes that hung from it now hang from that one, and a box beside it closes
 * up the line.
 */
export function removeItem(input: Chart, id: string): Chart {
  const c = context(input);
  const it = c.items[c.at.get(id) ?? -1];
  if (!it) return input;
  let chart = c.chart;
  if (it.side) {
    const host = it.parent!;
    const first = firstUnder(c, host);
    let last: string | undefined;
    for (const k of c.kids.get(id)!.filter((b) => hangs(c, b))) {
      chart = moveSubtree(context(chart), k, { parent: host, row: it.row + 1, ...(last ? { after: last } : { before: first }) });
      last = k;
    }
    const next = c.kids.get(id)!.find((b) => !hangs(c, b));
    const line = next && c.idx.placedBy.get(next)!.id;
    return removeBox({ ...chart, arrows: chart.arrows.map((a) => (a.id === line ? { ...a, from: host } : a)) }, id);
  }
  let after = id;
  for (const k of c.kids.get(id)!) {
    chart = moveSubtree(context(chart), k, { parent: it.arrow ? it.parent : undefined, row: it.row, after });
    after = k;
  }
  return removeBox(chart, id);
}

/** Removes an item and every item under it; their texts stay as terms. */
export function removeBranch(input: Chart, id: string): Chart {
  const c = context(input);
  if (!c.at.has(id)) return input;
  const all: string[] = [];
  const walk = (k: string) => {
    for (const kid of c.kids.get(k)!) walk(kid);
    all.push(k);
  };
  walk(id);
  return all.reduce((chart, k) => removeBox(chart, k), c.chart);
}

/**
 * Whether an item with a parent and no sub-items can give way to an arrow from its parent to another box: nothing
 * would go with its box but the arrow that hangs it (no other arrow, no note box or flow chart beside that arrow, and
 * no look of its own).
 */
function givesWay(c: Ctx, id: string): boolean {
  const it = c.items[c.at.get(id) ?? -1];
  if (!it?.parent || c.kids.get(id)!.length) return false;
  const own = it.arrow;
  if (c.chart.arrows.some((a) => a.id !== own?.id && (a.from === id || a.to === id))) return false;
  if (own && (own.sideChart || (c.chart.sideBoxes ?? []).some((s) => s.arrowId === own.id))) return false;
  return it.box.category === undefined && Object.values(it.box.style).every((v) => v === undefined);
}

/** Whether an item can give way to an arrow from its parent to any other box (see pointToBox). */
export function canGiveWay(chart: Chart, id: string): boolean {
  return givesWay(context(chart), id);
}

/** Whether an item can give way to an arrow from its parent to the box `otherId` (see pointToBox). */
export function canPointToBox(chart: Chart, id: string, otherId: string): boolean {
  const c = context(chart);
  const it = c.items[c.at.get(id) ?? -1];
  if (!it?.parent || !givesWay(c, id) || otherId === id || otherId === it.parent || !c.at.has(otherId)) return false;
  return canArrow(c.chart, it.parent, otherId).ok;
}

/** Removes an item and draws its arrow, look and all, from its parent to a box already in the chart; no text becomes a term. */
export function pointToBox(input: Chart, id: string, otherId: string): Chart {
  if (!canPointToBox(input, id, otherId)) return input;
  const c = context(input);
  const it = c.items[c.at.get(id)!];
  const parent = it.parent!;
  const own = it.arrow && !it.arrow.hidden ? it.arrow : undefined;
  const removed = removeBox(c.chart, id);
  const before = new Set(removed.arrows.map((a) => a.id));
  const linked = addLink(removed, parent, otherId);
  const made = linked.arrows.find((a) => !before.has(a.id));
  let chart = linked;
  if (made && own) {
    chart = updateArrow(linked, made.id, {
      kind: own.kind,
      label: own.label,
      ...(own.line ? { line: own.line } : {}),
      ...(own.color ? { color: own.color } : {}),
    });
  }
  const { textList, ...rest } = chart;
  return { ...rest, ...(input.textList !== undefined ? { textList: input.textList } : {}) } as Chart;
}

/* ---------- arrows ---------- */

export interface ArrowLook {
  /** Down from the box above, up to it, or no line (the box stays where it is). */
  dir?: 'down' | 'up' | 'none';
  kind?: ArrowKind;
  label?: string;
  line?: LineStyle;
  color?: string;
}

/**
 * Changes an item's own arrow. A box that has none gets one from the item it
 * sits under, unless the change is "no line".
 */
export function setOwnArrow(input: Chart, id: string, patch: ArrowLook): Chart {
  const c = context(input);
  const it = c.items[c.at.get(id) ?? -1];
  if (!it) return input;
  const { dir, ...look } = patch;
  let chart = c.chart;
  let arrowId = it.arrow?.id;
  if (!arrowId) {
    if (dir === 'none' || !it.parent) return input;
    const before = new Set(chart.arrows.map((a) => a.id));
    chart = dir === 'up' ? addUpArrow(chart, id, it.parent) : addArrow(chart, it.parent, id);
    arrowId = chart.arrows.find((a) => !before.has(a.id))?.id;
    if (!arrowId) return input;
  } else if (dir === 'none') {
    chart = updateArrow(chart, arrowId, { hidden: true });
  } else if (dir) {
    chart = updateArrow(updateArrow(chart, arrowId, { hidden: false }), arrowId, { up: dir === 'up' });
  }
  return Object.keys(look).length ? updateArrow(chart, arrowId, look) : chart;
}

/** Adds an arrow from one box to a box in another row: pointing up to a higher row, down to a lower one. */
export function addLink(input: Chart, fromId: string, toId: string): Chart {
  const idx = indexChart(input);
  const rf = idx.rowOf.get(fromId);
  const rt = idx.rowOf.get(toId);
  if (rf === undefined || rt === undefined || rf === rt) return input;
  return rt < rf ? addUpArrow(input, fromId, toId) : addArrow(input, fromId, toId);
}

/** Whether an arrow can go from `fromId` (where it starts as drawn) to `toId`: not within one row, and not twice the same way. */
export function canArrow(chart: Chart, fromId: string, toId: string): { ok: boolean; why?: 'same level' | 'already joined' } {
  const idx = indexChart(normalize(chart));
  const [rf, rt] = [idx.rowOf.get(fromId), idx.rowOf.get(toId)];
  if (rf === undefined || rt === undefined) return { ok: false };
  if (rf === rt) return { ok: false, why: 'same level' };
  const up = rt < rf;
  const [from, to] = up ? [toId, fromId] : [fromId, toId];
  if (chart.arrows.some((a) => a.from === from && a.to === to && !!a.up === up)) return { ok: false, why: 'already joined' };
  return { ok: true };
}

/** Every other box, in list order: `ok` where an arrow from `id` can go to it. */
export function linkTargets(chart: Chart, id: string): { box: Box; depth: number; ok: boolean; why?: string }[] {
  const c = context(chart);
  const me = c.items[c.at.get(id) ?? -1];
  if (!me) return [];
  return c.items.filter((it) => it.box.id !== id).map((it) => ({ box: it.box, depth: it.depth, ...canArrow(chart, id, it.box.id) }));
}

/** One arrow of a box, as drawn: `other` is the box at its other end. */
export interface BoxArrow {
  /** Absent for an item with a parent but no arrow to it. */
  arrow?: Arrow;
  other: Box;
  /** Its own arrow, the own arrow of one of its sub-items, or any other. */
  role: 'own' | 'kid' | 'extra';
  /** The box whose own arrow it is (for `own` and `kid`). */
  item?: string;
}

/** The arrows of a box by direction as drawn: those pointing away from it, and those pointing at it. */
export function boxArrows(chart: Chart, id: string): { out: BoxArrow[]; into: BoxArrow[] } {
  const c = context(chart);
  const out: BoxArrow[] = [];
  const into: BoxArrow[] = [];
  const me = c.items[c.at.get(id) ?? -1];
  if (!me) return { out, into };
  const tailOf = (a: Arrow) => (a.up ? a.to : a.from);
  const otherOf = (a: Arrow) => c.idx.boxById.get(a.from === id ? a.to : a.from)!;
  const put = (a: Arrow, role: BoxArrow['role'], item?: string) =>
    (tailOf(a) === id ? out : into).push({ arrow: a, other: otherOf(a), role, ...(item ? { item } : {}) });
  const shown = new Set<string>();
  const own = me.arrow;
  const kidArrows = (c.kids.get(id) ?? []).map((k) => ({ k, a: c.items[c.at.get(k)!].arrow })).filter((x): x is { k: string; a: Arrow } => !!x.a);
  for (const { a } of kidArrows) shown.add(a.id);
  if (own) shown.add(own.id);
  for (const { k, a } of kidArrows) if (tailOf(a) === id) put(a, 'kid', k);
  if (own) put(own, 'own', id);
  else if (me.parent) into.push({ other: c.idx.boxById.get(me.parent)!, role: 'own', item: id });
  for (const { k, a } of kidArrows) if (tailOf(a) !== id) put(a, 'kid', k);
  for (const a of c.chart.arrows) {
    if (shown.has(a.id) || (a.from !== id && a.to !== id) || !c.idx.boxById.has(a.from) || !c.idx.boxById.has(a.to)) continue;
    put(a, 'extra');
  }
  return { out, into };
}

/* ---------- typing ---------- */

/** What one typed item says: its text, and its arrow's type and label where it gives them. */
export interface TypedPart {
  text: string;
  kind?: ArrowKind;
  label?: string;
}

const RIGHT_ARROW = /\s*(?:-->|->|—>|–>|=>|→|⟶|➔|➜|➝|➞|⇒|⟹)\s*/;
const SIGN = /^([+⊕]|[-−–⊖])\s+(?=\S)/;
// A space must follow the brackets: "(R)-warfarin" and "(Pro)renin" are names.
const BRACKET = /^\(((?:[^()]|\([^()]*\))*)\)\s+(?=\S)/;

const segments = (raw: string) => raw.split(RIGHT_ARROW).map((s) => s.trim()).filter(Boolean);

function readPart(seg: string): TypedPart {
  const out: TypedPart = { text: seg };
  let text = seg;
  const sign = SIGN.exec(text);
  if (sign) {
    out.kind = /[+⊕]/.test(sign[1]) ? 'positive' : 'negative';
    text = text.slice(sign[0].length);
  }
  const br = BRACKET.exec(text);
  const inner = br?.[1].trim();
  if (br && inner) {
    const mod = readModifier(inner, false);
    if (mod?.kind && !out.kind) out.kind = mod.kind;
    const label = mod ? mod.label : inner;
    if (label) out.label = label;
    text = text.slice(br[0].length);
  }
  out.text = text.trim();
  return out;
}

/**
 * Reads what was typed into an item. "+ " or "- " at the start is the arrow's
 * type, brackets at the start its label ("(via ACTH) Cortisol") or type
 * ("(inhibit: feedback) CRH"), and each arrow starts an item under the one
 * before it ("Stress -> CRH -> Cortisol").
 */
export function readTyped(raw: string): TypedPart[] {
  const segs = segments(raw);
  if (!segs.length) return [{ text: raw.trim() }];
  return (segs.length > 1 && readWords(raw)) || segs.map(readPart);
}

/**
 * A typed line with arrows read as the Lines read it, so arrow words give the
 * next item its arrow ("a → inhibits → b", "a → leads to b"). The first
 * item's sign and brackets are read as before. Undefined when the Lines would
 * read it some other way, so the plain split stands.
 */
function readWords(raw: string): TypedPart[] | undefined {
  const pieces = raw.split(RIGHT_ARROW);
  if (pieces.some((p) => !p.trim())) return undefined;
  const first = readPart(pieces[0].trim());
  if (!first.text) return undefined;
  const line = first.text + raw.slice(pieces[0].length);
  const parsed = parseNL(line);
  if (parsed.length !== 1 || parsed[0].error) return undefined;
  const { boxes, edges } = parsed[0];
  if (boxes[0] !== first.text || edges.length !== boxes.length - 1 || edges.some((e, i) => e.tail !== boxes[i] || e.head !== boxes[i + 1])) return undefined;
  return [
    first,
    ...edges.map((e) => {
      const p = readPart(e.head);
      const kind = e.kind ?? p.kind;
      const label = e.label ?? p.label;
      return { text: p.text, ...(kind ? { kind } : {}), ...(label !== undefined ? { label } : {}) };
    }),
  ];
}

const said = (p: TypedPart) => p.kind !== undefined || p.label !== undefined;
const lookOf = (p: TypedPart): ArrowLook => ({ ...(p.kind ? { kind: p.kind } : {}), ...(p.label !== undefined ? { label: p.label } : {}) });

/**
 * Takes what was typed into an item into the chart: its text, its arrow's
 * type and label, and the items after an arrow under it. Returns the last
 * item it made. A top item has no arrow to set, so its text stays as typed.
 */
export function commitTyped(input: Chart, id: string, raw?: string): { chart: Chart; boxId: string } {
  const c = context(input);
  const it = c.items[c.at.get(id) ?? -1];
  if (!it) return { chart: input, boxId: id };
  const typed = raw ?? it.box.text;
  const [first, ...rest] = readTyped(typed);
  const head = said(first) && !it.parent ? { text: segments(typed)[0] } : first;
  if (!rest.length && !said(head) && head.text === it.box.text) return { chart: input, boxId: id };
  let chart = updateBoxText(c.chart, id, head.text);
  if (said(head)) chart = setOwnArrow(chart, id, { ...(it.arrow?.hidden ? { dir: it.arrow.up ? ('up' as const) : ('down' as const) } : {}), ...lookOf(head) });
  let boxId = id;
  for (const p of rest) {
    // A name of a box already there (not the item's own) links to it; a box in the same row cannot be linked to.
    const key = boxKey(p.text);
    const match = chart.rows.flatMap((r) => r.boxes).find((b) => b.id !== id && b.id !== boxId && boxKey(b.text) === key);
    const linked = match ? linkTo(chart, boxId, match.id, p) : undefined;
    if (linked) {
      chart = linked;
      boxId = match!.id;
      continue;
    }
    const res = addChildItem(chart, boxId, p.text);
    chart = res.chart;
    boxId = res.boxId;
    if (said(p)) chart = setOwnArrow(chart, boxId, lookOf(p));
  }
  return { chart, boxId };
}

/**
 * An arrow from `from` to `to` (up when `to` is higher), with the type and
 * label typed; an arrow already there takes them. Undefined in the same row.
 */
function linkTo(chart: Chart, from: string, to: string, p: TypedPart): Chart | undefined {
  const idx = indexChart(chart);
  const up = idx.rowOf.get(to)! < idx.rowOf.get(from)!;
  if (idx.rowOf.get(to) === idx.rowOf.get(from)) return undefined;
  const [a, b] = up ? [to, from] : [from, to];
  const find = (c: Chart) => c.arrows.find((x) => x.from === a && x.to === b && !!x.up === up && !x.side);
  const out = find(chart) ? chart : addLink(chart, from, to);
  const arrow = find(out);
  if (!arrow) return undefined;
  return said(p) ? updateArrow(out, arrow.id, lookOf(p)) : out;
}

/* ---------- text ---------- */

export interface TextItem {
  depth: number;
  text: string;
}

/**
 * The marks that start a list's line, by the level their kind stands for.
 * Word copies a list without its indents: the level is in the mark alone,
 * "•" then "o" then a square, or "1." then "a." then "i.", each with a tab
 * after it. A letter counts only before a tab, so "n. vagus" stays text.
 */
const MARKS: [RegExp, number][] = [
  [/^(?:[-*+•‣·–—\uF0B7]|\d{1,3}[.)])\s+/, 0],
  [/^(?:◦\s+|o\t)/, 1],
  [/^[▪§\uF0A7]\s+/, 2],
];
const LETTER = /^([a-z])[.)]\t/;
const ROMAN = /^(?:i{1,3}|iv|vi{0,3}|ix|x)[.)]\t/;

/**
 * Reads typed or pasted lines as a list: deeper indent is a level down;
 * bullets and numbers are dropped, and where their kind gives the level
 * (see MARKS) it counts like an indent. An item is never more than one
 * level deeper than the item before it.
 */
export function parseOutlineText(text: string): TextItem[] {
  const out: TextItem[] = [];
  const open: number[] = [];
  /** The last letter that numbered a line, so that "i." after "h." is a letter and not the Roman one. */
  let letter = '';
  for (const raw of text.split(/\r?\n/)) {
    const indent = /^[ \t]*/.exec(raw)![0];
    let rest = raw.slice(indent.length);
    let down = 0;
    const mark = MARKS.find(([re]) => re.test(rest));
    const abc = LETTER.exec(rest);
    const roman = ROMAN.exec(rest);
    if (mark) {
      rest = rest.replace(mark[0], '');
      down = mark[1];
      if (!down) letter = '';
    } else if (abc && !(roman && abc[1].charCodeAt(0) !== letter.charCodeAt(0) + 1)) {
      rest = rest.slice(abc[0].length);
      down = 1;
      letter = abc[1];
    } else if (roman) {
      rest = rest.slice(roman[0].length);
      down = 2;
    }
    const body = rest.trim();
    if (!body) continue;
    const width = [...indent].reduce((w, ch) => w + (ch === '\t' ? 4 : 1), 0) + 4 * down;
    while (open.length && width < open[open.length - 1]) open.pop();
    if (!open.length || width > open[open.length - 1]) open.push(width);
    out.push({ depth: open.length - 1, text: body });
  }
  return out;
}

/** A new chart from a list, keeping the name, look, terms and categories of `base`. */
export function chartFromOutline(items: TextItem[], base: Chart): Chart {
  if (!items.length) return base;
  const rows: Box[][] = [];
  const arrows: Arrow[] = [];
  const last: string[] = [];
  items.forEach((it, i) => {
    const d = Math.min(it.depth, last.length);
    const id = `n${i + 1}`;
    (rows[d] ??= []).push({ id, text: it.text, style: {} });
    last.length = d;
    if (d > 0) arrows.push({ id: `e${arrows.length + 1}`, from: last[d - 1], to: id, kind: 'default', label: '' });
    last[d] = id;
  });
  const { sideBoxes: _s, nl: _n, ...rest } = base;
  return normalize({ ...rest, rows: rows.map((boxes, r) => ({ id: `r${r + 1}`, boxes })), arrows });
}

/**
 * Adds a list after an item: its top lines at the item's level, the rest
 * under them. An empty item takes the first line itself. A line with arrows
 * is read as if typed into its item.
 */
export function pasteItems(input: Chart, id: string, items: TextItem[]): { chart: Chart; boxId: string } {
  let chart = normalize(input);
  const start = indexChart(chart).boxById.get(id);
  if (!start || !items.length) return { chart: input, boxId: id };
  const last: string[] = [];
  let boxId = id;
  items.forEach((it, i) => {
    const d = Math.min(it.depth, last.length);
    if (i === 0 && !start.text.trim()) {
      chart = updateBoxText(chart, id, it.text);
      boxId = id;
    } else {
      const res = d === 0 ? addItemAfter(chart, last[0] ?? id, it.text) : addChildItem(chart, last[d - 1], it.text);
      chart = res.chart;
      boxId = res.boxId;
    }
    // A line of connections ("Stress → CRH"): its items go under its first box, and the list goes on from that box.
    if (RIGHT_ARROW.test(it.text)) chart = commitTyped(chart, boxId, it.text).chart;
    last.length = d;
    last[d] = boxId;
  });
  return { chart, boxId };
}
