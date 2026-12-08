import { arrowKey, indexChart, joinOf, meetingOf, normalize, orderedParents, sideLevels } from './graph';
import { keepRemoved } from './kept';
import {
  APART_GAP,
  ARROW_COLORS,
  CATEGORY_COLORS,
  cleanColor,
  cleanLine,
  DEFAULT_SETTINGS,
  type Arrow,
  type ArrowKind,
  type Box,
  type BoxStyle,
  type Category,
  type Chart,
  type ChartSettings,
  type JoinLabel,
  type LineStyle,
  type Row,
  type SideBox,
} from './types';

/* ---------- ids ---------- */

export function nextId(chart: Chart, prefix: string): string {
  let max = 0;
  const scan = (id: string) => {
    if (id.startsWith(prefix)) {
      const n = Number(id.slice(prefix.length));
      if (Number.isInteger(n) && n > max) max = n;
    }
  };
  for (const row of chart.rows) {
    scan(row.id);
    for (const b of row.boxes) scan(b.id);
  }
  for (const a of chart.arrows) scan(a.id);
  for (const s of chart.sideBoxes ?? []) scan(s.id);
  return `${prefix}${max + 1}`;
}

/** A box in a row or a label box, by id. */
export function findBox(chart: Chart, id: string): Box | SideBox | undefined {
  for (const row of chart.rows) for (const b of row.boxes) if (b.id === id) return b;
  return chart.sideBoxes?.find((s) => s.id === id);
}

export function isSideBox(chart: Chart, id: string): boolean {
  return !!chart.sideBoxes?.some((s) => s.id === id);
}

/* ---------- construction ---------- */

const DEFAULT_CHART_NAME = 'Untitled flowchart';

/** Whether a chart's name is still the one every new chart starts with, in whatever capitals the chart is written in. */
export function isDefaultName(name: string): boolean {
  return name.trim().replace(/\s+/g, ' ').toLowerCase() === DEFAULT_CHART_NAME.toLowerCase();
}

export function emptyChart(name = DEFAULT_CHART_NAME): Chart {
  return {
    version: 1,
    name,
    rows: [{ id: 'r1', boxes: [{ id: 'n1', text: 'First box', style: {} }] }],
    arrows: [],
    settings: structuredClone(DEFAULT_SETTINGS),
  };
}

export function updateTextList(chart: Chart, textList: string): Chart {
  return { ...chart, textList };
}

/** The same plain data (keys in any order; a key set to undefined is no key). */
function samePlain(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = (o: object) => Object.keys(o).filter((k) => (o as Record<string, unknown>)[k] !== undefined);
  const ka = keys(a);
  const kb = keys(b);
  return ka.length === kb.length && ka.every((k) => samePlain((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * Nothing made yet: one box at most and no arrows, no text in a box, and none
 * of the notes, terms, typed list of terms, categories, kept texts, a name of
 * its own or settings changed. Such a chart can be put aside without an undo
 * step, and a saved one counts as none.
 */
export function isEmptyChart(c: Chart): boolean {
  const boxes = c.rows.flatMap((r) => r.boxes);
  return (
    boxes.length <= 1 &&
    !c.arrows.length &&
    boxes.every((b) => !b.text.trim()) &&
    !c.notes?.trim() &&
    !c.textList?.trim() &&
    !Object.keys(c.terms ?? {}).length &&
    !c.categories?.length &&
    !c.keepCase?.length &&
    (!c.name.trim() || isDefaultName(c.name)) &&
    samePlain(c.settings, DEFAULT_SETTINGS)
  );
}

export function sampleChart(): Chart {
  const box = (id: string, text: string, style: Partial<BoxStyle> = {}): Box => ({ id, text, style });
  const arrow = (id: string, from: string, to: string, kind: ArrowKind = 'default', label = ''): Arrow => ({
    id,
    from,
    to,
    kind,
    label,
  });
  return normalize({
    version: 1,
    name: 'Insulin response',
    rows: [
      { id: 'r1', boxes: [box('n1', 'High blood glucose', { bold: true })] },
      { id: 'r2', boxes: [box('n2', 'Pancreatic β-cells release insulin')] },
      {
        id: 'r3',
        boxes: [box('n3', 'Glucose uptake into muscle and fat'), box('n4', 'Hepatic glucose output')],
      },
      { id: 'r4', boxes: [box('n5', 'Blood glucose falls', { bold: true })] },
    ],
    arrows: [
      arrow('e1', 'n1', 'n2'),
      arrow('e2', 'n2', 'n3', 'positive', 'GLUT4 translocation'),
      arrow('e3', 'n2', 'n4', 'negative', 'gluconeogenesis'),
      arrow('e4', 'n3', 'n5'),
      arrow('e5', 'n4', 'n5'),
    ],
    settings: structuredClone(DEFAULT_SETTINGS),
  });
}

/* ---------- rows and boxes ---------- */

function newBox(chart: Chart, text = ''): Box {
  return { id: nextId(chart, 'n'), text, style: {} };
}

function withRows(chart: Chart, rows: Row[]): Chart {
  return { ...chart, rows };
}

/**
 * Picks who a newly added box in `rowIndex` should hang from: the parent of
 * the row's last box (so it becomes a sibling), else the only box above.
 */
function defaultParentFor(chart: Chart, rowIndex: number): string | undefined {
  if (rowIndex === 0) return undefined;
  const above = chart.rows[rowIndex - 1];
  const row = chart.rows[rowIndex];
  const idx = indexChart(chart);
  for (let i = row.boxes.length - 1; i >= 0; i--) {
    const parents = orderedParents(row.boxes[i].id, idx);
    if (parents.length > 0) return parents[parents.length - 1];
  }
  if (above && above.boxes.length === 1) return above.boxes[0].id;
  return undefined;
}

/** Adds a box at the end of a row; it gets a default arrow from a sensible parent. */
export function addBoxToRow(chart: Chart, rowIndex: number, text = ''): { chart: Chart; boxId: string } {
  const parent = defaultParentFor(chart, rowIndex);
  const box = newBox(chart, text);
  const rows = chart.rows.map((row, r) => (r === rowIndex ? { ...row, boxes: [...row.boxes, box] } : row));
  let next = withRows(chart, rows);
  if (parent) next = addArrowRaw(next, parent, box.id);
  return { chart: normalize(next), boxId: box.id };
}

/** Adds a new row at the bottom with one box, connected to the box above when there is only one. */
export function addRow(chart: Chart, text = ''): { chart: Chart; boxId: string } {
  const rowId = nextId(chart, 'r');
  const box = newBox(chart, text);
  const above = chart.rows[chart.rows.length - 1];
  let next = withRows(chart, [...chart.rows, { id: rowId, boxes: [box] }]);
  if (above && above.boxes.length === 1) next = addArrowRaw(next, above.boxes[0].id, box.id);
  return { chart: normalize(next), boxId: box.id };
}

/** Adds a box in the row below `parentId` (creating that row if needed) with an arrow from the parent. */
export function addChildBox(chart: Chart, parentId: string, text = ''): { chart: Chart; boxId: string } {
  const idx = indexChart(chart);
  const r = idx.rowOf.get(parentId);
  if (r === undefined) return { chart, boxId: '' };
  const box = newBox(chart, text);
  let rows: Row[];
  if (r + 1 >= chart.rows.length) {
    rows = [...chart.rows, { id: nextId(chart, 'r'), boxes: [box] }];
  } else {
    rows = chart.rows.map((row, i) => (i === r + 1 ? { ...row, boxes: [...row.boxes, box] } : row));
  }
  const next = addArrowRaw(withRows(chart, rows), parentId, box.id);
  return { chart: normalize(next), boxId: box.id };
}

/**
 * Arrows that keep the chart connected when a whole row disappears: every
 * parent of a removed box gets an arrow to each of that box's children,
 * keeping the lower arrow's type and label.
 */
function bridgeOver(chart: Chart, gone: Set<string>): Pick<Chart, 'arrows' | 'sideBoxes'> {
  const idx = indexChart(chart);
  const kept = chart.arrows.filter((a) => !gone.has(a.from) && !gone.has(a.to));
  const seen = new Set(kept.map(arrowKey));
  const bridges: Arrow[] = [];
  /** A label box follows its arrow onto the first bridge that replaces it. */
  const moved = new Map<string, string>();
  let next = chart;
  for (const id of gone) {
    const ins = idx.incoming.get(id)?.filter((a) => !gone.has(a.from)) ?? [];
    const outs = idx.outgoing.get(id)?.filter((a) => !gone.has(a.to)) ?? [];
    for (const i of ins) {
      for (const o of outs) {
        const key = arrowKey({ from: i.from, to: o.to, up: o.up });
        if (seen.has(key)) continue;
        seen.add(key);
        const arrow: Arrow = { id: nextId(next, 'e'), from: i.from, to: o.to, kind: o.kind, label: o.label };
        if (o.up) arrow.up = true;
        if (!moved.has(o.id)) moved.set(o.id, arrow.id);
        bridges.push(arrow);
        next = { ...next, arrows: [...next.arrows, arrow] };
      }
    }
  }
  const sideBoxes = chart.sideBoxes?.map((s) => (moved.has(s.arrowId) ? { ...s, arrowId: moved.get(s.arrowId)! } : s));
  return { arrows: [...kept, ...bridges], sideBoxes };
}

/**
 * Removes a box and its arrows. If that empties its row, the row goes too and
 * the boxes above and below are joined up. Its texts stay as terms.
 */
export function removeBox(chart: Chart, boxId: string): Chart {
  return keepRemoved(chart, dropBox(chart, boxId));
}

function dropBox(chart: Chart, boxId: string): Chart {
  if (isSideBox(chart, boxId)) {
    // Boxes pointing at it now point at what it pointed at.
    const gone = chart.sideBoxes!.find((s) => s.id === boxId)!;
    const sideBoxes = chart.sideBoxes!.filter((s) => s.id !== boxId).map((s) => {
      if (s.target !== boxId) return s;
      const { target: _t, ...rest } = s;
      return gone.target ? { ...rest, target: gone.target } : rest;
    });
    return { ...chart, sideBoxes };
  }
  const row = chart.rows.find((r) => r.boxes.some((b) => b.id === boxId));
  if (row && row.boxes.length === 1 && chart.rows.length > 1) return dropRow(chart, chart.rows.indexOf(row));
  let rows = chart.rows.map((r) => ({ ...r, boxes: r.boxes.filter((b) => b.id !== boxId) }));
  rows = rows.filter((r) => r.boxes.length > 0);
  if (rows.length === 0) rows = [{ id: chart.rows[0]?.id ?? 'r1', boxes: [newBox(chart)] }];
  const arrows = chart.arrows.filter((a) => a.from !== boxId && a.to !== boxId);
  return normalize({ ...chart, rows, arrows });
}

/** How the arrows into a box meet it: joined (with the joined line's label) or apart, at a gap. */
type Meeting = Pick<Box, 'join' | 'joined' | 'apart'>;
const hasMeeting = (b: Box) => !!b.join || !!b.joined || b.apart !== undefined;
const pickMeeting = (b: Meeting): Meeting => ({
  ...(b.join ? { join: b.join } : {}),
  ...(b.joined ? { joined: b.joined } : {}),
  ...(b.apart !== undefined ? { apart: b.apart } : {}),
});

/**
 * Removes a row; the rows above and below are joined up through it. A joined
 * line into a removed box that leads on to one box moves down to that box.
 * Its texts stay as terms.
 */
export function removeRow(chart: Chart, rowIndex: number): Chart {
  return keepRemoved(chart, dropRow(chart, rowIndex));
}

function dropRow(chart: Chart, rowIndex: number): Chart {
  const goneBoxes = chart.rows[rowIndex]?.boxes ?? [];
  const gone = new Set(goneBoxes.map((b) => b.id));
  let rows = chart.rows.filter((_, r) => r !== rowIndex);
  if (rows.length === 0) rows = [{ id: 'r1', boxes: [newBox({ ...chart, rows: [] })] }];
  const idx = indexChart(chart);
  const joins = new Map<string, Meeting>();
  for (const b of goneBoxes) {
    const outs = idx.outgoing.get(b.id)!.filter((a) => !a.up);
    if (hasMeeting(b) && outs.length === 1 && !hasMeeting(idx.boxById.get(outs[0].to)!)) joins.set(outs[0].to, pickMeeting(b));
  }
  if (joins.size) {
    rows = rows.map((row) =>
      row.boxes.some((b) => joins.has(b.id)) ? { ...row, boxes: row.boxes.map((b) => (joins.has(b.id) ? { ...b, ...joins.get(b.id)! } : b)) } : row,
    );
  }
  return normalize({ ...chart, rows, ...bridgeOver(chart, gone) });
}

/**
 * Inserts a row with one new box above `rowIndex`. Downward arrows that
 * crossed that gap now pass through the new box (A→B becomes A→new→B),
 * keeping their type, label and label box on the lower half. Where they
 * joined into a box, they now join into the new box, and the joined line's
 * label moves up with them. An upward arrow across the gap stays as it is and
 * becomes a loop. A new top row points at the old top boxes.
 */
export function insertRowAbove(chart: Chart, rowIndex: number): { chart: Chart; boxId: string } {
  const box = newBox(chart);
  const rows = [...chart.rows];
  rows.splice(rowIndex, 0, { id: nextId(chart, 'r'), boxes: [box] });
  let next: Chart = { ...chart, rows };
  if (rowIndex === 0) {
    for (const b of chart.rows[0]?.boxes ?? []) next = addArrowRaw(next, box.id, b.id);
  } else {
    const above = new Set(chart.rows[rowIndex - 1].boxes.map((b) => b.id));
    const below = new Set(chart.rows[rowIndex]?.boxes.map((b) => b.id) ?? []);
    const crossing = chart.arrows.filter((a) => above.has(a.from) && below.has(a.to) && !a.up);
    next = { ...next, arrows: chart.arrows.filter((a) => !crossing.includes(a)) };
    for (const a of crossing) next = addArrowRaw(next, a.from, box.id);
    const meeting = chart.rows[rowIndex].boxes.find((b) => hasMeeting(b) && crossing.filter((a) => a.to === b.id).length >= 2);
    if (meeting) {
      const { join, joined, apart, ...rest } = meeting;
      next = mapBox(mapBox(next, meeting.id, () => rest), box.id, (b) => ({ ...b, ...pickMeeting({ join, joined, apart }) }));
    }
    for (const a of crossing) {
      next = addArrowRaw(next, box.id, a.to, a.kind, a.label);
      const replaced = next.arrows.find((n) => n.from === box.id && n.to === a.to && !n.up)!;
      if (next.sideBoxes?.some((s) => s.arrowId === a.id)) {
        next = { ...next, sideBoxes: next.sideBoxes.map((s) => (s.arrowId === a.id ? { ...s, arrowId: replaced.id } : s)) };
      }
    }
  }
  return { chart: normalize(next), boxId: box.id };
}

export function updateBoxText(chart: Chart, boxId: string, text: string): Chart {
  return mapBox(chart, boxId, (b) => ({ ...b, text }));
}

export function updateBoxStyle(chart: Chart, boxId: string, patch: Partial<BoxStyle>): Chart {
  return mapBox(chart, boxId, (b) => ({ ...b, style: { ...b.style, ...patch } }));
}

export function resetBoxStyle(chart: Chart, boxId: string): Chart {
  return mapBox(chart, boxId, (b) => ({ ...b, style: {} }));
}

/** Makes `boxId`'s look the default for every box, clearing per-box overrides. */
export function applyStyleToAll(chart: Chart, boxId: string): Chart {
  const box = findBox(chart, boxId);
  if (!box) return chart;
  const boxStyle = { ...chart.settings.boxStyle, ...box.style };
  return {
    ...chart,
    settings: { ...chart.settings, boxStyle },
    rows: chart.rows.map((row) => ({ ...row, boxes: row.boxes.map((b) => ({ ...b, style: {} })) })),
    ...(chart.sideBoxes ? { sideBoxes: chart.sideBoxes.map((s) => ({ ...s, style: {} })) } : {}),
  };
}

export function updateSettings(chart: Chart, patch: Partial<ChartSettings>): Chart {
  return { ...chart, settings: { ...chart.settings, ...patch } };
}

export function updateDefaultBoxStyle(chart: Chart, patch: Partial<BoxStyle>): Chart {
  return { ...chart, settings: { ...chart.settings, boxStyle: { ...chart.settings.boxStyle, ...patch } } };
}

function mapBox(chart: Chart, boxId: string, fn: (b: Box) => Box): Chart {
  if (isSideBox(chart, boxId)) {
    // `fn` keeps what it does not change (the arrow and type included), and may drop a field.
    return { ...chart, sideBoxes: chart.sideBoxes!.map((s) => (s.id === boxId ? (fn(s) as SideBox) : s)) };
  }
  return {
    ...chart,
    rows: chart.rows.map((row) =>
      row.boxes.some((b) => b.id === boxId) ? { ...row, boxes: row.boxes.map((b) => (b.id === boxId ? fn(b) : b)) } : row,
    ),
  };
}

/**
 * Moves a box one step left (-1) or right (+1) within its row. Boxes stay
 * grouped under their parent, so a move that would break a group is a no-op.
 * A box beside another goes where that box goes: it does not move by itself,
 * and other boxes move past the two of them together.
 */
export function moveBox(chart: Chart, boxId: string, dir: -1 | 1): Chart {
  const idx = indexChart(chart);
  const r = idx.rowOf.get(boxId);
  const i = idx.posOf.get(boxId);
  if (r === undefined || i === undefined || idx.placedBy.has(boxId)) return chart;
  const row = chart.rows[r];
  let j = i + dir;
  while (j >= 0 && j < row.boxes.length && idx.placedBy.has(row.boxes[j].id)) j += dir;
  if (j < 0 || j >= row.boxes.length) return chart;
  const boxes = [...row.boxes];
  [boxes[i], boxes[j]] = [boxes[j], boxes[i]];
  const moved = normalize({ ...chart, rows: chart.rows.map((rw, k) => (k === r ? { ...rw, boxes } : rw)) });
  return sameOrder(moved, chart) ? chart : moved;
}

export function canMoveBox(chart: Chart, boxId: string, dir: -1 | 1): boolean {
  return moveBox(chart, boxId, dir) !== chart;
}

function sameOrder(a: Chart, b: Chart): boolean {
  return a.rows.every((row, r) => row.boxes.every((box, i) => b.rows[r]?.boxes[i]?.id === box.id));
}

/* ---------- arrows ---------- */

function addArrowRaw(chart: Chart, from: string, to: string, kind: ArrowKind = 'default', label = ''): Chart {
  if (chart.arrows.some((a) => a.from === from && a.to === to && !a.up)) return chart;
  const arrow: Arrow = { id: nextId(chart, 'e'), from, to, kind, label };
  return { ...chart, arrows: [...chart.arrows, arrow] };
}

/**
 * Adds an arrow down from `from` to `to`, which must be in a lower row. Past
 * the next row it is drawn around the outside of the chart.
 */
export function addArrow(chart: Chart, from: string, to: string, kind: ArrowKind = 'default', label = ''): Chart {
  const idx = indexChart(chart);
  const rf = idx.rowOf.get(from);
  const rt = idx.rowOf.get(to);
  if (rf === undefined || rt === undefined || rt <= rf) return chart;
  return normalize(addArrowRaw(chart, from, to, kind, label));
}

/**
 * Adds an arrow pointing up from `lowerId` to `upperId`, which may be any
 * number of rows higher. Where an arrow already points down between the two,
 * this one runs back around the outside.
 */
export function addUpArrow(chart: Chart, lowerId: string, upperId: string, kind: ArrowKind = 'default', label = ''): Chart {
  const idx = indexChart(chart);
  const rl = idx.rowOf.get(lowerId);
  const ru = idx.rowOf.get(upperId);
  if (rl === undefined || ru === undefined || ru >= rl) return chart;
  if (chart.arrows.some((a) => a.from === upperId && a.to === lowerId && a.up)) return chart;
  const arrow: Arrow = { id: nextId(chart, 'e'), from: upperId, to: lowerId, kind, label, up: true };
  return normalize({ ...chart, arrows: [...chart.arrows, arrow] });
}

/**
 * Changes an arrow. `from` picks another higher box; `up` turns it around.
 * A second arrow the same way between the same two boxes is refused. A colour
 * that is the type's own is not kept; `hidden` keeps the arrow but draws nothing.
 * A sideways arrow can be turned around, but keeps its two boxes.
 */
export function updateArrow(
  chart: Chart,
  arrowId: string,
  patch: Partial<Pick<Arrow, 'kind' | 'label' | 'from' | 'up' | 'line' | 'color'>> & { hidden?: boolean },
): Chart {
  const arrow = chart.arrows.find((a) => a.id === arrowId);
  if (!arrow) return chart;
  if ('line' in patch) {
    const line = cleanLine(patch.line);
    const { line: _drop, ...rest } = patch;
    const base = { ...chart, arrows: chart.arrows.map((a) => (a.id === arrowId ? withLine(a, line) : a)) };
    return Object.keys(rest).length ? updateArrow(base, arrowId, rest) : base;
  }
  if ('color' in patch && patch.color !== undefined && !cleanColor(patch.color)) return chart;
  const structural = patch.from !== undefined || patch.up !== undefined;
  if (structural) {
    const from = patch.from ?? arrow.from;
    const idx = indexChart(chart);
    const rf = idx.rowOf.get(from);
    const rt = idx.rowOf.get(arrow.to);
    if (idx.placedBy.get(arrow.to) === arrow ? patch.from !== undefined : rf === undefined || rt === undefined || rf >= rt) return chart;
    const up = !!(patch.up ?? arrow.up);
    if (chart.arrows.some((a) => a.id !== arrowId && a.from === from && a.to === arrow.to && !!a.up === up)) return chart;
  }
  const next = {
    ...chart,
    arrows: chart.arrows.map((a) => {
      if (a.id !== arrowId) return a;
      const { up: _up, color: _color, hidden: _hidden, ...rest } = { ...a, ...patch };
      const kind = rest.kind;
      const color = cleanColor('color' in patch ? patch.color : a.color);
      const hidden = 'hidden' in patch ? patch.hidden : a.hidden;
      return {
        ...rest,
        ...((patch.up ?? a.up) ? { up: true as const } : {}),
        ...(color && color !== ARROW_COLORS[kind] ? { color } : {}),
        ...(hidden ? { hidden: true as const } : {}),
      };
    }),
  };
  // Hiding or showing an arrow changes which arrows join.
  return structural || 'hidden' in patch ? normalize(next) : next;
}

/** Clears an arrow's label; its text stays as a term. */
export function clearLabel(chart: Chart, arrowId: string): Chart {
  return keepRemoved(chart, updateArrow(chart, arrowId, { label: '' }));
}

function withLine(a: Arrow, line: LineStyle | undefined): Arrow {
  const { line: _old, ...rest } = a;
  return line ? { ...rest, line } : rest;
}

/** Sets an arrow's type and line style together (a preset). */
export function applyArrowLook(chart: Chart, arrowId: string, kind: ArrowKind, line: LineStyle | undefined): Chart {
  return updateArrow(chart, arrowId, { kind, line });
}

/** Removes an arrow; its label and label boxes stay as terms. */
export function removeArrow(chart: Chart, arrowId: string): Chart {
  return keepRemoved(chart, normalize({ ...chart, arrows: chart.arrows.filter((a) => a.id !== arrowId) }));
}

/**
 * Boxes in every row above `boxId` with no arrow yet down to it (or, with
 * `up`, from it up to them), row by row.
 */
export function availableHigherBoxes(chart: Chart, boxId: string, up = false): { row: number; boxes: Box[] }[] {
  const idx = indexChart(chart);
  const r = idx.rowOf.get(boxId);
  if (!r) return [];
  const taken = new Set(chart.arrows.filter((a) => a.to === boxId && !!a.up === up).map((a) => a.from));
  const out: { row: number; boxes: Box[] }[] = [];
  for (let k = 0; k < r; k++) {
    const boxes = chart.rows[k].boxes.filter((b) => !taken.has(b.id));
    if (boxes.length) out.push({ row: k, boxes });
  }
  return out;
}

/* ---------- joined lines ---------- */

/**
 * Sets the label or type of the line where arrows into `boxId` join, creating
 * it if needed. Does nothing when no arrows join there.
 */
export function updateJoin(chart: Chart, boxId: string, patch: Partial<JoinLabel>): Chart {
  const box = findBox(chart, boxId);
  if (!box || isSideBox(chart, boxId) || !joinOf(indexChart(chart), boxId)) return chart;
  const join: JoinLabel = { label: '', kind: 'default', ...box.join, ...patch };
  return mapBox(chart, boxId, (b) => ({ ...b, join }));
}

/** Two or more arrows point at the box, so they can be joined or kept apart. */
const meets = (chart: Chart, boxId: string) => !!findBox(chart, boxId) && !isSideBox(chart, boxId) && !!meetingOf(indexChart(chart), boxId);

/**
 * Keeps the arrows pointing at `boxId` apart, `gap` pixels from each other
 * (whole, within APART_GAP). Does nothing unless two or more arrows point at the box.
 */
export function setApart(chart: Chart, boxId: string, gap: number): Chart {
  if (!meets(chart, boxId) || !Number.isFinite(gap)) return chart;
  const apart = Math.min(APART_GAP.max, Math.max(APART_GAP.min, Math.round(gap)));
  return mapBox(chart, boxId, (b) => {
    const { joined: _gone, ...rest } = b;
    return { ...rest, apart };
  });
}

/**
 * Joins the arrows pointing at `boxId` into one line, or sets them apart
 * again, at the gap they had (written down, so a joined-line label kept
 * meanwhile is not taken for one from an older chart). Does nothing unless
 * two or more arrows point at the box.
 */
export function setJoined(chart: Chart, boxId: string, joined: boolean): Chart {
  if (!meets(chart, boxId)) return chart;
  if (joined) return mapBox(chart, boxId, (b) => ({ ...b, joined: true }));
  return setApart(chart, boxId, findBox(chart, boxId)!.apart ?? APART_GAP.start);
}

/** Removes the joined line's label; it stays as a term. */
export function removeJoin(chart: Chart, boxId: string): Chart {
  return keepRemoved(
    chart,
    mapBox(chart, boxId, (b) => {
      const { join: _gone, ...rest } = b;
      return rest;
    }),
  );
}

/* ---------- label boxes ---------- */

/**
 * Adds a box beside an arrow's label, pointing at the label, or (with
 * `target`) at another label box of that arrow, one column further out.
 */
export function addSideBox(chart: Chart, arrowId: string, text = '', target?: string): { chart: Chart; boxId: string } {
  // Not for a sideways arrow: its label stands between its two boxes.
  if (!chart.arrows.some((a) => a.id === arrowId && !a.side)) return { chart, boxId: '' };
  if (target && !chart.sideBoxes?.some((s) => s.id === target && s.arrowId === arrowId)) return { chart, boxId: '' };
  const box: SideBox = { ...newBox(chart, text), arrowId, kind: 'default', ...(target ? { target } : {}) };
  const list = chart.sideBoxes ?? [];
  // Right after what it points at and the boxes already pointing there, so it is drawn below them.
  let at = list.length;
  if (target) {
    const inTree = new Set([target]);
    for (const s of list) if (s.target && inTree.has(s.target)) inTree.add(s.id);
    at = Math.max(...list.map((s, i) => (inTree.has(s.id) ? i + 1 : 0)));
  }
  return { chart: { ...chart, sideBoxes: [...list.slice(0, at), box, ...list.slice(at)] }, boxId: box.id };
}

/** The label boxes of an arrow as a tree from the label: each with its depth, column and the nearest column it may take. */
export function sideTree(chart: Chart, arrowId: string): { box: SideBox; depth: number; level: number; min: number }[] {
  const list = (chart.sideBoxes ?? []).filter((s) => s.arrowId === arrowId);
  const levels = sideLevels(list);
  const out: { box: SideBox; depth: number; level: number; min: number }[] = [];
  const walk = (target: string | undefined, depth: number) => {
    for (const s of list) {
      if ((s.target ?? undefined) !== target) continue;
      out.push({ box: s, depth, level: levels.get(s.id)!, min: target ? levels.get(target)! + 1 : 1 });
      walk(s.id, depth + 1);
    }
  };
  walk(undefined, 0);
  return out;
}

/**
 * Moves a label box `delta` columns further out (or nearer), with every box
 * pointing at it, directly or through others, so the chain keeps its shape.
 * Never nearer than one column beyond what it points at.
 */
export function shiftSideBoxLevel(chart: Chart, boxId: string, delta: number): Chart {
  const box = chart.sideBoxes?.find((s) => s.id === boxId);
  if (!box) return chart;
  const tree = sideTree(chart, box.arrowId);
  const me = tree.find((n) => n.box.id === boxId)!;
  const to = Math.max(me.min, me.level + delta);
  const d = to - me.level;
  if (!d) return chart;
  const moved = new Set([boxId]);
  for (const n of tree) if (n.box.target && moved.has(n.box.target)) moved.add(n.box.id);
  const levelOf = new Map(tree.map((n) => [n.box.id, n.level]));
  const next = chart.sideBoxes!.map((s) => (moved.has(s.id) ? { ...s, level: levelOf.get(s.id)! + d } : s));
  // Keep a level only where it is not simply one beyond what the box points at.
  const levels = sideLevels(next.filter((s) => s.arrowId === box.arrowId));
  return {
    ...chart,
    sideBoxes: next.map((s) => {
      if (s.arrowId !== box.arrowId || s.level === undefined) return s;
      const base = s.target ? levels.get(s.target)! + 1 : 1;
      if (s.level !== base) return s;
      const { level: _l, ...rest } = s;
      return rest;
    }),
  };
}

/** Changes the type (colour) of a label box's short arrow. */
export function updateSideBoxKind(chart: Chart, boxId: string, kind: ArrowKind): Chart {
  if (!isSideBox(chart, boxId)) return chart;
  return { ...chart, sideBoxes: chart.sideBoxes!.map((s) => (s.id === boxId ? { ...s, kind } : s)) };
}

/* ---------- categories ---------- */

/** Adds a category with the first preset colour no other category uses. */
export function addCategory(chart: Chart, name = ''): { chart: Chart; id: string } {
  const cats = chart.categories ?? [];
  let n = 1;
  while (cats.some((c) => c.id === `c${n}`)) n++;
  const used = new Set(cats.map((c) => c.color));
  const color = (CATEGORY_COLORS.find((p) => !used.has(p.color)) ?? CATEGORY_COLORS[cats.length % CATEGORY_COLORS.length]).color;
  const cat: Category = { id: `c${n}`, name, color };
  return { chart: { ...chart, categories: [...cats, cat] }, id: cat.id };
}

export function updateCategory(chart: Chart, id: string, patch: Partial<Pick<Category, 'name' | 'color'>>): Chart {
  if (!chart.categories?.some((c) => c.id === id)) return chart;
  return { ...chart, categories: chart.categories.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}

/** Removes a category; its boxes go back to their own colour. */
export function removeCategory(chart: Chart, id: string): Chart {
  const categories = (chart.categories ?? []).filter((c) => c.id !== id);
  const clear = <B extends Box>(b: B): B => {
    if (b.category !== id) return b;
    const { category: _gone, ...rest } = b;
    return rest as B;
  };
  return {
    ...chart,
    rows: chart.rows.map((r) => ({ ...r, boxes: r.boxes.map(clear) })),
    ...(chart.sideBoxes ? { sideBoxes: chart.sideBoxes.map(clear) } : {}),
    ...(categories.length ? { categories } : { categories: undefined }),
  };
}

/**
 * Puts a box in a category, or takes it out (null). A box is in one category
 * at most: one already in another category is left as it is.
 */
export function setBoxCategory(chart: Chart, boxId: string, id: string | null): Chart {
  const box = findBox(chart, boxId);
  if (!box) return chart;
  if (id === null) {
    if (!box.category) return chart;
    return mapBox(chart, boxId, (b) => {
      const { category: _gone, ...rest } = b;
      return rest;
    });
  }
  if (!chart.categories?.some((c) => c.id === id)) return chart;
  if (box.category && box.category !== id && chart.categories.some((c) => c.id === box.category)) return chart;
  return mapBox(chart, boxId, (b) => ({ ...b, category: id }));
}

/** Categories with at least one box, in the order they were made (what the legend shows). */
export function usedCategories(chart: Chart): Category[] {
  const used = new Set([...chart.rows.flatMap((r) => r.boxes), ...(chart.sideBoxes ?? [])].map((b) => b.category));
  return (chart.categories ?? []).filter((c) => used.has(c.id));
}
