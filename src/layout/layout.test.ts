import { describe, expect, it } from 'vitest';
import { indexChart, joinOf, normalize } from '../model/graph';
import {
  addArrow,
  addBoxToRow,
  addCategory,
  addChildBox,
  addSideBox,
  addUpArrow,
  emptyChart,
  insertRowAbove,
  removeArrow,
  removeBox,
  removeRow,
  sampleChart,
  setApart,
  setBoxCategory,
  setJoined,
  shiftSideBoxLevel,
  updateArrow,
  updateBoxText,
  updateJoin,
} from '../model/ops';
import { addSideChart, addSideLink, sideChartView, withSideChartView } from '../model/sideChart';
import { APART_GAP, ARROW_COLORS, type Arrow, type Chart } from '../model/types';
import { randomDag, randomFull, randomText, randomTree, rng } from '../test/randomCharts';
import { computeLayout, METRICS, unionSegments, type Layout } from './layout';
import { approxMeasure } from './text';
import { buildScene } from '../render/scene';

const lay = (c: Chart) => computeLayout(c, approxMeasure);

/** A chart from row lists of ids and [from, to] pairs; arrow ids are `from>to`. */
function mk(rows: string[][], arrows: [string, string, string?][]): Chart {
  const c = emptyChart();
  return {
    ...c,
    rows: rows.map((r, i) => ({ id: `r${i}`, boxes: r.map((id) => ({ id, text: id, style: {} })) })),
    arrows: arrows.map(([from, to, label]) => ({ id: `${from}>${to}`, from, to, kind: 'default', label: label ?? '' })),
  };
}
const order = (c: Chart) => c.rows.map((r) => r.boxes.map((b) => b.id));
/** The chart with the arrows into a box joined into one line. */
const join = (c: Chart, id: string) => setJoined(c, id, true);

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const overlaps = (a: Rect, b: Rect, pad = 0) =>
  a.x < b.x + b.width - pad && b.x < a.x + a.width - pad && a.y < b.y + b.height - pad && b.y < a.y + a.height - pad;

function segHitsRect(s: { x1: number; y1: number; x2: number; y2: number }, r: Rect, pad = 0.5): boolean {
  const x0 = Math.min(s.x1, s.x2);
  const x1 = Math.max(s.x1, s.x2);
  const y0 = Math.min(s.y1, s.y2);
  const y1 = Math.max(s.y1, s.y2);
  return x1 > r.x + pad && x0 < r.x + r.width - pad && y1 > r.y + pad && y0 < r.y + r.height - pad;
}

interface Pt {
  x: number;
  y: number;
}

/** Which edge of a box a point is on (its border line, between the corners), or null. */
function edgeOf(p: Pt, b: Rect & { style: { strokeWidth: number } }): 'top' | 'bottom' | 'left' | 'right' | null {
  const h = b.style.strokeWidth / 2;
  const near = (u: number, v: number) => Math.abs(u - v) < 1e-6;
  const withinX = p.x > b.x + 1e-6 && p.x < b.x + b.width - 1e-6;
  const withinY = p.y > b.y + 1e-6 && p.y < b.y + b.height - 1e-6;
  if (withinX && near(p.y, b.y - h)) return 'top';
  if (withinX && near(p.y, b.y + b.height + h)) return 'bottom';
  if (withinY && near(p.x, b.x - h)) return 'left';
  if (withinY && near(p.x, b.x + b.width + h)) return 'right';
  return null;
}

/** Length two straight runs lie on top of each other (0 unless they are on one line). */
function overlapLength(p: Pt, q: Pt, r: Pt, s: Pt): number {
  const vert = (u: Pt, v: Pt) => Math.abs(u.x - v.x) < 1e-6;
  if (vert(p, q) && vert(r, s) && Math.abs(p.x - r.x) < 1e-6) {
    return Math.min(Math.max(p.y, q.y), Math.max(r.y, s.y)) - Math.max(Math.min(p.y, q.y), Math.min(r.y, s.y));
  }
  if (!vert(p, q) && !vert(r, s) && Math.abs(p.y - r.y) < 1e-6) {
    return Math.min(Math.max(p.x, q.x), Math.max(r.x, s.x)) - Math.max(Math.min(p.x, q.x), Math.min(r.x, s.x));
  }
  return 0;
}

/** Checks the rules that must hold for any chart. */
function checkInvariants(layout: Layout, chart: Chart, opts: { strictLabels: boolean }) {
  const byId = new Map(layout.boxes.map((b) => [b.id, b]));
  const rowBoxes = layout.boxes.filter((b) => b.labelFor === undefined);
  const sideBoxes = layout.boxes.filter((b) => b.labelFor !== undefined);

  // Same width and height within a row; no overlaps within a row.
  const rows = new Map<number, typeof layout.boxes>();
  for (const b of rowBoxes) rows.set(b.row, [...(rows.get(b.row) ?? []), b]);
  for (const list of rows.values()) {
    for (const b of list) {
      expect(b.width).toBe(list[0].width);
      expect(b.height).toBe(list[0].height);
      expect(b.y).toBe(list[0].y);
    }
    const sorted = [...list].sort((p, q) => p.x - q.x);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i].x - (sorted[i - 1].x + sorted[i - 1].width)).toBeGreaterThanOrEqual(METRICS.hGap - 0.01);
    }
  }
  // No two boxes overlap (label boxes included).
  for (let i = 0; i < layout.boxes.length; i++) {
    for (let j = i + 1; j < layout.boxes.length; j++) {
      expect(overlaps(layout.boxes[i], layout.boxes[j]), `${layout.boxes[i].id} and ${layout.boxes[j].id} overlap`).toBe(false);
    }
  }

  const topMid = (b: Rect & { cx: number; style: { strokeWidth: number } }) => ({ x: b.cx, y: b.y - b.style.strokeWidth / 2 });
  const bottomMid = (b: Rect & { cx: number; style: { strokeWidth: number } }) => ({ x: b.cx, y: b.y + b.height + b.style.strokeWidth / 2 });
  const headAt = (p: { x: number; y: number }, dir: string) =>
    layout.heads.some((h) => Math.abs(h.x - p.x) < 1e-6 && Math.abs(h.y - p.y) < 1e-6 && h.dir === dir);
  for (const a of layout.arrows) {
    const upper = byId.get(a.from)!;
    const lower = byId.get(a.to)!;
    const first = a.points[0];
    const last = a.points[a.points.length - 1];
    // Down: from the bottom of the higher box into the top of the lower one.
    // Up between neighbouring rows: the reverse. Around the outside: from the
    // bottom of the tail box, or its side facing the way round, into the top
    // of the head box, or that side.
    const [tailBox, headBox] = a.up ? [lower, upper] : [upper, lower];
    const tailEdge = edgeOf(first, tailBox);
    const tipEdge = edgeOf(last, headBox);
    if (a.beside) {
      // Sideways: straight from one box's side into the facing side of the other, level with their middles.
      const rightwards = tailBox.x < headBox.x;
      expect(a.points).toHaveLength(2);
      expect(tailEdge, `${a.id} leaves its box`).toBe(rightwards ? 'right' : 'left');
      expect(tipEdge, `${a.id} enters its box`).toBe(rightwards ? 'left' : 'right');
      expect(first.y).toBeCloseTo(tailBox.y + tailBox.height / 2, 6);
      expect(last.y).toBeCloseTo(first.y, 6);
      expect(lower.x > upper.x ? 'right' : 'left').toBe(a.beside);
    } else if (a.loop) {
      expect(['bottom', 'left', 'right'], `${a.id} leaves its box`).toContain(tailEdge);
      expect(['top', 'left', 'right'], `${a.id} enters its box`).toContain(tipEdge);
    } else {
      expect(tailEdge, `${a.id} leaves its box`).toBe(a.up ? 'top' : 'bottom');
      expect(tipEdge, `${a.id} enters its box`).toBe(a.up ? 'bottom' : 'top');
    }
    const dir = { top: 'down', bottom: 'up', left: 'right', right: 'left' }[tipEdge!];
    expect(headAt(last, dir), `arrowhead of ${a.id}`).toBe(true);
    // Only horizontal and vertical runs; the first and last run straight out of
    // and into their box's edge.
    for (let i = 0; i + 1 < a.points.length; i++) {
      const p = a.points[i];
      const q = a.points[i + 1];
      expect(Math.abs(p.x - q.x) < 1e-6 || Math.abs(p.y - q.y) < 1e-6).toBe(true);
    }
    const across = (edge: string | null) => edge === 'left' || edge === 'right';
    if (across(tailEdge)) expect(a.points[1].y).toBeCloseTo(first.y, 6);
    else expect(a.points[1].x).toBeCloseTo(first.x, 6);
    if (across(tipEdge)) expect(a.points[a.points.length - 2].y).toBeCloseTo(last.y, 6);
    else expect(a.points[a.points.length - 2].x).toBeCloseTo(last.x, 6);
    if (a.loop) {
      // The channel runs outside every row box, on the side it leaves or enters by.
      const xs = a.points.map((p) => p.x);
      const right = rowBoxes.every((b) => Math.max(...xs) > b.x + b.width + 1);
      const left = rowBoxes.every((b) => Math.min(...xs) < b.x - 1);
      expect(right || left, `loop ${a.id} runs outside the chart`).toBe(true);
      for (const e of [tailEdge, tipEdge]) if (across(e)) expect(e).toBe(right ? 'right' : 'left');
    }
  }
  // Lines come out of boxes, never out of other lines: two arrows share a
  // stretch only where they run together into the same tip (a joined line).
  const runs = (a: Layout['arrows'][number]) => a.points.slice(1).map((q, i) => [a.points[i], q] as const);
  for (let i = 0; i < layout.arrows.length; i++) {
    for (let j = i + 1; j < layout.arrows.length; j++) {
      const a = layout.arrows[i];
      const b = layout.arrows[j];
      const shared = runs(a).some(([p, q]) => runs(b).some(([r, s]) => overlapLength(p, q, r, s) > 0.5));
      if (!shared) continue;
      const ta = a.points.at(-1)!;
      const tb = b.points.at(-1)!;
      expect(Math.hypot(ta.x - tb.x, ta.y - tb.y) < 1e-6, `${a.id} and ${b.id} share a stretch but not a tip`).toBe(true);
    }
  }
  // Lines meeting one edge of a box are a gap apart: a smaller one where so
  // many meet the top or bottom that, with one held in the middle, the rest
  // would not fit on the box.
  const ends = layout.arrows.flatMap((a) => [a.points[0], a.points.at(-1)!]);
  for (const b of rowBoxes) {
    for (const edge of ['top', 'bottom', 'left', 'right'] as const) {
      const at = [...new Set(ends.filter((p) => edgeOf(p, b) === edge).map((p) => `${p.x.toFixed(4)}|${p.y.toFixed(4)}`))].map((k) =>
        k.split('|').map(Number),
      );
      const along = at.map(([x, y]) => (edge === 'top' || edge === 'bottom' ? x : y)).sort((p, q) => p - q);
      const widest = 2 * METRICS.barHalf + METRICS.portClear;
      const crowded = (edge === 'top' || edge === 'bottom') && (along.length - 1) * widest > b.width / 2 - METRICS.apartInset;
      const least = crowded ? METRICS.tightGap : METRICS.portGap;
      for (let k = 1; k < along.length; k++) expect(along[k] - along[k - 1], `lines on the ${edge} of ${b.id}`).toBeGreaterThanOrEqual(least - 1e-6);
    }
  }
  for (const s of layout.segments) expect(s.x1 === s.x2 || s.y1 === s.y2).toBe(true);

  // Lines never cut through a box.
  for (const s of layout.segments) for (const b of layout.boxes) expect(segHitsRect(s, b, 1)).toBe(false);

  // Each label box has a short arrow from its side to its label (or line),
  // or to the label box it points at, ending in a horizontal stretch.
  for (const b of sideBoxes) {
    const ptr = layout.pointers.find((p) => p.boxId === b.id)!;
    expect(ptr).toBeDefined();
    const t = ptr.points[0];
    const h = ptr.points.at(-1)!;
    expect(t.y).toBeCloseTo(b.y + b.height / 2, 6);
    expect(ptr.points.at(-2)!.y).toBeCloseTo(h.y, 6);
    const right = h.x < t.x; // box to the right of the label, pointing left
    expect(headAt(h, right ? 'left' : 'right')).toBe(true);
    expect(Math.abs(t.x - (right ? b.x : b.x + b.width))).toBeLessThan(b.style.strokeWidth);
    if (ptr.target) {
      // Into the outer side of the box it points at, level with its middle.
      const tb = byId.get(ptr.target)!;
      expect(h.y).toBeCloseTo(tb.y + tb.height / 2, 6);
      expect(Math.abs(h.x - (right ? tb.x + tb.width : tb.x))).toBeLessThan(tb.style.strokeWidth);
      expect(right ? b.x > tb.x + tb.width : b.x + b.width < tb.x).toBe(true);
    }
    const label = layout.arrows.find((a) => a.id === b.labelFor)!.label;
    if (label) {
      // Further out than the label, on the same side.
      expect(label.side).toBe(right ? 'right' : 'left');
      if (right) expect(b.x).toBeGreaterThan(label.x + label.width);
      else expect(b.x + b.width).toBeLessThan(label.x);
    }
  }

  // Joined lines: one per box where two or more arrows end at the same edge,
  // running straight into that edge, on every one of those arrows' lines.
  const norm = normalize(chart);
  const idx = indexChart(norm);
  const joined = norm.rows.flatMap((r) => r.boxes).filter((b) => joinOf(idx, b.id));
  expect(layout.joins.map((j) => j.boxId).sort()).toEqual(joined.map((b) => b.id).sort());
  for (const j of layout.joins) {
    const box = byId.get(j.boxId)!;
    const [start, tip] = j.points;
    expect(edgeOf(tip, box)).toBe(j.edge);
    expect(tip.y).toBeCloseTo((j.edge === 'top' ? topMid(box) : bottomMid(box)).y, 6);
    expect(start.x).toBeCloseTo(tip.x, 6);
    expect(Math.abs(start.y - tip.y)).toBeGreaterThan(METRICS.arrowLen);
    const lo = Math.min(start.y, tip.y);
    const hi = Math.max(start.y, tip.y);
    for (const a of joinOf(idx, j.boxId)!.arrows) {
      const pts = layout.arrows.find((x) => x.id === a.id)!.points;
      const [p, q] = pts.slice(-2);
      expect(p.x).toBeCloseTo(tip.x, 6);
      expect(q.y).toBeCloseTo(tip.y, 6);
      expect(Math.min(p.y, q.y)).toBeLessThanOrEqual(lo + 1e-6);
      expect(Math.max(p.y, q.y)).toBeGreaterThanOrEqual(hi - 1e-6);
    }
    if (j.label) {
      // Beside the joined stretch, level with it.
      expect(j.label.lineX).toBeCloseTo(tip.x, 6);
      expect(j.label.y).toBeGreaterThanOrEqual(lo - 1e-6);
      expect(j.label.y + j.label.height).toBeLessThanOrEqual(hi + 1e-6);
    }
    // No arrow's own label sits beside the joined stretch.
    for (const a of layout.arrows) {
      const l = a.label;
      if (!l || Math.abs(l.lineX - tip.x) > 1e-6) continue;
      expect(l.y + l.height <= lo + 1e-6 || l.y >= hi - 1e-6, `label of ${a.id} beside the joined line into ${j.boxId}`).toBe(true);
    }
    if (j.kind !== 'default') {
      // Its colour, arrowhead included.
      const color = ARROW_COLORS[j.kind];
      const on = layout.segments.filter((s) => s.x1 === s.x2 && Math.abs(s.x1 - tip.x) < 1e-6 && Math.min(s.y1, s.y2) < hi - 1 && Math.max(s.y1, s.y2) > lo + 1);
      expect(on.length).toBeGreaterThan(0);
      for (const s of on) {
        if (Math.min(s.y1, s.y2) >= lo - 1e-6 && Math.max(s.y1, s.y2) <= hi + 1e-6) expect(s.color).toBe(color);
      }
      expect(layout.heads.find((h) => Math.abs(h.x - tip.x) < 1e-6 && Math.abs(h.y - tip.y) < 1e-6)!.color).toBe(color);
    }
  }

  const labels = [...layout.arrows, ...layout.joins].flatMap((a) => (a.label ? [a.label] : []));
  const pointerRects = layout.pointers.flatMap((p) =>
    p.points.slice(1).map((h, i) => {
      const t = p.points[i];
      return { x: Math.min(t.x, h.x) - 0.5, y: Math.min(t.y, h.y) - 0.5, width: Math.abs(t.x - h.x) + 1, height: Math.abs(t.y - h.y) + 1 };
    }),
  );
  for (const l of labels) {
    for (const b of layout.boxes) expect(overlaps(l, b)).toBe(false);
    for (const s of layout.segments) {
      const ok = !segHitsRect(s, l);
      if (opts.strictLabels) expect(ok, `label ${l.arrowId} hits a line`).toBe(true);
    }
  }
  if (opts.strictLabels) {
    for (let i = 0; i < labels.length; i++)
      for (let j = i + 1; j < labels.length; j++) expect(overlaps(labels[i], labels[j])).toBe(false);
    // A label box's arrow crosses no other line and no label.
    const arrowSegs = unionSegments(layout.arrows);
    for (const r of pointerRects) {
      for (const s of arrowSegs) expect(segHitsRect(s, r, -0.5), 'a label box arrow crosses a line').toBe(false);
      for (const l of labels) expect(overlaps(r, l)).toBe(false);
    }
  }
  // Everything is inside the canvas.
  for (const b of [...layout.boxes, ...labels]) {
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(layout.width + 0.01);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThanOrEqual(layout.height + 0.01);
  }
  for (const s of layout.segments) {
    for (const [x, y] of [[s.x1, s.y1], [s.x2, s.y2]]) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(layout.width);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(layout.height);
    }
  }
  expect(rowBoxes.length).toBe(chart.rows.reduce((n, r) => n + r.boxes.length, 0));
  expect(sideBoxes.length).toBe(normalize(chart).sideBoxes?.length ?? 0);
}

describe('layout', () => {
  it('lays out the sample chart within the rules', () => {
    const c = sampleChart();
    checkInvariants(lay(c), c, { strictLabels: true });
  });

  it('mirrors two children around their parent', () => {
    const c = sampleChart();
    const L = lay(c);
    const b = (id: string) => L.boxes.find((x) => x.id === id)!;
    expect(b('n3').cx + b('n4').cx).toBeCloseTo(2 * b('n2').cx, 6);
    // The arrows are mirror images.
    const a2 = L.arrows.find((a) => a.id === 'e2')!;
    const a3 = L.arrows.find((a) => a.id === 'e3')!;
    a2.points.forEach((p, i) => {
      expect(p.y).toBeCloseTo(a3.points[i].y, 6);
      expect(p.x + a3.points[i].x).toBeCloseTo(2 * b('n2').cx, 6);
    });
    // Labels on the outer sides, level with each other.
    expect(a2.label!.side).toBe('left');
    expect(a3.label!.side).toBe('right');
    expect(a2.label!.y + a2.label!.height / 2).toBeCloseTo(a3.label!.y + a3.label!.height / 2, 6);
    expect(a2.label!.x + a2.label!.width).toBeCloseTo(b('n3').cx - METRICS.labelOffset, 6);
    expect(a3.label!.x).toBeCloseTo(b('n4').cx + METRICS.labelOffset, 6);
  });

  it('centres a box fed by two boxes between them', () => {
    const c = sampleChart();
    const L = lay(c);
    const b = (id: string) => L.boxes.find((x) => x.id === id)!;
    expect(b('n5').cx).toBeCloseTo((b('n3').cx + b('n4').cx) / 2, 6);
  });

  it('spaces three children evenly', () => {
    let c = emptyChart();
    c = addChildBox(c, 'n1', 'a').chart;
    c = addChildBox(c, 'n1', 'a much longer box text that wraps').chart;
    c = addChildBox(c, 'n1', 'c').chart;
    const L = lay(c);
    const kids = L.boxes.filter((b) => b.row === 1).sort((p, q) => p.cx - q.cx);
    const parent = L.boxes.find((b) => b.row === 0)!;
    expect(kids[1].cx).toBeCloseTo(parent.cx, 6);
    expect(kids[1].cx - kids[0].cx).toBeCloseTo(kids[2].cx - kids[1].cx, 6);
  });

  it('labels a single straight arrow at its midpoint, beside the line', () => {
    let c = emptyChart();
    c = addChildBox(c, 'n1', 'below').chart;
    c = updateArrow(c, c.arrows[0].id, { label: 'stimulates' });
    const L = lay(c);
    const a = L.arrows[0];
    expect(a.points.length).toBe(2);
    const mid = (a.points[0].y + a.points[1].y) / 2;
    expect(a.label!.y + a.label!.height / 2).toBeCloseTo(mid, 0);
    expect(a.label!.x).toBeGreaterThan(a.points[0].x);
  });

  it('gives every box in a row the width of the widest', () => {
    let c = emptyChart();
    c = addChildBox(c, 'n1', 'short').chart;
    c = addChildBox(c, 'n1', 'a considerably longer piece of text in this box').chart;
    const L = lay(c);
    const row = L.boxes.filter((b) => b.row === 1);
    expect(row[0].width).toBe(row[1].width);
    expect(row[0].height).toBe(row[1].height);
    const long = row.find((b) => b.lines.length > 1)!;
    expect(long.lines.length).toBeGreaterThan(1);
  });

  it('keeps hard line breaks', () => {
    const c = updateBoxText(emptyChart(), 'n1', 'line one\nline two');
    const L = lay(c);
    expect(L.boxes[0].lines).toEqual(['line one', 'line two']);
  });

  it('holds the rules on random trees', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const c = randomTree(seed);
      checkInvariants(lay(c), c, { strictLabels: true });
    }
  });

  it('holds the rules on random charts with merges', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const c = randomDag(seed);
      checkInvariants(lay(c), c, { strictLabels: true });
    }
  });

  it('moves a merged box towards the middle of its parents, never away', () => {
    const c = mk(
      [['P1', 'P', 'P3'], ['d1', 'd2', 'd3', 'b']],
      [['P1', 'd1'], ['P1', 'd2'], ['P1', 'd3'], ['P1', 'b'], ['P', 'b'], ['P3', 'b']],
    );
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const x = new Map(L.boxes.map((b) => [b.id, b.cx]));
    const want = (x.get('P1')! + x.get('P3')!) / 2;
    expect(x.get('b')!).toBeLessThanOrEqual(x.get('P')! + 0.01);
    expect(x.get('b')!).toBeGreaterThanOrEqual(want - 0.01);
  });

  it('keeps the label of a straight arrow off lines that cross its gap', () => {
    const c = mk([['b0', 'b1', 'b2'], ['b3', 'b4']], [['b0', 'b3'], ['b2', 'b3'], ['b1', 'b4', 'label here']]);
    checkInvariants(lay(c), c, { strictLabels: true });
  });

  it('keeps mirrored forks exact in random trees', () => {
    for (let seed = 1; seed <= 100; seed++) {
      const c = randomTree(seed);
      const L = lay(c);
      const x = new Map(L.boxes.map((b) => [b.id, b.cx]));
      const kids = new Map<string, Arrow[]>();
      for (const a of c.arrows) kids.set(a.from, [...(kids.get(a.from) ?? []), a]);
      for (const [p, list] of kids) {
        const xs = list.map((a) => x.get(a.to)!).sort((u, v) => u - v);
        // Centred under the parent and evenly spaced.
        expect(xs[0] + xs[xs.length - 1]).toBeCloseTo(2 * x.get(p)!, 6);
        for (let i = 2; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeCloseTo(xs[1] - xs[0], 6);
      }
    }
  });
});

describe('upward arrows, loops and label boxes', () => {
  it('points an arrow up between neighbouring rows', () => {
    const c = mk([['A'], ['B', 'C']], [['A', 'B'], ['A', 'C']]);
    const up = updateArrow(c, 'A>C', { up: true, label: 'feeds back' });
    const L = lay(up);
    checkInvariants(L, up, { strictLabels: true });
    const a = L.arrows.find((x) => x.id === 'A>C')!;
    const A = L.boxes.find((b) => b.id === 'A')!;
    expect(a.up).toBe(true);
    expect(a.points[a.points.length - 1].y).toBeCloseTo(A.y + A.height + A.style.strokeWidth / 2, 6);
    expect(L.heads.filter((h) => h.dir === 'up')).toHaveLength(1);
    // Turning it round keeps the boxes where they were.
    const down = lay(c);
    expect(L.boxes.map((b) => b.cx)).toEqual(down.boxes.map((b) => b.cx));
  });

  it('draws a feedback loop around the outside of the chart', () => {
    const base = mk(
      [['Hypothalamus'], ['Pituitary'], ['Adrenal cortex'], ['Cortisol']],
      [['Hypothalamus', 'Pituitary'], ['Pituitary', 'Adrenal cortex'], ['Adrenal cortex', 'Cortisol']],
    );
    const c = addUpArrow(base, 'Cortisol', 'Hypothalamus', 'negative', 'negative feedback');
    expect(c.arrows).toHaveLength(4);
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const loop = L.arrows.find((a) => a.loop)!;
    expect(loop.points).toHaveLength(6);
    const right = Math.max(...L.boxes.map((b) => b.x + b.width));
    expect(loop.points[2].x).toBeGreaterThan(right);
    // The label sits outside the loop, level with a row the loop passes.
    expect(loop.label!.x).toBeGreaterThan(loop.points[2].x);
    const rowMids = L.boxes.map((b) => b.y + b.height / 2);
    expect(rowMids.some((m) => Math.abs(m - (loop.label!.y + loop.label!.height / 2)) < 1e-6)).toBe(true);
  });

  it('nests loops: the longer one runs outside the shorter one', () => {
    let c = mk([['A'], ['B'], ['C'], ['D']], [['A', 'B'], ['B', 'C'], ['C', 'D']]);
    c = addUpArrow(c, 'D', 'A', 'negative', 'long');
    c = addUpArrow(c, 'D', 'B', 'positive', 'short');
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const long = L.arrows.find((a) => a.id === c.arrows.find((x) => x.label === 'long')!.id)!;
    const short = L.arrows.find((a) => a.id === c.arrows.find((x) => x.label === 'short')!.id)!;
    expect(long.points[2].x).toBeGreaterThan(short.label!.x + short.label!.width);
    // The longer loop leaves below the shorter one.
    expect(long.points[1].y).toBeGreaterThan(short.points[1].y);
  });

  it('puts labels on the outer side of each half and label boxes further out', () => {
    const c0 = mk(
      [['Stress'], ['Cortisol', 'Adrenaline'], ['Glucose', 'Heart rate']],
      [
        ['Stress', 'Cortisol', 'HPA axis'],
        ['Stress', 'Adrenaline', 'SNS'],
        ['Cortisol', 'Glucose', 'liver'],
        ['Adrenaline', 'Heart rate', 'beta 1'],
      ],
    );
    let c = addSideBox(c0, 'Cortisol>Glucose', 'Glucocorticoid receptor').chart;
    c = addSideBox(c, 'Adrenaline>Heart rate', 'Blocked by beta blockers').chart;
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const label = (id: string) => L.arrows.find((a) => a.id === id)!.label!;
    // A single straight arrow normally takes the right side; in the left half it moves left.
    expect(label('Cortisol>Glucose').side).toBe('left');
    expect(label('Adrenaline>Heart rate').side).toBe('right');
    const side = (arrowId: string) => L.boxes.find((b) => b.labelFor === arrowId)!;
    expect(side('Cortisol>Glucose').x + side('Cortisol>Glucose').width).toBeLessThan(label('Cortisol>Glucose').x);
    expect(side('Adrenaline>Heart rate').x).toBeGreaterThan(label('Adrenaline>Heart rate').x + label('Adrenaline>Heart rate').width);
  });

  it('points a label box at the line when the arrow has no label', () => {
    const c = addSideBox(mk([['A'], ['B']], [['A', 'B']]), 'A>B', 'note').chart;
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const ptr = L.pointers[0];
    expect(Math.abs(ptr.points[1].x - L.boxes[0].cx)).toBeLessThanOrEqual(METRICS.lineTip + 1e-6);
  });

  it('runs a downward arrow that skips rows around the outside, pointing down into its box', () => {
    let c = mk([['A'], ['B'], ['C'], ['D']], [['A', 'B'], ['B', 'C'], ['C', 'D']]);
    c = addArrow(c, 'A', 'D');
    const long = c.arrows.find((a) => a.from === 'A' && a.to === 'D')!;
    c = updateArrow(c, long.id, { kind: 'positive', label: 'direct' });
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const a = L.arrows.find((x) => x.id === long.id)!;
    expect(a.loop).toBe(true);
    expect(a.up).toBeUndefined();
    const box = (id: string) => L.boxes.find((b) => b.id === id)!;
    // A's bottom and D's top already have a line: it leaves A's side and enters D's, pointing in.
    expect(edgeOf(a.points[0], box('A'))).toBe('right');
    expect(a.points[0].y).toBeCloseTo(box('A').y + box('A').height / 2, 6);
    expect(edgeOf(a.points.at(-1)!, box('D'))).toBe('right');
    expect(a.points.at(-1)!.y).toBeCloseTo(box('D').y + box('D').height / 2, 6);
    expect(L.heads.find((h) => Math.abs(h.x - a.points.at(-1)!.x) < 1e-6 && Math.abs(h.y - a.points.at(-1)!.y) < 1e-6)!.dir).toBe('left');
    // Turned round, the same two boxes make a feedback loop from D up to A.
    const back = lay(updateArrow(c, long.id, { up: true }));
    checkInvariants(back, updateArrow(c, long.id, { up: true }), { strictLabels: true });
    const b = back.arrows.find((x) => x.id === long.id)!;
    expect([b.loop, b.up]).toEqual([true, true]);
    const D = back.boxes.find((x) => x.id === 'D')!;
    expect(b.points[0].y).toBeCloseTo(D.y + D.height + D.style.strokeWidth / 2, 6);
  });

  it('holds the rules on random charts with upward arrows, loops and label boxes', () => {
    let loops = 0;
    let downLoops = 0;
    let sides = 0;
    const loopEnds = { side: 0, edgeShared: 0 };
    const joins = { top: 0, bottom: 0 };
    for (let seed = 1; seed <= 300; seed++) {
      const c = randomFull(seed);
      const L = lay(c);
      loops += L.arrows.filter((a) => a.loop).length;
      downLoops += L.arrows.filter((a) => a.loop && !a.up).length;
      sides += L.pointers.length;
      const byId = new Map(L.boxes.map((b) => [b.id, b]));
      for (const a of L.arrows.filter((x) => x.loop)) {
        const [tail, head] = a.up ? [a.to, a.from] : [a.from, a.to];
        for (const [p, id] of [[a.points[0], tail], [a.points.at(-1)!, head]] as const) {
          const b = byId.get(id)!;
          const e = edgeOf(p, b);
          if (e === 'left' || e === 'right') loopEnds.side++;
          else if (Math.abs(p.x - b.cx) > 1e-6) loopEnds.edgeShared++;
        }
      }
      for (const j of L.joins) if (j.label) joins[j.edge]++;
      checkInvariants(L, c, { strictLabels: true });
    }
    // The generator really exercises the new parts.
    expect(loops).toBeGreaterThan(50);
    expect(downLoops).toBeGreaterThan(30);
    expect(sides).toBeGreaterThan(100);
    expect(loopEnds.side).toBeGreaterThan(30);
    expect(loopEnds.edgeShared).toBeGreaterThan(5);
    expect(joins.top).toBeGreaterThan(30);
    expect(joins.bottom).toBeGreaterThan(5);
  });
});

describe('lines leave boxes, never other lines', () => {
  const boxOf = (L: Layout, id: string) => L.boxes.find((b) => b.id === id)!;
  const start = (L: Layout, id: string) => L.arrows.find((a) => a.id === id)!.points[0];
  const headAt = (L: Layout, p: Pt) => L.heads.find((h) => Math.abs(h.x - p.x) < 1e-6 && Math.abs(h.y - p.y) < 1e-6);

  /** The chart in the user's screenshot: two feedback loops from Cortisol, which also has two arrows down. */
  const hpa = () => {
    let c = mk(
      [['Stress'], ['Hypothalamus'], ['Pituitary'], ['Adrenal'], ['Cortisol'], ['Glucose', 'Immune']],
      [
        ['Stress', 'Hypothalamus'],
        ['Hypothalamus', 'Pituitary'],
        ['Pituitary', 'Adrenal'],
        ['Adrenal', 'Cortisol'],
        ['Cortisol', 'Glucose'],
        ['Cortisol', 'Immune'],
      ],
    );
    c = updateArrow(c, 'Cortisol>Glucose', { kind: 'positive' });
    c = updateArrow(c, 'Cortisol>Immune', { kind: 'negative' });
    c = addUpArrow(c, 'Cortisol', 'Pituitary', 'negative', 'negative feedback');
    return addUpArrow(c, 'Cortisol', 'Hypothalamus', 'negative', 'negative feedback');
  };

  it('runs two lines out of one box side by side, the gap in the true middle', () => {
    const c = mk([['A'], ['B', 'C']], [['A', 'B'], ['A', 'C']]);
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const [b, cc] = [start(L, 'A>B').x, start(L, 'A>C').x];
    expect(cc - b).toBeCloseTo(METRICS.portGap, 6);
    expect((b + cc) / 2).toBeCloseTo(boxOf(L, 'A').cx, 6);
  });

  it('keeps the middle one of three lines straight, the others a gap either side', () => {
    const c = mk([['A'], ['B', 'C', 'D']], [['A', 'B'], ['A', 'C'], ['A', 'D']]);
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const A = boxOf(L, 'A');
    expect(L.arrows.find((a) => a.id === 'A>C')!.points.every((p) => Math.abs(p.x - A.cx) < 1e-6)).toBe(true);
    expect(start(L, 'A>B').x).toBeCloseTo(A.cx - METRICS.portGap, 6);
    expect(start(L, 'A>D').x).toBeCloseTo(A.cx + METRICS.portGap, 6);
  });

  it('runs lines heading the same way on their own runs, the further one higher, so none cross', () => {
    const c = mk([['A'], ['B', 'C', 'D', 'E']], [['A', 'B'], ['A', 'C'], ['A', 'D'], ['A', 'E']]);
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const run = (id: string) => L.arrows.find((a) => a.id === id)!.points[1].y;
    expect(run('A>B')).toBeLessThan(run('A>C'));
    expect(run('A>E')).toBeLessThan(run('A>D'));
    expect(run('A>B')).toBeCloseTo(run('A>E'), 6);
  });

  it('starts feedback lines from the side of a box whose bottom has lines, and ends them in the side of boxes whose top has one', () => {
    const c = hpa();
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const cort = boxOf(L, 'Cortisol');
    const toPit = L.arrows.find((a) => a.loop && a.from === 'Pituitary')!;
    const toHyp = L.arrows.find((a) => a.loop && a.from === 'Hypothalamus')!;
    for (const l of [toPit, toHyp]) expect(edgeOf(l.points[0], cort)).toBe('right');
    // The longer one runs outside and leaves lower, so they do not cross; the pair is centred on the side.
    expect(toHyp.points[1].x).toBeGreaterThan(toPit.points[1].x);
    expect(toHyp.points[0].y).toBeGreaterThan(toPit.points[0].y);
    expect((toHyp.points[0].y + toPit.points[0].y) / 2).toBeCloseTo(cort.y + cort.height / 2, 6);
    // Each ends in the middle of its box's side, in a red bar of its own.
    for (const [l, id] of [
      [toPit, 'Pituitary'],
      [toHyp, 'Hypothalamus'],
    ] as const) {
      const b = boxOf(L, id);
      const tip = l.points.at(-1)!;
      expect(edgeOf(tip, b)).toBe('right');
      expect(tip.y).toBeCloseTo(b.y + b.height / 2, 6);
      expect(headAt(L, tip)).toMatchObject({ dir: 'left', shape: 'bar', color: ARROW_COLORS.negative });
    }
    expect(L.joins).toHaveLength(0);
    // The green and red lines down from Cortisol keep their colours right from the box.
    for (const [id, kind] of [
      ['Cortisol>Glucose', 'positive'],
      ['Cortisol>Immune', 'negative'],
    ] as const) {
      const p = start(L, id);
      const seg = L.segments.find((s) => s.x1 === s.x2 && Math.abs(s.x1 - p.x) < 1e-6 && Math.abs(Math.min(s.y1, s.y2) - p.y) < 1e-6)!;
      expect(seg.color).toBe(ARROW_COLORS[kind]);
    }
  });

  it('keeps a lone feedback line in the middle of a free edge', () => {
    let c = mk([['A'], ['B'], ['C']], [['A', 'B'], ['B', 'C']]);
    c = addUpArrow(c, 'C', 'A', 'negative', '');
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const loop = L.arrows.find((a) => a.loop)!;
    expect(edgeOf(loop.points[0], boxOf(L, 'C'))).toBe('bottom');
    expect(loop.points[0].x).toBeCloseTo(boxOf(L, 'C').cx, 6);
    expect(edgeOf(loop.points.at(-1)!, boxOf(L, 'A'))).toBe('top');
    expect(loop.points.at(-1)!.x).toBeCloseTo(boxOf(L, 'A').cx, 6);
  });

  it('uses a place of its own on the edge when another box is in the way of the side', () => {
    let c = mk([['A'], ['B'], ['L', 'M', 'R'], ['Z']], [['A', 'B'], ['B', 'L'], ['B', 'M'], ['B', 'R'], ['M', 'Z']]);
    c = addUpArrow(c, 'M', 'A', 'negative', '');
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const M = boxOf(L, 'M');
    const loop = L.arrows.find((a) => a.loop)!;
    expect(edgeOf(loop.points[0], M)).toBe('bottom');
    expect(Math.abs(loop.points[0].x - M.cx)).toBeGreaterThanOrEqual(METRICS.portGap - 1e-6);
    // The line straight down to Z keeps the middle.
    expect(start(L, 'M>Z').x).toBeCloseTo(M.cx, 6);
  });

  it('brings an arrow coming up into the middle of a box, with the line going down out of it beside it', () => {
    const c = updateArrow(mk([['A'], ['B', 'C']], [['A', 'B'], ['A', 'C']]), 'A>C', { up: true });
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const A = boxOf(L, 'A');
    const tip = L.arrows.find((a) => a.id === 'A>C')!.points.at(-1)!;
    expect(edgeOf(tip, A)).toBe('bottom');
    expect(tip.x).toBeCloseTo(A.cx, 6);
    expect(tip.x - start(L, 'A>B').x).toBeGreaterThanOrEqual(METRICS.portGap - 1e-6);
  });
});

describe('joined lines', () => {
  const merge = () =>
    join(mk(
      [['Hypoglycaemia', 'Stress'], ['Glucagon', 'Adrenaline'], ['Glycogenolysis']],
      [
        ['Hypoglycaemia', 'Glucagon', 'α-cells'],
        ['Stress', 'Adrenaline', 'SNS'],
        ['Glucagon', 'Glycogenolysis', 'cAMP'],
        ['Adrenaline', 'Glycogenolysis', 'β2'],
      ],
    ), 'Glycogenolysis');

  it('labels the stretch where two arrows join, and colours it', () => {
    const c = updateJoin(merge(), 'Glycogenolysis', { label: 'synergy', kind: 'positive' });
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    expect(L.joins).toHaveLength(1);
    const j = L.joins[0];
    const box = L.boxes.find((b) => b.id === 'Glycogenolysis')!;
    expect(j.label!.lines).toEqual(['synergy']);
    expect(j.label!.symbol?.kind).toBe('positive');
    // Still centred between its two parents.
    const cx = (id: string) => L.boxes.find((b) => b.id === id)!.cx;
    expect(box.cx).toBeCloseTo((cx('Glucagon') + cx('Adrenaline')) / 2, 6);
    // Each arrow keeps its own label beside its own stretch, out of its parent.
    const own = (id: string) => L.arrows.find((a) => a.id === id)!.label!;
    expect(own('Glucagon>Glycogenolysis').lineX).toBeCloseTo(cx('Glucagon'), 6);
    expect(own('Adrenaline>Glycogenolysis').lineX).toBeCloseTo(cx('Adrenaline'), 6);
    // Unlabelled, the joined stretch is still there to tap, drawn as before.
    const plain = lay(merge());
    expect(plain.joins).toHaveLength(1);
    expect(plain.joins[0].label).toBeUndefined();
    expect(plain.segments.every((s) => s.color === ARROW_COLORS.default)).toBe(true);
  });

  it("puts an arrow's own label above its run when both its ends are shared", () => {
    let c = mk(
      [['Insulin', 'Cortisol'], ['Muscle', 'Liver', 'Fat']],
      [
        ['Insulin', 'Muscle', 'GLUT4'],
        ['Insulin', 'Liver', 'glycogen synthase'],
        ['Cortisol', 'Liver', 'gluconeogenesis'],
        ['Cortisol', 'Fat', 'lipolysis'],
      ],
    );
    c = updateJoin(join(c, 'Liver'), 'Liver', { label: 'net balance' });
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const liver = L.boxes.find((b) => b.id === 'Liver')!;
    const runY = L.arrows.find((a) => a.id === 'Insulin>Liver')!.points[1].y;
    const own = (id: string) => L.arrows.find((a) => a.id === id)!.label!;
    // Beside the corner into the Liver, on each parent's side, above the runs.
    expect(own('Insulin>Liver')).toMatchObject({ side: 'left', lineX: liver.cx });
    expect(own('Cortisol>Liver')).toMatchObject({ side: 'right', lineX: liver.cx });
    expect(own('Insulin>Liver').y + own('Insulin>Liver').height).toBeLessThan(runY);
    expect(L.joins[0].label!.y).toBeGreaterThan(runY);
  });

  it('brings an arrow from around the outside into the side of the box, not into the line above it', () => {
    let c = mk([['A'], ['B', 'C'], ['D'], ['E']], [['A', 'B'], ['A', 'C'], ['B', 'D'], ['C', 'D'], ['D', 'E']]);
    c = join(join(addArrow(c, 'A', 'E'), 'D'), 'E');
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const long = L.arrows.find((a) => a.loop)!;
    const E = L.boxes.find((b) => b.id === 'E')!;
    expect(['left', 'right']).toContain(edgeOf(long.points.at(-1)!, E));
    // Only the two arrows into D join.
    expect(L.joins.map((j) => j.boxId)).toEqual(['D']);
    // A joined-line label saved there before has no joined line to sit on, so it goes.
    const saved: Chart = { ...c, rows: c.rows.map((r) => ({ ...r, boxes: r.boxes.map((b) => (b.id === 'E' ? { ...b, join: { label: 'both needed', kind: 'negative' as const } } : b)) })) };
    expect(normalize(saved).rows[3].boxes[0].join).toBeUndefined();
  });

  it('labels upward arrows joining under a box', () => {
    let c = mk([['Hypothalamus'], ['Pituitary'], ['Cortisol', 'Aldosterone']], [['Hypothalamus', 'Pituitary'], ['Pituitary', 'Cortisol'], ['Pituitary', 'Aldosterone']]);
    c = updateArrow(c, 'Pituitary>Cortisol', { up: true });
    c = updateArrow(c, 'Pituitary>Aldosterone', { up: true });
    c = updateJoin(join(c, 'Pituitary'), 'Pituitary', { label: 'combined feedback', kind: 'negative' });
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const j = L.joins[0];
    expect(j.edge).toBe('bottom');
    const p = L.boxes.find((b) => b.id === 'Pituitary')!;
    expect(j.label!.y).toBeGreaterThan(p.y + p.height);
    expect(L.heads.find((h) => h.dir === 'up')!.color).toBe(ARROW_COLORS.negative);
  });
});

describe('arrows apart', () => {
  /** Where the arrows pointing at a box meet its edge, left to right. */
  const tips = (L: Layout, id: string) =>
    L.arrows
      .filter((a) => (a.up ? a.from : a.to) === id)
      .map((a) => a.points.at(-1)!)
      .sort((p, q) => p.x - q.x);
  const gaps = (pts: Pt[]) => pts.slice(1).map((p, i) => p.x - pts[i].x);
  const box = (L: Layout, id: string) => L.boxes.find((b) => b.id === id)!;

  it('spaces arrows into one box apart unless it joins them', () => {
    const c = mk([['A', 'B'], ['C']], [['A', 'C'], ['B', 'C']]);
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    expect(L.joins).toHaveLength(0);
    const C = box(L, 'C');
    const [p, q] = tips(L, 'C');
    expect(p.x).toBeCloseTo(C.cx - APART_GAP.start / 2, 6);
    expect(q.x).toBeCloseTo(C.cx + APART_GAP.start / 2, 6);
    expect(lay(setJoined(c, 'C', true)).joins).toHaveLength(1);
  });

  it('spaces two arrows the chosen gap apart, either side of the middle, instead of joining them', () => {
    const c = setApart(mk([['A', 'B'], ['C']], [['A', 'C'], ['B', 'C']]), 'C', 30);
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    expect(L.joins).toHaveLength(0);
    const C = box(L, 'C');
    const [p, q] = tips(L, 'C');
    expect(p.x).toBeCloseTo(C.cx - 15, 6);
    expect(q.x).toBeCloseTo(C.cx + 15, 6);
    expect(edgeOf(p, C)).toBe('top');
    expect(edgeOf(q, C)).toBe('top');
    // One arrowhead each.
    expect(L.heads.filter((h) => h.dir === 'down' && Math.abs(h.y - p.y) < 1e-6)).toHaveLength(2);
  });

  it('spaces three or more arrows at equal gaps around the middle', () => {
    for (const n of [3, 4]) {
      const tops = Array.from({ length: n }, (_, i) => `P${i}`);
      const c = setApart(mk([tops, ['C']], tops.map((t) => [t, 'C'] as [string, string])), 'C', 22);
      const L = lay(c);
      checkInvariants(L, c, { strictLabels: true });
      const ts = tips(L, 'C');
      expect(ts).toHaveLength(n);
      for (const g of gaps(ts)) expect(g).toBeCloseTo(22, 6);
      expect((ts[0].x + ts[n - 1].x) / 2).toBeCloseTo(box(L, 'C').cx, 6);
    }
  });

  it('keeps the arrows on the box when the gap is wider than it, still equally spaced', () => {
    const c = setApart(mk([['A', 'B', 'D'], ['C']], [['A', 'C'], ['B', 'C'], ['D', 'C']]), 'C', 500);
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const C = box(L, 'C');
    const ts = tips(L, 'C');
    expect(ts[0].x).toBeGreaterThan(C.x);
    expect(ts[2].x).toBeLessThan(C.x + C.width);
    const [g1, g2] = gaps(ts);
    expect(g1).toBeCloseTo(g2, 6);
    expect(g1).toBeGreaterThan(METRICS.portGap);
  });

  it('never puts arrowheads closer than they can be drawn, whatever gap is chosen', () => {
    let c = setApart(mk([['A', 'B', 'D'], ['C']], [['A', 'C'], ['B', 'C'], ['D', 'C']]), 'C', 1);
    c = updateArrow(c, 'B>C', { kind: 'negative' });
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const [g1, g2] = gaps(tips(L, 'C'));
    expect(g1).toBeCloseTo(g2, 6);
    // Room for two inhibition bars side by side.
    expect(g1).toBeGreaterThanOrEqual(2 * METRICS.barHalf + METRICS.portClear - 1e-6);
  });

  it('spaces upward arrows under a box the same way', () => {
    let c = mk([['Hypothalamus'], ['Pituitary'], ['Cortisol', 'Aldosterone']], [['Hypothalamus', 'Pituitary'], ['Pituitary', 'Cortisol'], ['Pituitary', 'Aldosterone']]);
    c = updateArrow(c, 'Pituitary>Cortisol', { up: true });
    c = updateArrow(c, 'Pituitary>Aldosterone', { up: true });
    c = setApart(c, 'Pituitary', 40);
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    expect(L.joins).toHaveLength(0);
    const P = box(L, 'Pituitary');
    // The two from below; the one from above still comes into the top.
    const ts = tips(L, 'Pituitary').filter((t) => edgeOf(t, P) === 'bottom');
    expect(ts).toHaveLength(2);
    expect(ts[0].x).toBeCloseTo(P.cx - 20, 6);
    expect(ts[1].x).toBeCloseTo(P.cx + 20, 6);
  });

  it('keeps a joined-line label while the arrows are apart, without drawing it, and brings it back when they join again', () => {
    let c = setJoined(mk([['A', 'B'], ['C']], [['A', 'C'], ['B', 'C']]), 'C', true);
    c = updateJoin(c, 'C', { label: 'together', kind: 'positive' });
    c = setApart(c, 'C', 30);
    const L = lay(c);
    expect(L.joins).toHaveLength(0);
    expect(normalize(c).rows[1].boxes[0].join).toEqual({ label: 'together', kind: 'positive' });
    expect(L.segments.every((s) => s.color === ARROW_COLORS.default)).toBe(true);
    const back = setJoined(c, 'C', true);
    expect(lay(back).joins[0].label!.lines).toEqual(['together']);
  });

  it('holds the rules on random charts with arrows apart', () => {
    for (let seed = 1; seed <= 200; seed++) {
      let c = randomFull(seed);
      const rand = rng(seed * 31 + 7);
      for (const b of c.rows.flatMap((r) => r.boxes)) if (rand() < 0.6) c = setApart(c, b.id, 8 + Math.floor(rand() * 60));
      checkInvariants(lay(c), c, { strictLabels: false });
    }
  });
});

/**
 * Every edge of a chart box that only one line points into, where that line
 * does not come into the edge's middle: "box|edge: where it comes in". A line
 * from a flow chart beside an arrow, drawn once the chart is laid out, may
 * come in beside the middle when a line leaving the box is there already.
 */
function loneHeadsOffMiddle(L: Layout): string[] {
  const tips = [
    ...L.arrows.map((a) => a.points.at(-1)!),
    ...L.joins.map((j) => j.points[1]),
    ...L.links.filter((k) => !k.toArrow).map((k) => k.points.at(-1)!),
  ];
  const tails = L.arrows.map((a) => a.points[0]);
  const bad: string[] = [];
  for (const b of L.boxes) {
    if (b.row < 0) continue;
    const h = b.style.strokeWidth / 2;
    for (const e of ['top', 'bottom', 'left', 'right'] as const) {
      const on: Pt[] = [];
      for (const t of tips) if (edgeOf(t, b) === e && !on.some((p) => Math.hypot(p.x - t.x, p.y - t.y) < 1e-6)) on.push(t);
      if (on.length !== 1) continue;
      const [t] = on;
      const mid = {
        top: { x: b.cx, y: b.y - h },
        bottom: { x: b.cx, y: b.y + b.height + h },
        left: { x: b.x - h, y: b.y + b.height / 2 },
        right: { x: b.x + b.width + h, y: b.y + b.height / 2 },
      }[e];
      const off = e === 'top' || e === 'bottom' ? t.x - mid.x : t.y - mid.y;
      if (Math.abs(off) < 1e-6) continue;
      const link = L.links.some((k) => Math.hypot(k.points.at(-1)!.x - t.x, k.points.at(-1)!.y - t.y) < 1e-6);
      if (link && tails.some((p) => Math.hypot(p.x - mid.x, p.y - mid.y) < 1e-6)) continue;
      bad.push(`${b.id}|${e}: ${off.toFixed(1)} from the middle`);
    }
  }
  return bad;
}

describe('a lone arrow into an edge', () => {
  const box = (L: Layout, id: string) => L.boxes.find((b) => b.id === id)!;
  const tip = (L: Layout, id: string) => L.arrows.find((a) => a.id === id)!.points.at(-1)!;

  it('comes into the middle of the top edge, with a line going up out of it moved aside', () => {
    const c = updateArrow(mk([['P', 'Q'], ['C']], [['P', 'C'], ['Q', 'C']]), 'Q>C', { up: true });
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const C = box(L, 'C');
    expect(edgeOf(tip(L, 'P>C'), C)).toBe('top');
    expect(tip(L, 'P>C').x).toBeCloseTo(C.cx, 6);
    const up = L.arrows.find((a) => a.id === 'Q>C')!.points[0];
    expect(up.x - C.cx).toBeGreaterThanOrEqual(METRICS.portGap - 1e-6);
  });

  it('keeps two arrows into the bottom apart when the box joins the ones into its top', () => {
    let c = mk([['A', 'B'], ['C'], ['D', 'E']], [['A', 'C'], ['B', 'C'], ['C', 'D'], ['C', 'E']]);
    c = updateArrow(updateArrow(c, 'C>D', { up: true }), 'C>E', { up: true });
    c = join(c, 'C');
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    expect(L.joins.map((j) => j.edge)).toEqual(['top']);
    const C = box(L, 'C');
    const [p, q] = [tip(L, 'C>D'), tip(L, 'C>E')].sort((u, v) => u.x - v.x);
    expect(edgeOf(p, C)).toBe('bottom');
    expect(p.x).toBeCloseTo(C.cx - APART_GAP.start / 2, 6);
    expect(q.x).toBeCloseTo(C.cx + APART_GAP.start / 2, 6);
  });

  it('comes into the middle of the edge it points at, wherever it comes from, on random charts', () => {
    const bad: string[] = [];
    for (let seed = 1; seed <= 300; seed++) {
      const c = randomFull(seed);
      const L = lay(c);
      for (const m of loneHeadsOffMiddle(L)) bad.push(`seed ${seed}: ${m}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('normalize', () => {
  it('groups boxes under their parents so arrows do not cross', () => {
    let c = emptyChart();
    c = addChildBox(c, 'n1', 'A').chart; // n2
    c = addChildBox(c, 'n1', 'B').chart; // n3
    c = addChildBox(c, 'n2', 'A1').chart; // n4
    c = addChildBox(c, 'n3', 'B1').chart; // n5
    c = addChildBox(c, 'n2', 'A2').chart; // n6
    expect(c.rows[2].boxes.map((b) => b.text)).toEqual(['A1', 'A2', 'B1']);
    expect(normalize(c)).toBe(c);
  });

  it('settles in one call, however deep the reordering goes', () => {
    const c = mk(
      [['P', 'Q'], ['a', 'b'], ['Y', 'X', 'Z'], ['V', 'W', 'U'], ['K', 'L', 'M2']],
      [
        ['Q', 'a'], ['P', 'b'], ['a', 'Y'], ['a', 'X'], ['b', 'X'], ['b', 'Z'],
        ['Y', 'V'], ['Y', 'W'], ['X', 'W'], ['X', 'U'], ['V', 'K'], ['V', 'L'], ['W', 'L'], ['W', 'M2'],
      ],
    );
    const n = normalize(c);
    expect(normalize(n)).toBe(n);
    for (let seed = 1; seed <= 200; seed++) {
      const once = normalize(randomDag(seed));
      expect(normalize(once)).toBe(once);
    }
  });

  it('keeps a box that loses its parent where it was', () => {
    const c = mk([['A'], ['B', 'X'], ['C', 'W', 'Y']], [['A', 'B'], ['B', 'C'], ['B', 'W'], ['X', 'Y']]);
    expect(order(normalize(c))).toEqual([['A'], ['B', 'X'], ['C', 'W', 'Y']]);
    expect(order(removeArrow(c, 'B>W'))).toEqual([['A'], ['B', 'X'], ['C', 'W', 'Y']]);
  });

  it('keeps arrows that skip rows, and drops ones within a row or from a lower box', () => {
    let c = emptyChart();
    c = addChildBox(c, 'n1', 'A').chart;
    c = addChildBox(c, 'n2', 'B').chart;
    const extra = (from: string, to: string) => ({ id: `${from}${to}`, from, to, kind: 'default', label: '' }) as Arrow;
    const skip = { ...c, arrows: [...c.arrows, extra('n1', 'n3')] };
    expect(normalize(skip).arrows.length).toBe(3);
    const bad = { ...c, arrows: [...c.arrows, extra('n3', 'n1'), extra('n2', 'n2')] };
    expect(normalize(bad).arrows.length).toBe(2);
  });

  it('adds a sibling under the same parent', () => {
    let c = emptyChart();
    c = addChildBox(c, 'n1', 'A').chart;
    const res = addBoxToRow(c, 1, 'B');
    expect(res.chart.arrows.some((a) => a.from === 'n1' && a.to === res.boxId)).toBe(true);
  });
});

describe('row insertion and removal', () => {
  const chain = () => {
    let c = updateBoxText(emptyChart(), 'n1', 'A');
    c = addChildBox(c, 'n1', 'B').chart;
    c = addChildBox(c, 'n2', 'C').chart;
    c = updateArrow(c, c.arrows[1].id, { kind: 'positive', label: 'more' });
    return c;
  };
  const edges = (c: Chart) => {
    const t = new Map(c.rows.flatMap((r) => r.boxes).map((b) => [b.id, b.text]));
    return c.arrows.map((a) => `${t.get(a.from)}->${t.get(a.to)}:${a.kind}:${a.label}`).sort();
  };

  it('routes arrows through an inserted row', () => {
    const res = insertRowAbove(chain(), 2);
    const c = updateBoxText(res.chart, res.boxId, 'X');
    expect(c.rows.map((r) => r.boxes.map((b) => b.text))).toEqual([['A'], ['B'], ['X'], ['C']]);
    expect(edges(c)).toEqual(['A->B:default:', 'B->X:default:', 'X->C:positive:more']);
  });

  it('points a new top row at the old top', () => {
    const res = insertRowAbove(chain(), 0);
    const c = updateBoxText(res.chart, res.boxId, 'X');
    expect(edges(c)).toContain('X->A:default:');
  });

  it('joins the rows around a removed row', () => {
    expect(edges(removeRow(chain(), 1))).toEqual(['A->C:positive:more']);
    expect(edges(removeBox(chain(), 'n2'))).toEqual(['A->C:positive:more']);
  });
});

describe('arrow ends and line styles', () => {
  const tipAt = (L: Layout, id: string) => L.arrows.find((a) => a.id === id)!.points.at(-1)!;
  const headAt = (L: Layout, p: { x: number; y: number }) =>
    L.heads.find((h) => Math.abs(h.x - p.x) < 1e-6 && Math.abs(h.y - p.y) < 1e-6)!;

  it('ends an inhibiting (red) arrow in a flat bar, others in an arrowhead', () => {
    let c = mk([['A'], ['B', 'C']], [['A', 'B'], ['A', 'C']]);
    c = updateArrow(c, 'A>B', { kind: 'negative' });
    c = updateArrow(c, 'A>C', { kind: 'positive' });
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    expect(headAt(L, tipAt(L, 'A>B'))).toMatchObject({ shape: 'bar', color: ARROW_COLORS.negative });
    expect(headAt(L, tipAt(L, 'A>C'))).toMatchObject({ shape: 'arrow', color: ARROW_COLORS.positive });
    // The red line runs up to the bar, closer to the box than an arrowhead's base.
    const lineEnd = (id: string) => {
      const tip = tipAt(L, id);
      return Math.max(...L.segments.filter((s) => s.x1 === s.x2 && Math.abs(s.x1 - tip.x) < 1e-6).map((s) => Math.max(s.y1, s.y2)));
    };
    const B = tipAt(L, 'A>B');
    expect(B.y - lineEnd('A>B')).toBeLessThan(METRICS.arrowLen / 2);
    expect(tipAt(L, 'A>C').y - lineEnd('A>C')).toBeCloseTo(METRICS.arrowLen, 6);
    // The bar is drawn across the line, short of the box.
    const scene = buildScene(L);
    const bar = scene.groups[0].prims.find(
      (p) => p.tag === 'line' && p.attrs.y1 === p.attrs.y2 && p.attrs.stroke === ARROW_COLORS.negative && Number(p.attrs.x2) - Number(p.attrs.x1) > 10,
    );
    expect(bar).toBeDefined();
    expect(Number(bar!.attrs.y1)).toBeLessThan(B.y);
    // An upward red arrow and a red label box arrow end in bars too.
    let u = updateArrow(c, 'A>B', { up: true });
    u = addSideBox(u, 'A>C', 'Note').chart;
    u = { ...u, sideBoxes: u.sideBoxes!.map((s) => ({ ...s, kind: 'negative' as const })) };
    const U = lay(u);
    expect(U.heads.find((h) => h.dir === 'up')!.shape).toBe('bar');
    expect(headAt(U, U.pointers[0].points[1]).shape).toBe('bar');
  });

  it('shares one black arrowhead where red and green arrows meet, and a red joined line ends in a bar', () => {
    let c = join(mk([['A', 'B'], ['C']], [['A', 'C'], ['B', 'C']]), 'C');
    c = updateArrow(c, 'A>C', { kind: 'negative' });
    c = updateArrow(c, 'B>C', { kind: 'positive' });
    const L = lay(c);
    expect(L.heads).toHaveLength(1);
    expect(L.heads[0]).toMatchObject({ shape: 'arrow', color: ARROW_COLORS.default });
    const J = lay(updateJoin(c, 'C', { label: '', kind: 'negative' }));
    expect(J.heads[0]).toMatchObject({ shape: 'bar', color: ARROW_COLORS.negative });
  });

  it('draws dashed, dotted and thick lines, and a shared stretch only when all agree', () => {
    let c = mk([['A'], ['B', 'C']], [['A', 'B'], ['A', 'C']]);
    c = updateArrow(c, 'A>B', { line: { dash: 'dashed' } });
    c = updateArrow(c, 'A>C', { line: { dash: 'dotted', width: 3.6 } });
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const segsOf = (id: string) => {
      const tip = tipAt(L, id);
      return L.segments.filter((s) => s.x1 === s.x2 && Math.abs(s.x1 - tip.x) < 1e-6);
    };
    expect(segsOf('A>B').every((s) => s.dash === 'dashed' && s.width === undefined)).toBe(true);
    expect(segsOf('A>C').every((s) => s.dash === 'dotted' && s.width === 3.6)).toBe(true);
    // Each leaves A on a line of its own, so each keeps its look right from the box.
    const A = L.boxes.find((b) => b.id === 'A')!;
    const stems = L.segments.filter((s) => s.x1 === s.x2 && Math.min(s.y1, s.y2) < A.y + A.height + 2);
    expect(stems.map((s) => s.dash).sort()).toEqual(['dashed', 'dotted']);
    // The thick arrow's head is bigger.
    expect(headAt(L, tipAt(L, 'A>C')).width).toBe(3.6);
    const prims = buildScene(L).groups[0].prims;
    expect(prims.some((p) => p.attrs['stroke-dasharray'] && p.attrs['stroke-linecap'] === 'round')).toBe(true);
    expect(prims.some((p) => p.attrs['stroke-dasharray'] && p.attrs['stroke-linecap'] === 'butt')).toBe(true);
    // Both dashed: the shared stem is dashed too.
    const both = updateArrow(c, 'A>C', { line: { dash: 'dashed' } });
    const B = lay(both);
    expect(B.segments.every((s) => s.dash === 'dashed')).toBe(true);
    // Setting the normal look again removes the style.
    const plain = updateArrow(both, 'A>B', { line: { width: 1.6 } });
    expect(plain.arrows.find((a) => a.id === 'A>B')!.line).toBeUndefined();
  });
});

describe('categories', () => {
  it('fills boxes with their category colour and adds a legend below the chart', () => {
    let c = sampleChart();
    const a = addCategory(c, 'Physiology');
    const b = addCategory(a.chart, 'A category with a much longer name than the others');
    const unused = addCategory(b.chart, 'Unused');
    c = unused.chart;
    const ids = c.rows.flatMap((r) => r.boxes).map((x) => x.id);
    c = setBoxCategory(c, ids[0], a.id);
    c = setBoxCategory(c, ids[1], b.id);
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    expect(L.boxes.find((x) => x.id === ids[0])!.style.fill).toBe(c.categories![0].color);
    expect(L.boxes.find((x) => x.id === ids[2])!.style.fill).toBe('#ffffff');
    const lg = L.legend!;
    // Only categories with boxes, below everything, inside the canvas.
    expect(lg.items.map((i) => i.name)).toEqual(['Physiology', 'A category with a much longer name than the others']);
    const bottom = Math.max(...L.boxes.map((x) => x.y + x.height));
    expect(lg.y).toBeGreaterThan(bottom);
    expect(lg.y + lg.height).toBeLessThanOrEqual(L.height);
    expect(lg.x + lg.width).toBeLessThanOrEqual(L.width);
    const prims = buildScene(L).groups.find((g) => g.key === 'legend')!.prims;
    expect(prims.filter((p) => p.tag === 'text').map((p) => p.text)).toEqual(lg.items.map((i) => i.name));
    // No categories in use: no legend, and the same size as before.
    const none = lay(sampleChart());
    expect(none.legend).toBeUndefined();
    expect(lay(unused.chart).height).toBe(none.height);
  });
});

describe('two boxes joined both ways', () => {
  it('draws the arrow down straight and the one back up around the outside', () => {
    let c = mk([['A'], ['B', 'C']], [['A', 'B'], ['A', 'C']]);
    c = addUpArrow(c, 'B', 'A', 'negative', 'feedback');
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const down = L.arrows.find((a) => a.from === 'A' && a.to === 'B' && !a.up)!;
    const up = L.arrows.find((a) => a.from === 'A' && a.to === 'B' && a.up)!;
    expect(down.loop).toBeFalsy();
    expect(up.loop).toBe(true);
    // Out of the bottom of B, around the left (B is the left box), into the top of A.
    const box = (id: string) => L.boxes.find((b) => b.id === id)!;
    expect(Math.abs(up.points[0].y - (box('B').y + box('B').height))).toBeLessThan(1);
    expect(Math.abs(up.points.at(-1)!.y - box('A').y)).toBeLessThan(1);
    expect(up.points[2].x).toBeLessThan(Math.min(box('A').x, box('B').x));
    expect(up.label?.lines.join(' ')).toBe('feedback');
    expect(up.label!.x + 1).toBeLessThan(up.points[2].x);
  });
});

describe('label box chains', () => {
  it('grows chains outward from the label, a column per level, without overlaps', () => {
    let c = mk([['Stress'], ['Cortisol', 'Adrenaline'], ['Glucose', 'Heart rate']], [
      ['Stress', 'Cortisol', 'HPA axis'],
      ['Stress', 'Adrenaline', 'SNS'],
      ['Cortisol', 'Glucose', 'liver'],
      ['Adrenaline', 'Heart rate', 'beta 1'],
    ]);
    const add = (arrow: string, text: string, target?: string) => {
      const r = addSideBox(c, arrow, text, target);
      c = r.chart;
      return r.boxId;
    };
    const gr = add('Cortisol>Glucose', 'Glucocorticoid receptor');
    const ge = add('Cortisol>Glucose', 'Gene expression', gr);
    add('Cortisol>Glucose', 'PEPCK', ge);
    add('Cortisol>Glucose', 'Dexamethasone', gr);
    const bb = add('Adrenaline>Heart rate', 'Beta blockers');
    add('Adrenaline>Heart rate', 'Propranolol', bb);
    add('Adrenaline>Heart rate', 'Second note');
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const box = (t: string) => L.boxes.find((b) => b.lines.join(' ') === t)!;
    // Left half: columns grow to the left, one per level.
    expect(box('Glucocorticoid receptor').level).toBe(1);
    expect(box('PEPCK').level).toBe(3);
    expect(box('Gene expression').x + box('Gene expression').width).toBeLessThan(box('Glucocorticoid receptor').x);
    expect(box('PEPCK').x + box('PEPCK').width).toBeLessThan(box('Gene expression').x);
    // Same column for boxes of one level; a box sits level with the middle of its feeders.
    expect(box('Dexamethasone').x + box('Dexamethasone').width).toBeCloseTo(box('Gene expression').x + box('Gene expression').width, 6);
    const mid = (t: string) => box(t).y + box(t).height / 2;
    expect(mid('Glucocorticoid receptor')).toBeCloseTo((mid('Gene expression') + mid('Dexamethasone')) / 2, 6);
    // Two boxes pointing at one label: stacked, both arrows end at the label.
    const ptrs = L.pointers.filter((p) => p.arrowId === 'Adrenaline>Heart rate' && !p.target);
    expect(ptrs).toHaveLength(2);
    expect(ptrs[0].points.at(-1)).toEqual(ptrs[1].points.at(-1));
    // Moved a column further out, it keeps clear of everything.
    const far = shiftSideBoxLevel(c, gr, 2);
    const F = lay(far);
    checkInvariants(F, far, { strictLabels: true });
    expect(F.boxes.find((b) => b.id === gr)!.level).toBe(3);
  });

  it('holds the rules on random charts with chains', () => {
    for (let seed = 1; seed <= 120; seed++) {
      let c = randomFull(seed);
      const rand = rng(seed * 7 + 1);
      for (const sb of [...(c.sideBoxes ?? [])]) {
        if (rand() < 0.6) c = addSideBox(c, sb.arrowId, randomText(rand, 3), sb.id).chart;
        if (rand() < 0.3) c = addSideBox(c, sb.arrowId, randomText(rand, 2)).chart;
      }
      for (const sb of [...(c.sideBoxes ?? [])]) if (sb.target && rand() < 0.3) c = shiftSideBoxLevel(c, sb.id, 1);
      checkInvariants(lay(c), c, { strictLabels: false });
    }
  });
});

describe('arrow colours and hidden arrows', () => {
  it('draws an arrow, its head and its label in the colour set on it', () => {
    let c = mk([['A'], ['B', 'C']], [['A', 'B', 'acts on'], ['A', 'C']]);
    c = updateArrow(c, 'A>B', { color: '#1f6feb' });
    c = updateArrow(c, 'A>C', { kind: 'negative', color: '#8250df' });
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const ab = L.arrows.find((a) => a.id === 'A>B')!;
    expect(ab.color).toBe('#1f6feb');
    expect(ab.label!.color).toBe('#1f6feb');
    const tip = (id: string) => L.arrows.find((a) => a.id === id)!.points.at(-1)!;
    const head = (id: string) => L.heads.find((h) => Math.abs(h.x - tip(id).x) < 1e-6 && Math.abs(h.y - tip(id).y) < 1e-6)!;
    expect(head('A>B')).toMatchObject({ shape: 'arrow', color: '#1f6feb' });
    // A coloured inhibiting arrow keeps its flat end and its ⊖, in its own colour.
    expect(head('A>C')).toMatchObject({ shape: 'bar', color: '#8250df' });
    expect(L.arrows.find((a) => a.id === 'A>C')!.label!.symbol).toBeDefined();
    expect(L.segments.some((s) => s.color === '#1f6feb')).toBe(true);
    expect(L.segments.some((s) => s.color === '#8250df')).toBe(true);
    expect(L.segments.some((s) => s.color === ARROW_COLORS.negative)).toBe(false);
  });

  it('keeps a box in place under a hidden arrow and draws nothing for it', () => {
    const shown = mk([['A'], ['B', 'C', 'D']], [['A', 'B'], ['A', 'C', 'label'], ['A', 'D']]);
    const hidden = updateArrow(shown, 'A>C', { hidden: true });
    expect(hidden.arrows.find((a) => a.id === 'A>C')!.hidden).toBe(true);
    const L0 = lay(shown);
    const L = lay(hidden);
    checkInvariants(L, hidden, { strictLabels: true });
    expect(order(normalize(hidden))).toEqual([['A'], ['B', 'C', 'D']]);
    const cx = (l: Layout, id: string) => l.boxes.find((b) => b.id === id)!.cx;
    for (const id of ['A', 'B', 'C', 'D']) expect(cx(L, id) - cx(L, 'A')).toBeCloseTo(cx(L0, id) - cx(L0, 'A'), 6);
    expect(L.arrows.map((a) => a.id).sort()).toEqual(['A>B', 'A>D']);
    expect(L.heads).toHaveLength(2);
    // Showing it again brings the line back.
    const back = updateArrow(hidden, 'A>C', { hidden: false });
    expect(back.arrows.find((a) => a.id === 'A>C')!.hidden).toBeUndefined();
    expect(lay(back).arrows).toHaveLength(3);
  });

  it('does not count a hidden arrow as joining others', () => {
    let c = join(mk([['A', 'B'], ['C']], [['A', 'C'], ['B', 'C']]), 'C');
    c = updateJoin(c, 'C', { label: 'both' });
    expect(c.rows[1].boxes[0].join).toBeDefined();
    const h = normalize(updateArrow(c, 'B>C', { hidden: true }));
    expect(joinOf(indexChart(h), 'C')).toBeNull();
    expect(h.rows[1].boxes[0].join).toBeUndefined();
    expect(lay(h).joins).toHaveLength(0);
  });
});

describe('a box beside a box', () => {
  type Side = 'left' | 'right';
  /** `c` with a sideways arrow: `to` sits on that side of `from`. */
  const withSide = (c: Chart, from: string, to: string, side: Side, more: Partial<Arrow> = {}): Chart => ({
    ...c,
    arrows: [...c.arrows, { id: `${from}>${to}`, from, to, kind: 'default', label: '', side, ...more }],
  });
  const pair = (side: Side, more: Partial<Arrow> = {}) => withSide(mk([['A'], ['H', 'S']], [['A', 'H']]), 'H', 'S', side, more);
  const box = (l: Layout, id: string) => l.boxes.find((b) => b.id === id)!;
  const arrowOf = (l: Layout, id: string) => l.arrows.find((a) => a.id === id)!;
  const headAt = (l: Layout, p: Pt) => l.heads.find((h) => Math.abs(h.x - p.x) < 1e-6 && Math.abs(h.y - p.y) < 1e-6);

  it('sits in the row of its host, on its side, with room for the arrow between them', () => {
    for (const side of ['left', 'right'] as const) {
      const c = pair(side);
      const l = lay(c);
      const h = box(l, 'H');
      const s = box(l, 'S');
      expect(s.row).toBe(h.row);
      expect(s.y).toBe(h.y);
      const gap = side === 'right' ? s.x - (h.x + h.width) : h.x - (s.x + s.width);
      expect(gap).toBeGreaterThanOrEqual(METRICS.besideGap - 0.01);
      checkInvariants(l, c, { strictLabels: true });
    }
  });

  it('leaves the box above centred over the host, not over the pair', () => {
    const l = lay(pair('right'));
    expect(box(l, 'A').cx).toBeCloseTo(box(l, 'H').cx, 6);
  });

  it('is joined by a straight arrow between the facing sides, pointing at it', () => {
    const l = lay(pair('right'));
    const h = box(l, 'H');
    const s = box(l, 'S');
    const a = arrowOf(l, 'H>S');
    expect(a.beside).toBe('right');
    expect(a.points).toEqual([
      { x: h.x + h.width + h.style.strokeWidth / 2, y: h.y + h.height / 2 },
      { x: s.x - s.style.strokeWidth / 2, y: s.y + s.height / 2 },
    ]);
    expect(headAt(l, a.points[1])).toMatchObject({ dir: 'right', shape: 'arrow' });
    expect(l.heads.filter((hd) => hd.dir === 'right')).toHaveLength(1);
  });

  it('points back at the host when turned round, and left for a box on the left', () => {
    const back = lay(pair('right', { up: true }));
    const a = arrowOf(back, 'H>S');
    expect(a.up).toBe(true);
    expect(edgeOf(a.points[0], box(back, 'S'))).toBe('left');
    expect(edgeOf(a.points[1], box(back, 'H'))).toBe('right');
    expect(headAt(back, a.points[1])?.dir).toBe('left');
    const left = lay(pair('left'));
    const b = arrowOf(left, 'H>S');
    expect(b.beside).toBe('left');
    expect(edgeOf(b.points[0], box(left, 'H'))).toBe('left');
    expect(edgeOf(b.points[1], box(left, 'S'))).toBe('right');
    expect(headAt(left, b.points[1])?.dir).toBe('left');
  });

  it('ends in a flat bar when it inhibits, in its own colour and line', () => {
    const c = pair('right', { kind: 'negative', line: { dash: 'dashed' }, color: '#2563eb' });
    const l = lay(c);
    const a = arrowOf(l, 'H>S');
    expect(headAt(l, a.points[1])).toMatchObject({ dir: 'right', shape: 'bar', color: '#2563eb' });
    const seg = l.segments.find((s) => s.y1 === s.y2 && Math.abs(s.y1 - a.points[0].y) < 1e-6)!;
    expect(seg).toMatchObject({ color: '#2563eb', dash: 'dashed' });
    checkInvariants(l, c, { strictLabels: true });
  });

  it('draws nothing when it is hidden, and the box stays beside its host', () => {
    const c = pair('right', { hidden: true, label: 'not shown' });
    const l = lay(c);
    expect(l.arrows.map((a) => a.id)).toEqual(['A>H']);
    expect(l.heads).toHaveLength(1);
    expect(box(l, 'S').y).toBe(box(l, 'H').y);
    expect(box(l, 'S').x).toBeGreaterThanOrEqual(box(l, 'H').x + box(l, 'H').width + METRICS.hGap - 0.01);
    expect(box(l, 'A').cx).toBeCloseTo(box(l, 'H').cx, 6);
    checkInvariants(l, c, { strictLabels: true });
  });

  it('carries its label above the line, between the two boxes, which move apart for it', () => {
    for (const side of ['left', 'right'] as const) {
      const c = pair(side, { kind: 'positive', label: 'raises the set point' });
      const l = lay(c);
      const [lo, hi] = side === 'right' ? [box(l, 'H'), box(l, 'S')] : [box(l, 'S'), box(l, 'H')];
      const lb = arrowOf(l, 'H>S').label!;
      expect(lb.lines.join(' ')).toBe('raises the set point');
      expect(lb.symbol?.kind).toBe('positive');
      expect(lb.x).toBeGreaterThan(lo.x + lo.width);
      expect(lb.x + lb.width).toBeLessThan(hi.x);
      expect(lb.x + lb.width / 2).toBeCloseTo((lo.x + lo.width + hi.x) / 2, 6);
      expect(lb.y + lb.height).toBeLessThan(lo.y + lo.height / 2);
      // The symbol and the text stand inside the label's own space.
      expect(lb.symbol!.cx - lb.symbol!.r).toBeGreaterThanOrEqual(lb.x - 1e-6);
      expect(lb.textX).toBeGreaterThan(lb.symbol!.cx + lb.symbol!.r);
      expect(lb.textAnchor).toBe('start');
      checkInvariants(l, c, { strictLabels: true });
    }
  });

  it('keeps a tall label clear of the lines and labels above the row', () => {
    let c = pair('right', { label: 'one two three four five six seven eight nine ten eleven twelve thirteen' });
    c = { ...c, settings: { ...c.settings, maxLabelWidth: 70 } };
    c = { ...c, arrows: c.arrows.map((a) => (a.id === 'A>H' ? { ...a, label: 'a fairly long label of its own' } : a)) };
    // A line around the outside into the host, and one into the box beside it.
    c = { ...c, rows: [...c.rows, { id: 'r9', boxes: [{ id: 'Z', text: 'Z', style: {} }] }] };
    c = { ...c, arrows: [...c.arrows, { id: 'H>Z', from: 'H', to: 'Z', kind: 'default', label: '' }, { id: 'A>Z', from: 'A', to: 'Z', kind: 'default', label: '', up: true }, { id: 'A>S', from: 'A', to: 'S', kind: 'default', label: 'also' }] };
    const l = lay(c);
    const lb = arrowOf(l, 'H>S').label!;
    expect(lb.lines.length).toBeGreaterThan(3);
    expect(lb.y).toBeLessThan(box(l, 'H').y);
    checkInvariants(l, c, { strictLabels: true });
  });

  it('keeps what is under the host and what is under the box beside it apart, each centred over its own', () => {
    for (const side of ['left', 'right'] as const) {
      let c = mk([['H', 'S'], ['h1', 'h2', 'h3', 's1', 's2']], [['H', 'h1'], ['H', 'h2'], ['H', 'h3'], ['S', 's1'], ['S', 's2']]);
      c = withSide(c, 'H', 'S', side);
      const l = lay(c);
      checkInvariants(l, c, { strictLabels: true });
      expect(box(l, 'H').cx).toBeCloseTo(box(l, 'h2').cx, 6);
      expect(box(l, 'S').cx).toBeCloseTo((box(l, 's1').cx + box(l, 's2').cx) / 2, 6);
      if (side === 'right') expect(box(l, 's1').x).toBeGreaterThan(box(l, 'h3').x + box(l, 'h3').width);
      else expect(box(l, 's2').x + box(l, 's2').width).toBeLessThan(box(l, 'h1').x);
    }
  });

  it('goes on in a line, each box joined to the next', () => {
    let c = mk([['A'], ['H', 'S', 'T']], [['A', 'H']]);
    c = withSide(withSide(c, 'H', 'S', 'right', { label: 'then' }), 'S', 'T', 'right', { kind: 'negative' });
    const l = lay(c);
    checkInvariants(l, c, { strictLabels: true });
    expect(box(l, 'S').x).toBeGreaterThan(box(l, 'H').x);
    expect(box(l, 'T').x).toBeGreaterThan(box(l, 'S').x);
    expect(l.arrows.filter((a) => a.beside).map((a) => a.id)).toEqual(['H>S', 'S>T']);
  });

  it('is drawn in the picture: a line, an arrowhead and the label', () => {
    const scene = buildScene(lay(pair('right', { label: 'acts on' })));
    const label = scene.groups.find((g) => g.key === 'label-H>S')!;
    expect(label.ref).toEqual({ type: 'arrow', id: 'H>S' });
    expect(label.prims.some((p) => p.tag === 'text' && p.text === 'acts on')).toBe(true);
  });

  it('holds the rules for random charts with boxes beside boxes', () => {
    const kinds = ['default', 'positive', 'negative'] as const;
    for (let seed = 1; seed <= 150; seed++) {
      const rand = rng(seed * 31 + 7);
      let c = normalize(seed % 3 ? randomFull(seed) : randomDag(seed));
      const hosts = c.rows.flatMap((r) => r.boxes.map((b) => b.id)).filter(() => rand() < 0.35);
      let n = 0;
      for (const host of hosts) {
        const r = c.rows.findIndex((row) => row.boxes.some((b) => b.id === host));
        const id = `s${++n}`;
        const side: Side = rand() < 0.5 ? 'left' : 'right';
        c = { ...c, rows: c.rows.map((row, i) => (i === r ? { ...row, boxes: [...row.boxes, { id, text: randomText(rand, 4), style: {} }] } : row)) };
        c = withSide(c, host, id, side, {
          kind: kinds[Math.floor(rand() * 3)],
          label: rand() < 0.5 ? randomText(rand, 5) : '',
          ...(rand() < 0.3 ? { up: true as const } : {}),
          ...(rand() < 0.15 ? { hidden: true as const } : {}),
        });
        // Some go on in a line, some have boxes under them.
        if (rand() < 0.3) {
          const more = `s${++n}`;
          c = { ...c, rows: c.rows.map((row, i) => (i === r ? { ...row, boxes: [...row.boxes, { id: more, text: randomText(rand, 3), style: {} }] } : row)) };
          c = withSide(c, id, more, side, { label: rand() < 0.5 ? randomText(rand, 2) : '' });
        }
        if (rand() < 0.4) c = addChildBox(normalize(c), id, randomText(rand, 4)).chart;
      }
      c = normalize(c);
      const l = lay(c);
      expect(l.arrows.filter((a) => a.beside).length, `seed ${seed}`).toBe(c.arrows.filter((a) => a.side && !a.hidden).length);
      checkInvariants(l, c, { strictLabels: false });
    }
  });
});

describe('a flow chart beside an arrow', () => {
  /** `c` with a flow chart beside arrow `arrowId`: rows of texts, each box pointing down at the next row's first. */
  const withChart = (c: Chart, arrowId: string, rows: string[][]): Chart => {
    const made = addSideChart(c, arrowId).chart;
    const view = sideChartView(made, arrowId)!;
    const ids = rows.map((r, i) => r.map((_, j) => (i === 0 && j === 0 ? view.rows[0].boxes[0].id : `x${i}${j}`)));
    const next: Chart = {
      ...view,
      rows: rows.map((r, i) => ({ id: `q${i}`, boxes: r.map((text, j) => ({ id: ids[i][j], text, style: {} })) })),
      arrows: ids.slice(1).map((r, i) => ({ id: `y${i}`, from: ids[i][0], to: r[0], kind: 'default' as const, label: '' })),
    };
    return withSideChartView(made, arrowId, next);
  };
  const histamine = () =>
    mk([['Histamine'], ['H1 receptor'], ['Itch']], [
      ['Histamine', 'H1 receptor', 'binds'],
      ['H1 receptor', 'Itch', 'sensory nerves'],
    ]);
  const inside = (r: Rect, f: Rect, pad: number) => r.x >= f.x + pad - 1e-6 && r.y >= f.y + pad - 1e-6 && r.x + r.width <= f.x + f.width - pad + 1e-6 && r.y + r.height <= f.y + f.height - pad + 1e-6;
  const headAt = (l: Layout, p: Pt) => l.heads.find((h) => Math.abs(h.x - p.x) < 1e-6 && Math.abs(h.y - p.y) < 1e-6);
  /** Frames stand clear of the main chart's boxes and labels, and no line of the main chart runs through one. */
  const framesClear = (l: Layout) => {
    const labels = [...l.arrows, ...l.joins].flatMap((a) => (a.label ? [a.label] : []));
    for (const s of l.sideCharts) {
      for (const b of l.boxes) expect(overlaps(s.frame, b), `frame of ${s.arrowId} and ${b.id}`).toBe(false);
      for (const lb of labels) expect(overlaps(s.frame, lb), `frame of ${s.arrowId} and label of ${lb.arrowId}`).toBe(false);
      for (const t of l.sideCharts) if (t !== s) expect(overlaps(s.frame, t.frame)).toBe(false);
      for (const seg of unionSegments([...l.arrows, ...l.pointers])) expect(segHitsRect(seg, s.frame, 0.5), `a line runs through the frame of ${s.arrowId}`).toBe(false);
      expect(s.frame.x).toBeGreaterThanOrEqual(0);
      expect(s.frame.y).toBeGreaterThanOrEqual(0);
      expect(s.frame.x + s.frame.width).toBeLessThanOrEqual(l.width + 0.01);
      expect(s.frame.y + s.frame.height).toBeLessThanOrEqual(l.height + 0.01);
    }
  };

  it('stands in a frame beyond the label, with an arrow from the frame to the label', () => {
    const c = withChart(histamine(), 'Histamine>H1 receptor', [['Antihistamine'], ['Blocks the H1 receptor']]);
    const l = lay(c);
    checkInvariants(l, c, { strictLabels: true });
    framesClear(l);
    expect(l.sideCharts).toHaveLength(1);
    const s = l.sideCharts[0];
    expect(s.arrowId).toBe('Histamine>H1 receptor');
    // Its own boxes and arrow, inside the frame.
    expect(s.layout.boxes.map((b) => b.lines.join(' '))).toEqual(['Antihistamine', 'Blocks the H1 receptor']);
    for (const b of s.layout.boxes) expect(inside(b, s.frame, 4), `${b.id} inside its frame`).toBe(true);
    for (const seg of s.layout.segments) expect(inside({ x: Math.min(seg.x1, seg.x2), y: Math.min(seg.y1, seg.y2), width: Math.abs(seg.x1 - seg.x2), height: Math.abs(seg.y1 - seg.y2) }, s.frame, 4)).toBe(true);
    expect(s.layout.arrows).toHaveLength(1);
    // Beyond the label, on its side.
    const label = l.arrows.find((a) => a.id === s.arrowId)!.label!;
    if (label.side === 'right') expect(s.frame.x).toBeGreaterThan(label.x + label.width);
    else expect(s.frame.x + s.frame.width).toBeLessThan(label.x);
    // A short arrow from the middle of the frame's near side to the label.
    const ptr = l.pointers.find((p) => p.arrowId === s.arrowId)!;
    const [tail, tip] = [ptr.points[0], ptr.points.at(-1)!];
    expect(tail.y).toBeCloseTo(s.frame.y + s.frame.height / 2, 6);
    expect(Math.abs(tail.x - (label.side === 'right' ? s.frame.x : s.frame.x + s.frame.width))).toBeLessThan(1.01);
    expect(headAt(l, tip)!.dir).toBe(label.side === 'right' ? 'left' : 'right');
  });

  it('makes room when it is taller than the gap between the rows', () => {
    const c = withChart(histamine(), 'Histamine>H1 receptor', [['One'], ['Two'], ['Three'], ['Four']]);
    const l = lay(c);
    checkInvariants(l, c, { strictLabels: true });
    framesClear(l);
    const s = l.sideCharts[0];
    const top = l.boxes.find((b) => b.id === 'Histamine')!;
    const below = l.boxes.find((b) => b.id === 'H1 receptor')!;
    expect(s.frame.y).toBeGreaterThanOrEqual(top.y + top.height);
    expect(s.frame.y + s.frame.height).toBeLessThanOrEqual(below.y);
  });

  it('stands with the note boxes of its arrow, each pointing at the label', () => {
    let c = withChart(histamine(), 'Histamine>H1 receptor', [['Antihistamine']]);
    c = addSideBox(c, 'Histamine>H1 receptor', 'Mast cells').chart;
    const l = lay(c);
    checkInvariants(l, c, { strictLabels: true });
    framesClear(l);
    const ptrs = l.pointers.filter((p) => p.arrowId === 'Histamine>H1 receptor' && !p.target);
    expect(ptrs).toHaveLength(2);
    expect(ptrs[0].points.at(-1)).toEqual(ptrs[1].points.at(-1));
  });

  it('is drawn beside a line that runs round the outside of the chart too', () => {
    let c = mk([['A'], ['B'], ['C']], [['A', 'B'], ['B', 'C']]);
    c = addUpArrow(c, 'C', 'A', 'negative', 'feedback');
    const loop = c.arrows.find((a) => a.up && a.from === 'A')!.id;
    c = withChart(c, loop, [['Drug'], ['Effect']]);
    const l = lay(c);
    checkInvariants(l, c, { strictLabels: false });
    framesClear(l);
    expect(l.sideCharts.map((s) => s.arrowId)).toEqual([loop]);
  });

  it('draws arrows from its boxes into boxes and lines of the main chart', () => {
    const made = withChart(histamine(), 'Histamine>H1 receptor', [['Antihistamine'], ['Sedation']]);
    const own = sideChartView(made, 'Histamine>H1 receptor')!.rows.map((r) => r.boxes[0].id);
    let c = addSideLink(made, 'Histamine>H1 receptor', { from: own[1], to: 'Itch', kind: 'positive' });
    c = addSideLink(c, 'Histamine>H1 receptor', { from: own[0], to: 'H1 receptor>Itch', toArrow: true, kind: 'negative' });
    const l = lay(c);
    checkInvariants(l, c, { strictLabels: true });
    framesClear(l);
    expect(l.links).toHaveLength(2);
    const s = l.sideCharts[0];
    const ownBox = (id: string) => s.layout.boxes.find((b) => b.id === id)!;
    const labels = [...l.arrows, ...l.joins].flatMap((a) => (a.label ? [a.label] : []));
    for (const k of l.links) {
      const from = ownBox(k.from);
      expect(edgeOf(k.points[0], from), `${k.id} leaves its box`).not.toBeNull();
      for (let i = 0; i + 1 < k.points.length; i++) {
        const [p, q] = [k.points[i], k.points[i + 1]];
        expect(Math.abs(p.x - q.x) < 1e-6 || Math.abs(p.y - q.y) < 1e-6).toBe(true);
        const seg = { x1: p.x, y1: p.y, x2: q.x, y2: q.y };
        for (const b of [...l.boxes, ...s.layout.boxes]) expect(segHitsRect(seg, b, 1), `${k.id} runs through ${b.id}`).toBe(false);
        for (const lb of [...labels, ...s.layout.arrows.flatMap((a) => (a.label ? [a.label] : []))]) expect(segHitsRect(seg, lb, 0), `${k.id} runs through a label`).toBe(false);
      }
      const tip = k.points.at(-1)!;
      expect(headAt(l, tip)?.shape).toBe(k.kind === 'negative' ? 'bar' : 'arrow');
      expect(headAt(l, tip)?.color).toBe(ARROW_COLORS[k.kind]);
    }
    // Into the box: through an edge of its own, not where the main arrow comes in.
    const toBox = l.links.find((k) => !k.toArrow)!;
    const itch = l.boxes.find((b) => b.id === 'Itch')!;
    const tipEdge = edgeOf(toBox.points.at(-1)!, itch);
    expect(tipEdge).not.toBeNull();
    const main = l.arrows.find((a) => a.id === 'H1 receptor>Itch')!.points.at(-1)!;
    expect(Math.hypot(toBox.points.at(-1)!.x - main.x, toBox.points.at(-1)!.y - main.y)).toBeGreaterThanOrEqual(METRICS.portGap);
    // Into the line: across it, ending just short of it, between its ends and clear of its label.
    const toLine = l.links.find((k) => k.toArrow)!;
    const line = l.arrows.find((a) => a.id === 'H1 receptor>Itch')!;
    const tip = toLine.points.at(-1)!;
    const before = toLine.points.at(-2)!;
    expect(before.y).toBeCloseTo(tip.y, 6);
    const lx = line.points[0].x;
    expect(line.points.every((p) => Math.abs(p.x - lx) < 1e-6)).toBe(true);
    expect(Math.abs(tip.x - lx)).toBeLessThan(4);
    expect(Math.abs(tip.x - lx)).toBeGreaterThan(0.5);
    expect(tip.y).toBeGreaterThan(line.points[0].y + METRICS.arrowLen);
    expect(tip.y).toBeLessThan(line.points.at(-1)!.y - METRICS.arrowLen);
    const lb = line.label!;
    expect(tip.y < lb.y - 2 || tip.y > lb.y + lb.height + 2).toBe(true);
  });

  it('is drawn in its frame, beneath the lines, and a tap on it names its arrow', () => {
    const made = withChart(histamine(), 'Histamine>H1 receptor', [['Antihistamine'], ['Sedation']]);
    const own = sideChartView(made, 'Histamine>H1 receptor')!.rows.map((r) => r.boxes[0].id);
    const c = addSideLink(made, 'Histamine>H1 receptor', { from: own[1], to: 'Itch', kind: 'positive' });
    const scene = buildScene(lay(c));
    const keys = scene.groups.map((g) => g.key);
    const frame = scene.groups.find((g) => g.under)!;
    expect(frame.ref).toEqual({ type: 'beside', id: 'Histamine>H1 receptor' });
    expect(keys.indexOf(frame.key)).toBeLessThan(keys.indexOf('lines'));
    const texts = (g: { prims: { text?: string }[] }) => g.prims.flatMap((p) => (p.text ? [p.text] : []));
    const boxes = scene.groups.filter((g) => g.ref?.type === 'beside' && g.ref.part && texts(g).length);
    expect(boxes.map((g) => [(g.ref as { part?: string }).part, texts(g).join(' ')])).toEqual([
      [own[0], 'Antihistamine'],
      [own[1], 'Sedation'],
    ]);
    // Keys are all different, and nothing of the flow chart is taken for a box or arrow of the main chart.
    expect(new Set(keys).size).toBe(keys.length);
    expect(scene.groups.filter((g) => g.ref?.type === 'box').map((g) => g.ref!.id)).toEqual(['Histamine', 'H1 receptor', 'Itch']);
  });

  /** The runs of a link as segments. */
  const linkSegs = (pts: Pt[]) => pts.slice(1).map((q, i) => ({ x1: pts[i].x, y1: pts[i].y, x2: q.x, y2: q.y }));

  it('reaches a box far down the chart without running through the boxes between', () => {
    const chain = mk([['A'], ['B'], ['C'], ['D'], ['E']], [['A', 'B'], ['B', 'C'], ['C', 'D'], ['D', 'E']]);
    for (const target of ['E', 'D', 'C']) {
      const made = withChart(chain, 'A>B', [['Drug'], ['Enzyme']]);
      const own = sideChartView(made, 'A>B')!.rows.map((r) => r.boxes[0].id);
      const c = addSideLink(made, 'A>B', { from: own[1], to: target, kind: 'positive' });
      const l = lay(c);
      expect(l.links).toHaveLength(1);
      for (const b of l.boxes) {
        if (b.id === target) continue;
        for (const seg of linkSegs(l.links[0].points)) expect(segHitsRect(seg, b, 0.5), `the link to ${target} runs through ${b.id}`).toBe(false);
      }
    }
  });

  it('sends its arrows into the chart around boxes and labels, beside random arrows', () => {
    const through: string[] = [];
    for (let seed = 1; seed <= 80; seed++) {
      let c = randomFull(seed);
      const rand = rng(seed * 7 + 3);
      const free = c.arrows.filter((a) => !a.side && !a.hidden);
      if (!free.length) continue;
      const a = free[Math.floor(rand() * free.length)];
      c = withChart(c, a.id, [['Side drug'], ['Side effect']]);
      const own = sideChartView(c, a.id)!.rows.map((r) => r.boxes[0].id);
      const boxes = c.rows.flatMap((r) => r.boxes);
      for (const from of own) c = addSideLink(c, a.id, { from, to: boxes[Math.floor(rand() * boxes.length)].id, kind: 'positive' });
      const l = lay(c);
      const labels = [...l.arrows, ...l.joins].flatMap((x) => (x.label ? [x.label] : []));
      for (const k of l.links) {
        for (const seg of linkSegs(k.points)) {
          for (const b of l.boxes) if (b.id !== k.to && segHitsRect(seg, b, 0.5)) through.push(`seed ${seed}: ${k.from} → ${k.to} through ${b.id}`);
          for (const lb of labels) if (segHitsRect(seg, lb, 0.5)) through.push(`seed ${seed}: ${k.from} → ${k.to} through the label of ${lb.arrowId}`);
        }
      }
    }
    expect(through).toEqual([]);
  });

  it('brings an arrow into the middle of an edge no other line points into', () => {
    const bad: string[] = [];
    for (let seed = 1; seed <= 80; seed++) {
      let c = randomFull(seed);
      const rand = rng(seed * 7 + 3);
      const free = c.arrows.filter((a) => !a.side && !a.hidden);
      if (!free.length) continue;
      const a = free[Math.floor(rand() * free.length)];
      c = withChart(c, a.id, [['Side drug'], ['Side effect']]);
      const own = sideChartView(c, a.id)!.rows.map((r) => r.boxes[0].id);
      const boxes = c.rows.flatMap((r) => r.boxes);
      for (const from of own) c = addSideLink(c, a.id, { from, to: boxes[Math.floor(rand() * boxes.length)].id, kind: 'positive' });
      for (const m of loneHeadsOffMiddle(lay(c))) bad.push(`seed ${seed}: ${m}`);
    }
    expect(bad).toEqual([]);
  });

  it('routes its arrows quickly, once the chart is laid out', () => {
    // Ten rows of three boxes, and three flow charts of three boxes, each with three arrows into the chart far away.
    let c = mk(
      Array.from({ length: 10 }, (_, r) => [0, 1, 2].map((i) => `B${r}${i}`)),
      Array.from({ length: 9 }, (_, r) => [0, 1, 2].map((i) => [`B${r}${i}`, `B${r + 1}${i}`, r % 2 ? 'acts on' : ''] as [string, string, string])).flat(),
    );
    for (const [aid, targets] of [
      ['B10>B20', ['B90', 'B52', 'B71>B81']],
      ['B41>B51', ['B02', 'B92', 'B30>B40']],
      ['B72>B82', ['B00', 'B11', 'B21>B31']],
    ] as const) {
      c = withChart(c, aid, [['Side one'], ['Side two'], ['Side three']]);
      const own = sideChartView(c, aid)!.rows.map((r) => r.boxes[0].id);
      targets.forEach((t, i) => (c = addSideLink(c, aid, { from: own[i], to: t, toArrow: t.includes('>'), kind: 'positive' })));
    }
    const noLinks: Chart = { ...c, arrows: c.arrows.map((a) => (a.sideChart ? { ...a, sideChart: { ...a.sideChart, links: undefined } } : a)) };
    const time = (x: Chart) => {
      lay(structuredClone(x));
      const t = performance.now();
      for (let i = 0; i < 4; i++) lay(structuredClone(x));
      return (performance.now() - t) / 4;
    };
    expect(lay(c).links).toHaveLength(9);
    const [withLinks, without] = [time(c), time(noLinks)];
    expect(withLinks, `${withLinks.toFixed(1)} ms with the arrows, ${without.toFixed(1)} ms without`).toBeLessThan(without * 3 + 15);
  });

  it('holds the rules beside random arrows', () => {
    for (let seed = 1; seed <= 60; seed++) {
      let c = randomFull(seed);
      const rand = rng(seed * 13 + 5);
      const free = c.arrows.filter((a) => !a.side && !a.hidden);
      for (const a of free) {
        if (rand() > 0.3) continue;
        const n = 1 + Math.floor(rand() * 3);
        c = withChart(c, a.id, Array.from({ length: n }, () => [randomText(rand, 2)]));
      }
      const l = lay(c);
      checkInvariants(l, c, { strictLabels: false });
      framesClear(l);
    }
  });
});
