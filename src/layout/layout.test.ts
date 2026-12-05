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
  setBoxCategory,
  shiftSideBoxLevel,
  updateArrow,
  updateBoxText,
  updateJoin,
} from '../model/ops';
import { ARROW_COLORS, type Arrow, type Chart } from '../model/types';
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

  const bottomMid = (b: Rect & { cx: number; style: { strokeWidth: number } }) => ({ x: b.cx, y: b.y + b.height + b.style.strokeWidth / 2 });
  const topMid = (b: Rect & { cx: number; style: { strokeWidth: number } }) => ({ x: b.cx, y: b.y - b.style.strokeWidth / 2 });
  const headAt = (p: { x: number; y: number }, dir: string) =>
    layout.heads.some((h) => Math.abs(h.x - p.x) < 1e-6 && Math.abs(h.y - p.y) < 1e-6 && h.dir === dir);
  for (const a of layout.arrows) {
    const upper = byId.get(a.from)!;
    const lower = byId.get(a.to)!;
    const first = a.points[0];
    const last = a.points[a.points.length - 1];
    // Down: bottom-middle of the higher box to top-middle of the lower one.
    // Up between neighbouring rows: the reverse. Across rows: bottom of the
    // tail box, around the outside, into the top of the head box.
    const [tailBox, headBox] = a.up ? [lower, upper] : [upper, lower];
    const [tail, tip, dir] = a.loop
      ? [bottomMid(tailBox), topMid(headBox), 'down']
      : !a.up
        ? [bottomMid(upper), topMid(lower), 'down']
        : [topMid(lower), bottomMid(upper), 'up'];
    expect(first.x).toBeCloseTo(tail.x, 6);
    expect(first.y).toBeCloseTo(tail.y, 6);
    expect(last.x).toBeCloseTo(tip.x, 6);
    expect(last.y).toBeCloseTo(tip.y, 6);
    expect(headAt(last, dir), `arrowhead of ${a.id}`).toBe(true);
    // Only horizontal and vertical runs; first and last runs are vertical.
    for (let i = 0; i + 1 < a.points.length; i++) {
      const p = a.points[i];
      const q = a.points[i + 1];
      expect(Math.abs(p.x - q.x) < 1e-6 || Math.abs(p.y - q.y) < 1e-6).toBe(true);
    }
    expect(a.points[1].x).toBeCloseTo(first.x, 6);
    expect(a.points[a.points.length - 2].x).toBeCloseTo(last.x, 6);
    if (a.loop) {
      // The channel runs outside every row box.
      const cx = a.points[2].x;
      const outside = rowBoxes.every((b) => cx < b.x - 1) || rowBoxes.every((b) => cx > b.x + b.width + 1);
      expect(outside, `loop ${a.id} runs outside the chart`).toBe(true);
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
    const want = j.edge === 'top' ? topMid(box) : bottomMid(box);
    expect(tip.x).toBeCloseTo(want.x, 6);
    expect(tip.y).toBeCloseTo(want.y, 6);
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
    // Leaves A's bottom, enters D's top.
    expect(a.points[0].y).toBeCloseTo(box('A').y + box('A').height + box('A').style.strokeWidth / 2, 6);
    expect(a.points[5].y).toBeCloseTo(box('D').y - box('D').style.strokeWidth / 2, 6);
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
    const joins = { top: 0, stub: 0, bottom: 0 };
    for (let seed = 1; seed <= 300; seed++) {
      const c = randomFull(seed);
      const L = lay(c);
      loops += L.arrows.filter((a) => a.loop).length;
      downLoops += L.arrows.filter((a) => a.loop && !a.up).length;
      sides += L.pointers.length;
      const idx = indexChart(normalize(c));
      for (const j of L.joins) {
        if (!j.label) continue;
        if (j.edge === 'bottom') joins.bottom++;
        else if (joinOf(idx, j.boxId)!.arrows.some((a) => idx.loops.includes(a))) joins.stub++;
        else joins.top++;
      }
      checkInvariants(L, c, { strictLabels: true });
    }
    // The generator really exercises the new parts.
    expect(loops).toBeGreaterThan(50);
    expect(downLoops).toBeGreaterThan(30);
    expect(sides).toBeGreaterThan(100);
    expect(joins.top).toBeGreaterThan(30);
    expect(joins.stub).toBeGreaterThan(10);
    expect(joins.bottom).toBeGreaterThan(5);
  });
});

describe('joined lines', () => {
  const merge = () =>
    mk(
      [['Hypoglycaemia', 'Stress'], ['Glucagon', 'Adrenaline'], ['Glycogenolysis']],
      [
        ['Hypoglycaemia', 'Glucagon', 'α-cells'],
        ['Stress', 'Adrenaline', 'SNS'],
        ['Glucagon', 'Glycogenolysis', 'cAMP'],
        ['Adrenaline', 'Glycogenolysis', 'β2'],
      ],
    );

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
    c = updateJoin(c, 'Liver', { label: 'net balance' });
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

  it('labels arrows joining just above a box, coming around the outside', () => {
    let c = mk([['A'], ['B', 'C'], ['D'], ['E']], [['A', 'B'], ['A', 'C'], ['B', 'D'], ['C', 'D'], ['D', 'E']]);
    c = addArrow(c, 'A', 'E');
    c = updateJoin(c, 'E', { label: 'both needed', kind: 'negative' });
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const j = L.joins.find((x) => x.boxId === 'E')!;
    const long = L.arrows.find((a) => a.loop)!;
    // Between the lane coming in and the box.
    const E = L.boxes.find((b) => b.id === 'E')!;
    expect(j.label!.y).toBeGreaterThan(long.points[4].y);
    expect(j.label!.y + j.label!.height).toBeLessThan(E.y);
    expect(L.heads.find((h) => Math.abs(h.x - E.cx) < 1e-6 && Math.abs(h.y - j.points[1].y) < 1e-6)!.color).toBe(ARROW_COLORS.negative);
    // A taller label makes room for itself.
    const tall = updateJoin(c, 'E', { label: 'both needed at the same time for this to happen at all' });
    const T = lay(tall);
    checkInvariants(T, tall, { strictLabels: true });
    expect(T.joins.find((x) => x.boxId === 'E')!.label!.lines.length).toBeGreaterThan(1);
  });

  it('labels upward arrows joining under a box', () => {
    let c = mk([['Hypothalamus'], ['Pituitary'], ['Cortisol', 'Aldosterone']], [['Hypothalamus', 'Pituitary'], ['Pituitary', 'Cortisol'], ['Pituitary', 'Aldosterone']]);
    c = updateArrow(c, 'Pituitary>Cortisol', { up: true });
    c = updateArrow(c, 'Pituitary>Aldosterone', { up: true });
    c = updateJoin(c, 'Pituitary', { label: 'combined feedback', kind: 'negative' });
    const L = lay(c);
    checkInvariants(L, c, { strictLabels: true });
    const j = L.joins[0];
    expect(j.edge).toBe('bottom');
    const p = L.boxes.find((b) => b.id === 'Pituitary')!;
    expect(j.label!.y).toBeGreaterThan(p.y + p.height);
    expect(L.heads.find((h) => h.dir === 'up')!.color).toBe(ARROW_COLORS.negative);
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
    let c = mk([['A', 'B'], ['C']], [['A', 'C'], ['B', 'C']]);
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
    // The stem out of A is shared by both: they differ, so it is plain.
    const A = L.boxes.find((b) => b.id === 'A')!;
    const stem = L.segments.find((s) => s.x1 === s.x2 && Math.abs(s.x1 - A.cx) < 1e-6 && Math.min(s.y1, s.y2) < A.y + A.height + 2)!;
    expect(stem.dash).toBeUndefined();
    expect(stem.width).toBeUndefined();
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
