import { describe, expect, it } from 'vitest';
import { buildForest, indexChart, normalize } from './graph';
import { emptyChart } from './ops';
import type { Arrow, Chart } from './types';

type Spec = [string, string, ('left' | 'right')?, 'back'?];

/** A chart from row lists of ids and arrows [from, to, side?, 'back'?]; arrow ids are `from>to`. */
function mk(rows: string[][], arrows: Spec[]): Chart {
  const c = emptyChart();
  return {
    ...c,
    rows: rows.map((r, i) => ({ id: `r${i}`, boxes: r.map((id) => ({ id, text: id, style: {} })) })),
    arrows: arrows.map(([from, to, side, back]): Arrow => ({ id: `${from}>${to}`, from, to, kind: 'default', label: '', ...(side ? { side } : {}), ...(back ? { up: true } : {}) })),
  };
}
const order = (c: Chart) => c.rows.map((r) => r.boxes.map((b) => b.id));
const ids = (c: Chart) => c.arrows.map((a) => a.id);

describe('a box beside a box', () => {
  it('keeps an arrow between two boxes of one row when it says which side', () => {
    const c = normalize(mk([['A'], ['H', 'S']], [['A', 'H'], ['H', 'S', 'right']]));
    expect(ids(c)).toEqual(['A>H', 'H>S']);
    expect(c.arrows[1].side).toBe('right');
  });

  it('drops one that does not', () => {
    expect(ids(normalize(mk([['A'], ['H', 'S']], [['A', 'H'], ['H', 'S']])))).toEqual(['A>H']);
  });

  it('puts the box on that side of its host, next to it', () => {
    expect(order(normalize(mk([['A'], ['S', 'X', 'H']], [['A', 'H'], ['A', 'X'], ['H', 'S', 'right']])))).toEqual([['A'], ['X', 'H', 'S']]);
    expect(order(normalize(mk([['A'], ['H', 'X', 'S']], [['A', 'H'], ['A', 'X'], ['H', 'S', 'left']])))).toEqual([['A'], ['S', 'H', 'X']]);
  });

  it('keeps the boxes under each of them under it', () => {
    const right = mk([['H', 'S'], ['s1', 'h1', 'h2']], [['H', 'S', 'right'], ['H', 'h1'], ['H', 'h2'], ['S', 's1']]);
    expect(order(normalize(right))).toEqual([['H', 'S'], ['h1', 'h2', 's1']]);
    const left = mk([['H', 'S'], ['h1', 'h2', 's1']], [['H', 'S', 'left'], ['H', 'h1'], ['H', 'h2'], ['S', 's1']]);
    expect(order(normalize(left))).toEqual([['S', 'H'], ['s1', 'h1', 'h2']]);
  });

  it('has one box on each side at most, and a box is beside one box only', () => {
    expect(ids(normalize(mk([['H', 'S', 'T']], [['H', 'S', 'right'], ['H', 'T', 'right']])))).toEqual(['H>S']);
    expect(ids(normalize(mk([['H', 'S', 'T']], [['H', 'S', 'right'], ['H', 'T', 'left']])))).toEqual(['H>S', 'H>T']);
    expect(ids(normalize(mk([['H', 'S', 'G']], [['H', 'S', 'right'], ['G', 'S', 'left']])))).toEqual(['H>S']);
  });

  it('goes on in a line: a box beside a box beside a box', () => {
    const c = normalize(mk([['T', 'S', 'H']], [['S', 'T', 'right'], ['H', 'S', 'right']]));
    expect(ids(c)).toEqual(['S>T', 'H>S']);
    expect(order(c)).toEqual([['H', 'S', 'T']]);
  });

  it('never has two boxes in one place, or a line that comes back to its start', () => {
    // T would sit where S's own host is.
    expect(ids(normalize(mk([['H', 'S', 'T']], [['H', 'S', 'right'], ['S', 'T', 'left']])))).toEqual(['H>S']);
    expect(ids(normalize(mk([['H', 'S']], [['H', 'S', 'right'], ['S', 'H', 'right']])))).toEqual(['H>S']);
    expect(ids(normalize(mk([['H']], [['H', 'H', 'right']])))).toEqual([]);
  });

  it('becomes an ordinary arrow when its boxes are no longer in one row', () => {
    const down = normalize(mk([['H'], ['S']], [['H', 'S', 'right']]));
    expect(down.arrows).toEqual([{ id: 'H>S', from: 'H', to: 'S', kind: 'default', label: '' }]);
    // The box it was beside is now lower: the arrow still points from H to S, so it points up.
    const up = normalize(mk([['S'], ['H']], [['H', 'S', 'left']]));
    expect(up.arrows).toEqual([{ id: 'H>S', from: 'S', to: 'H', kind: 'default', label: '', up: true }]);
    const back = normalize(mk([['S'], ['H']], [['H', 'S', 'left', 'back']]));
    expect(back.arrows).toEqual([{ id: 'H>S', from: 'S', to: 'H', kind: 'default', label: '' }]);
  });

  it('is found by the box it places, and is no arrow between rows', () => {
    const c = normalize(mk([['A'], ['H', 'S']], [['A', 'H'], ['A', 'S'], ['H', 'S', 'right']]));
    const idx = indexChart(c);
    expect(idx.placedBy.get('S')?.id).toBe('H>S');
    expect(idx.placedBy.has('H')).toBe(false);
    expect(idx.incoming.get('S')!.map((a) => a.id)).toEqual(['A>S']);
    expect(idx.outgoing.get('H')).toEqual([]);
    expect(idx.loops).toEqual([]);
  });

  it('is placed by its host in the forest, whatever arrows come down to it', () => {
    const c = normalize(mk([['A'], ['H', 'S'], ['k']], [['A', 'H'], ['A', 'S'], ['H', 'S', 'right'], ['S', 'k']]));
    const f = buildForest(c, indexChart(c));
    expect(f.roots).toEqual(['A']);
    expect(f.children.get('A')).toEqual(['H']);
    expect(f.primary.has('S')).toBe(false);
    expect(f.beside.get('H')).toEqual({ right: 'S' });
    expect(f.beside.get('S')).toBeUndefined();
    expect(f.children.get('S')).toEqual(['k']);
  });

  it('keeps a box with no arrow from above after the whole group before it', () => {
    // X has no parent: it stays after H and the box beside H.
    const c = normalize(mk([['A'], ['H', 'S', 'X']], [['A', 'H'], ['H', 'S', 'right']]));
    expect(order(c)).toEqual([['A'], ['H', 'S', 'X']]);
    expect(order(normalize(c))).toEqual(order(c));
  });
});
