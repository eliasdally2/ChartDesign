import { describe, expect, it } from 'vitest';
import { computeLayout, type Layout } from '../layout/layout';
import { approxMeasure } from '../layout/text';
import { fromMermaid, toMermaid } from '../mermaid/mermaid';
import { indexChart, normalize } from './graph';
import { boxKey } from './nl';
import { outline } from './outline';
import { isSampleText, PRESETS, presetChart } from './presets';
import type { Arrow, Chart } from './types';

const get = (id: string): Chart => {
  const c = presetChart(id);
  if (!c) throw new Error(`no preset ${id}`);
  return c;
};
const boxes = (c: Chart) => c.rows.flatMap((r) => r.boxes);
const sizes = (c: Chart) => c.rows.map((r) => r.boxes.length);
const rowOf = (c: Chart, id: string) => c.rows.findIndex((r) => r.boxes.some((b) => b.id === id));
const idOf = (c: Chart, text: string) => boxes(c).find((b) => b.text === text)!.id;
/** An arrow the way it points: the texts of its tail and its head. */
const pointing = (c: Chart, a: Arrow) => {
  const text = (id: string) => boxes(c).find((b) => b.id === id)!.text;
  return a.up ? `${text(a.to)} > ${text(a.from)}` : `${text(a.from)} > ${text(a.to)}`;
};
const cx = (l: Layout, id: string) => l.boxes.find((b) => b.id === id)!.cx;
const what = (c: Chart) => ({
  rows: c.rows.map((r) => r.boxes.map((b) => b.text)),
  arrows: c.arrows.map((a) => ({ from: a.from, to: a.to, kind: a.kind, label: a.label, up: !!a.up, side: a.side })),
});

describe('the presets', () => {
  it('are the three shapes asked for, and more for medicine', () => {
    const ids = PRESETS.map((p) => p.id);
    expect(ids.slice(0, 3)).toEqual(['flow', 'split', 'meeting']);
    expect(ids).toEqual(expect.arrayContaining(['causes', 'feedback', 'decision', 'drug', 'cycle']));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('each say what they are and what they are good for', () => {
    for (const p of PRESETS) {
      expect(p.name.trim(), p.id).not.toBe('');
      expect(p.use.trim().length, p.id).toBeGreaterThan(20);
    }
    expect(new Set(PRESETS.map((p) => p.name)).size).toBe(PRESETS.length);
  });

  it('give a new chart each time, so one chart never changes another', () => {
    const a = get('flow');
    const b = get('flow');
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(a.settings).not.toBe(b.settings);
    expect(presetChart('no such preset')).toBeUndefined();
  });

  it('know their own sample text, box by box, until it is typed over', () => {
    for (const p of PRESETS) for (const b of boxes(get(p.id))) expect(isSampleText(b.id, b.text), `${p.id} ${b.text}`).toBe(true);
    const c = get('feedback');
    const [first, second] = boxes(c);
    expect(isSampleText(first.id, 'Thalamus')).toBe(false);
    expect(isSampleText(first.id, '')).toBe(false);
    // The same word in another place is the writer's own.
    expect(isSampleText('n99', first.text)).toBe(false);
    expect(isSampleText(second.id, 'Drug')).toBe(false);
  });

  describe.each(PRESETS.map((p) => [p.id]))('%s', (id) => {
    const c = get(id);

    it('is a chart the app keeps as it is', () => {
      expect(normalize(c)).toEqual(c);
      expect(c.version).toBe(1);
      expect(c.name).toBe('Untitled flowchart');
    });

    it('has a box text for every box, each one different', () => {
      const texts = boxes(c).map((b) => b.text);
      expect(texts.every((t) => t.trim())).toBe(true);
      expect(new Set(texts.map(boxKey)).size).toBe(texts.length);
      expect(new Set(boxes(c).map((b) => b.id)).size).toBe(texts.length);
    });

    it('joins every box to another', () => {
      const idx = indexChart(c);
      for (const b of boxes(c)) {
        const joined = c.arrows.some((a) => a.from === b.id || a.to === b.id);
        expect(joined, b.text).toBe(true);
        expect(idx.boxById.get(b.id)).toBeDefined();
      }
    });

    it('is listed box for box', () => {
      expect(outline(c).map((it) => it.box.id).sort()).toEqual(boxes(c).map((b) => b.id).sort());
    });

    it('comes back from its Mermaid code', () => {
      expect(what(fromMermaid(toMermaid(c)).chart)).toEqual(what(c));
    });

    it('is drawn with every arrow, and no box on another', () => {
      const l = computeLayout(c, approxMeasure);
      expect(l.arrows.map((a) => a.id).sort()).toEqual(c.arrows.map((a) => a.id).sort());
      const laid = l.boxes.filter((b) => b.row >= 0);
      for (const a of laid)
        for (const b of laid)
          if (a.id < b.id) expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height, `${a.id} on ${b.id}`).toBe(false);
    });
  });

  it('flow: one start, and every arrow points down to the next row', () => {
    const c = get('flow');
    expect(sizes(c)[0]).toBe(1);
    expect(sizes(c).some((n) => n > 1)).toBe(true);
    for (const a of c.arrows) {
      expect(a.up, a.id).toBeUndefined();
      expect(a.side, a.id).toBeUndefined();
      expect(rowOf(c, a.to) - rowOf(c, a.from), a.id).toBe(1);
    }
  });

  it('split: it spreads out row by row, then comes back to one box', () => {
    const c = get('split');
    expect(sizes(c)).toEqual([1, 2, 4, 2, 1]);
    for (const a of c.arrows) {
      expect(a.up, a.id).toBeUndefined();
      expect(rowOf(c, a.to) - rowOf(c, a.from), a.id).toBe(1);
    }
    // Every box but the first has an arrow in, every box but the last an arrow out.
    const idx = indexChart(c);
    const last = c.rows.length - 1;
    for (const b of boxes(c)) {
      const r = rowOf(c, b.id);
      expect(idx.incoming.get(b.id)!.length > 0, b.text).toBe(r > 0);
      expect(idx.outgoing.get(b.id)!.length > 0, b.text).toBe(r < last);
    }
  });

  it('split: drawn as a mirror image about the midline, widest in the middle', () => {
    const c = get('split');
    const l = computeLayout(c, approxMeasure);
    const mid = cx(l, c.rows[0].boxes[0].id);
    expect(cx(l, c.rows[4].boxes[0].id)).toBeCloseTo(mid, 3);
    const spread = c.rows.map((r) => {
      const xs = r.boxes.map((b) => cx(l, b.id));
      xs.forEach((x, i) => expect(x + xs[xs.length - 1 - i], r.id).toBeCloseTo(2 * mid, 3));
      return xs[xs.length - 1] - xs[0];
    });
    expect(spread[1]).toBeGreaterThan(0);
    expect(spread[2]).toBeGreaterThan(spread[1]);
    expect(spread[3]).toBeLessThan(spread[2]);
  });

  it('meeting: one chart runs down, one runs up, into the same boxes halfway', () => {
    const c = get('meeting');
    expect(sizes(c)).toEqual([1, 2, 2, 2, 1]);
    const shared = c.rows[2].boxes.map((b) => b.id);
    for (const a of c.arrows) {
      expect(rowOf(c, a.to) - rowOf(c, a.from), a.id).toBe(1);
      // Above the shared boxes the arrows point down, below them up.
      expect(!!a.up, pointing(c, a)).toBe(rowOf(c, a.from) >= 2);
    }
    for (const id of shared) {
      const into = c.arrows.filter((a) => (a.up ? a.from : a.to) === id);
      expect(into.map((a) => !!a.up).sort(), id).toEqual([false, true]);
    }
    const l = computeLayout(c, approxMeasure);
    expect(cx(l, c.rows[4].boxes[0].id)).toBeCloseTo(cx(l, c.rows[0].boxes[0].id), 3);
  });

  it('causes: several boxes into one, and several out of it', () => {
    const c = get('causes');
    expect(sizes(c)).toEqual([3, 1, 3]);
    const idx = indexChart(c);
    const middle = c.rows[1].boxes[0].id;
    expect(idx.incoming.get(middle)!.length).toBe(3);
    expect(idx.outgoing.get(middle)!.length).toBe(3);
  });

  it('feedback: the end of the chain inhibits its start, around the outside', () => {
    const c = get('feedback');
    const back = c.arrows.filter((a) => a.up);
    expect(back.length).toBeGreaterThan(0);
    expect(back.every((a) => a.kind === 'negative')).toBe(true);
    const lastRow = c.rows.length - 1;
    expect(back.every((a) => rowOf(c, a.to) === lastRow)).toBe(true);
    expect(back.some((a) => rowOf(c, a.from) === 0)).toBe(true);
  });

  it('decision: each question has a Yes and a No', () => {
    const c = get('decision');
    const idx = indexChart(c);
    const questions = boxes(c).filter((b) => idx.outgoing.get(b.id)!.length > 0);
    expect(questions.length).toBeGreaterThan(1);
    for (const q of questions) {
      expect(q.text.endsWith('?'), q.text).toBe(true);
      expect(idx.outgoing.get(q.id)!.map((a) => a.label).sort(), q.text).toEqual(['No', 'Yes']);
    }
  });

  it('drug: the drug is beside the step it acts on, and inhibits it', () => {
    const c = get('drug');
    const beside = c.arrows.filter((a) => a.side);
    expect(beside).toHaveLength(1);
    const a = beside[0];
    expect(a.kind).toBe('negative');
    expect(rowOf(c, a.from)).toBe(rowOf(c, a.to));
    // The arrow points from the drug back at the step.
    expect(a.up).toBe(true);
    expect(a.to).toBe(idOf(c, 'Drug'));
    expect(indexChart(c).placedBy.get(idOf(c, 'Drug'))).toBe(a);
  });

  it('cycle: the last step leads back to the first', () => {
    const c = get('cycle');
    const first = c.rows[0].boxes[0].id;
    const last = c.rows[c.rows.length - 1].boxes[0].id;
    expect(c.rows.length).toBeGreaterThan(2);
    expect(c.arrows.filter((a) => a.up)).toEqual([expect.objectContaining({ from: first, to: last, up: true, kind: 'default' })]);
  });
});
