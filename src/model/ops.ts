import { indexChart, normalize, orderedParents } from './graph';
import {
  DEFAULT_SETTINGS,
  type Arrow,
  type ArrowKind,
  type Box,
  type BoxStyle,
  type Chart,
  type ChartSettings,
  type Row,
} from './types';

/* ---------- ids ---------- */

function nextId(chart: Chart, prefix: string): string {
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
  return `${prefix}${max + 1}`;
}

/* ---------- construction ---------- */

export function emptyChart(name = 'Untitled flowchart'): Chart {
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
function bridgeOver(chart: Chart, gone: Set<string>): Arrow[] {
  const kept = chart.arrows.filter((a) => !gone.has(a.from) && !gone.has(a.to));
  const seen = new Set(kept.map((a) => `${a.from}->${a.to}`));
  const bridges: Arrow[] = [];
  let next = chart;
  for (const id of gone) {
    const ins = chart.arrows.filter((a) => a.to === id && !gone.has(a.from));
    const outs = chart.arrows.filter((a) => a.from === id && !gone.has(a.to));
    for (const i of ins) {
      for (const o of outs) {
        const key = `${i.from}->${o.to}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const arrow: Arrow = { id: nextId(next, 'e'), from: i.from, to: o.to, kind: o.kind, label: o.label };
        bridges.push(arrow);
        next = { ...next, arrows: [...next.arrows, arrow] };
      }
    }
  }
  return [...kept, ...bridges];
}

/**
 * Removes a box and its arrows. If that empties its row, the row goes too and
 * the boxes above and below are joined up.
 */
export function removeBox(chart: Chart, boxId: string): Chart {
  const row = chart.rows.find((r) => r.boxes.some((b) => b.id === boxId));
  if (row && row.boxes.length === 1 && chart.rows.length > 1) return removeRow(chart, chart.rows.indexOf(row));
  let rows = chart.rows.map((r) => ({ ...r, boxes: r.boxes.filter((b) => b.id !== boxId) }));
  rows = rows.filter((r) => r.boxes.length > 0);
  if (rows.length === 0) rows = [{ id: chart.rows[0]?.id ?? 'r1', boxes: [newBox(chart)] }];
  const arrows = chart.arrows.filter((a) => a.from !== boxId && a.to !== boxId);
  return normalize({ ...chart, rows, arrows });
}

/** Removes a row; the rows above and below are joined up through it. */
export function removeRow(chart: Chart, rowIndex: number): Chart {
  const gone = new Set(chart.rows[rowIndex]?.boxes.map((b) => b.id) ?? []);
  let rows = chart.rows.filter((_, r) => r !== rowIndex);
  if (rows.length === 0) rows = [{ id: 'r1', boxes: [newBox({ ...chart, rows: [] })] }];
  return normalize({ ...chart, rows, arrows: bridgeOver(chart, gone) });
}

/**
 * Inserts a row with one new box above `rowIndex`. Arrows that crossed that
 * gap now pass through the new box (A→B becomes A→new→B), keeping their type
 * and label on the lower half. A new top row points at the old top boxes.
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
    const crossing = chart.arrows.filter((a) => above.has(a.from));
    next = { ...next, arrows: chart.arrows.filter((a) => !above.has(a.from)) };
    for (const a of crossing) next = addArrowRaw(next, a.from, box.id);
    for (const a of crossing) next = addArrowRaw(next, box.id, a.to, a.kind, a.label);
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
  const box = indexChart(chart).boxById.get(boxId);
  if (!box) return chart;
  const boxStyle = { ...chart.settings.boxStyle, ...box.style };
  return {
    ...chart,
    settings: { ...chart.settings, boxStyle },
    rows: chart.rows.map((row) => ({ ...row, boxes: row.boxes.map((b) => ({ ...b, style: {} })) })),
  };
}

export function updateSettings(chart: Chart, patch: Partial<ChartSettings>): Chart {
  return { ...chart, settings: { ...chart.settings, ...patch } };
}

export function updateDefaultBoxStyle(chart: Chart, patch: Partial<BoxStyle>): Chart {
  return { ...chart, settings: { ...chart.settings, boxStyle: { ...chart.settings.boxStyle, ...patch } } };
}

function mapBox(chart: Chart, boxId: string, fn: (b: Box) => Box): Chart {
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
 */
export function moveBox(chart: Chart, boxId: string, dir: -1 | 1): Chart {
  const idx = indexChart(chart);
  const r = idx.rowOf.get(boxId);
  const i = idx.posOf.get(boxId);
  if (r === undefined || i === undefined) return chart;
  const j = i + dir;
  const row = chart.rows[r];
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
  if (chart.arrows.some((a) => a.from === from && a.to === to)) return chart;
  const arrow: Arrow = { id: nextId(chart, 'e'), from, to, kind, label };
  return { ...chart, arrows: [...chart.arrows, arrow] };
}

/** Adds an arrow from a box in the row above to `to`. Rejects anything else. */
export function addArrow(chart: Chart, from: string, to: string, kind: ArrowKind = 'default', label = ''): Chart {
  const idx = indexChart(chart);
  const rf = idx.rowOf.get(from);
  const rt = idx.rowOf.get(to);
  if (rf === undefined || rt === undefined || rt !== rf + 1) return chart;
  return normalize(addArrowRaw(chart, from, to, kind, label));
}

export function updateArrow(chart: Chart, arrowId: string, patch: Partial<Pick<Arrow, 'kind' | 'label' | 'from'>>): Chart {
  if (patch.from !== undefined) {
    const arrow = chart.arrows.find((a) => a.id === arrowId);
    if (!arrow) return chart;
    const idx = indexChart(chart);
    if (idx.rowOf.get(patch.from) !== (idx.rowOf.get(arrow.to) ?? -1) - 1) return chart;
    if (chart.arrows.some((a) => a.id !== arrowId && a.from === patch.from && a.to === arrow.to)) return chart;
  }
  const next = { ...chart, arrows: chart.arrows.map((a) => (a.id === arrowId ? { ...a, ...patch } : a)) };
  return patch.from !== undefined ? normalize(next) : next;
}

export function removeArrow(chart: Chart, arrowId: string): Chart {
  return normalize({ ...chart, arrows: chart.arrows.filter((a) => a.id !== arrowId) });
}

/** Boxes in the row above `boxId` that do not already have an arrow to it. */
export function availableParents(chart: Chart, boxId: string): Box[] {
  const idx = indexChart(chart);
  const r = idx.rowOf.get(boxId);
  if (!r) return [];
  const taken = new Set(chart.arrows.filter((a) => a.to === boxId).map((a) => a.from));
  return chart.rows[r - 1].boxes.filter((b) => !taken.has(b.id));
}
