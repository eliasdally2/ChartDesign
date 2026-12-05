import { describe, expect, it } from 'vitest';
import { normalize } from '../model/graph';
import {
  addArrow,
  addBoxToRow,
  addChildBox,
  emptyChart,
  insertRowAbove,
  removeArrow,
  removeBox,
  removeRow,
  sampleChart,
  updateArrow,
  updateBoxText,
} from '../model/ops';
import type { Arrow, ArrowKind, Chart } from '../model/types';
import { computeLayout, METRICS, type Layout } from './layout';
import { approxMeasure } from './text';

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

  // Same width and height within a row; no overlaps within a row.
  const rows = new Map<number, typeof layout.boxes>();
  for (const b of layout.boxes) rows.set(b.row, [...(rows.get(b.row) ?? []), b]);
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

  for (const a of layout.arrows) {
    const src = byId.get(a.from)!;
    const dst = byId.get(a.to)!;
    const first = a.points[0];
    const last = a.points[a.points.length - 1];
    // Leaves the middle of the bottom edge, enters the middle of the top edge.
    expect(first.x).toBeCloseTo(src.cx, 6);
    expect(first.y).toBeCloseTo(src.y + src.height + src.style.strokeWidth / 2, 6);
    expect(last.x).toBeCloseTo(dst.cx, 6);
    expect(last.y).toBeCloseTo(dst.y - dst.style.strokeWidth / 2, 6);
    // Only horizontal and vertical runs; first and last runs are vertical.
    for (let i = 0; i + 1 < a.points.length; i++) {
      const p = a.points[i];
      const q = a.points[i + 1];
      expect(Math.abs(p.x - q.x) < 1e-6 || Math.abs(p.y - q.y) < 1e-6).toBe(true);
    }
    expect(a.points[1].x).toBeCloseTo(first.x, 6);
    expect(a.points[a.points.length - 2].x).toBeCloseTo(last.x, 6);
  }
  for (const s of layout.segments) expect(s.x1 === s.x2 || s.y1 === s.y2).toBe(true);

  // Lines never cut through a box.
  for (const s of layout.segments) for (const b of layout.boxes) expect(segHitsRect(s, b, 1)).toBe(false);

  const labels = layout.arrows.flatMap((a) => (a.label ? [a.label] : []));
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
  }
  // Everything is inside the canvas.
  for (const b of layout.boxes) {
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(layout.width + 0.01);
  }
  for (const l of labels) {
    expect(l.x).toBeGreaterThanOrEqual(0);
    expect(l.x + l.width).toBeLessThanOrEqual(layout.width + 0.01);
  }
  expect(layout.boxes.length).toBe(chart.rows.reduce((n, r) => n + r.boxes.length, 0));
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const WORDS = 'renin angiotensin aldosterone cortisol increased decreased secretion receptor hepatic renal output via the of and'.split(' ');

function randomText(rand: () => number, maxWords: number) {
  const n = 1 + Math.floor(rand() * maxWords);
  return Array.from({ length: n }, () => WORDS[Math.floor(rand() * WORDS.length)]).join(' ');
}

/** Random tree (each box has one parent). */
function randomTree(seed: number): Chart {
  const rand = rng(seed);
  let c = updateBoxText(emptyChart(), 'n1', randomText(rand, 5));
  const total = 2 + Math.floor(rand() * 14);
  for (let i = 0; i < total; i++) {
    const all = c.rows.flatMap((r) => r.boxes);
    const parent = all[Math.floor(rand() * all.length)];
    const res = addChildBox(c, parent.id, randomText(rand, 6));
    c = res.chart;
    const kinds: ArrowKind[] = ['default', 'positive', 'negative'];
    const arrow = c.arrows.find((a) => a.to === res.boxId)!;
    c = updateArrow(c, arrow.id, {
      kind: kinds[Math.floor(rand() * 3)],
      label: rand() < 0.5 ? randomText(rand, 4) : '',
    });
  }
  return c;
}

/** Random layered graph with merges. */
function randomDag(seed: number): Chart {
  const rand = rng(seed);
  let c = randomTree(seed);
  for (let r = 1; r < c.rows.length; r++) {
    for (const b of c.rows[r].boxes) {
      if (rand() < 0.3) {
        const above = c.rows[r - 1].boxes;
        const p = above[Math.floor(rand() * above.length)];
        c = addArrow(c, p.id, b.id, 'default', rand() < 0.3 ? 'via x' : '');
      }
    }
  }
  return c;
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

  it('drops arrows that skip a row', () => {
    let c = emptyChart();
    c = addChildBox(c, 'n1', 'A').chart;
    c = addChildBox(c, 'n2', 'B').chart;
    const bad = { ...c, arrows: [...c.arrows, { id: 'x', from: 'n1', to: 'n3', kind: 'default', label: '' } as Arrow] };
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
