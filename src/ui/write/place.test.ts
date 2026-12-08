import { describe, expect, it } from 'vitest';
import { normalize } from '../../model/graph';
import { addSideBox, emptyChart } from '../../model/ops';
import { canPlaceItem, outline, type Place } from '../../model/outline';
import { addSideChart } from '../../model/sideChart';
import type { Chart } from '../../model/types';
import { placeWhy } from './place';

/** A chart from row lists of ids and [from, to, side] arrows; arrow ids are `from>to`, texts are the ids. */
function mk(rows: string[][], arrows: [string, string, ('left' | 'right')?][]): Chart {
  return normalize({
    ...emptyChart(),
    rows: rows.map((r, i) => ({ id: `r${i}`, boxes: r.map((id) => ({ id, text: id, style: {} })) })),
    arrows: arrows.map(([from, to, side]) => ({ id: `${from}>${to}`, from, to, kind: 'default', label: '', ...(side ? { side } : {}) })),
  });
}

const tree = () => mk([['A'], ['B', 'C'], ['D']], [['A', 'B'], ['A', 'C'], ['B', 'D']]);
const PLACES: Place[] = ['under', 'left', 'right'];

describe('placeWhy', () => {
  it('says nothing where the item can go, or where it is already', () => {
    for (const p of PLACES) expect(placeWhy(tree(), 'B', p)).toBeUndefined();
    const x = mk([['A', 'S'], ['C']], [['A', 'S', 'right'], ['A', 'C']]);
    expect(placeWhy(x, 'S', 'right')).toBeUndefined();
    expect(placeWhy(x, 'S', 'under')).toBeUndefined();
  });

  it('a box already on that side of its parent', () => {
    const x = mk([['A', 'S'], ['C']], [['A', 'S', 'right'], ['A', 'C']]);
    expect(placeWhy(x, 'C', 'right')).toBe('“A” has a box on its right already');
    expect(placeWhy(x, 'C', 'left')).toBeUndefined();
    // A parent beside its own host has that host on the other side.
    const y = mk([['A', 'S'], ['C']], [['A', 'S', 'right'], ['S', 'C']]);
    expect(placeWhy(y, 'C', 'left')).toBe('“S” has a box on its left already');
  });

  it('a box beside the item that would come between it and its parent', () => {
    const y = mk([['A', 'W'], ['B', 'R']], [['A', 'W', 'right'], ['A', 'B'], ['B', 'R', 'right']]);
    expect(placeWhy(y, 'B', 'left')).toBe('“B” has a box on its right, which would come between it and “A”');
  });

  it('note boxes or a flow chart beside its arrow', () => {
    const note = addSideBox(tree(), 'A>B').chart;
    expect(placeWhy(note, 'B', 'left')).toBe('Its arrow has a note box beside it, which a sideways arrow can’t hold');
    const two = addSideBox(note, 'A>B').chart;
    expect(placeWhy(two, 'B', 'right')).toBe('Its arrow has note boxes beside it, which a sideways arrow can’t hold');
    const flow = addSideChart(tree(), 'A>B').chart;
    expect(placeWhy(flow, 'B', 'left')).toBe('Its arrow has a flow chart beside it, which a sideways arrow can’t hold');
  });

  it('a level-1 item has nowhere to go', () => {
    for (const p of PLACES) expect(placeWhy(tree(), 'A', p)).toBe('It is not under another item');
  });

  it('gives a reason exactly where canPlaceItem says no and the item is not there already', () => {
    const charts = [
      tree(),
      mk([['A', 'S'], ['C']], [['A', 'S', 'right'], ['A', 'C']]),
      mk([['A', 'S'], ['C']], [['A', 'S', 'right'], ['S', 'C']]),
      mk([['A', 'W'], ['L', 'B']], [['A', 'W', 'right'], ['A', 'B'], ['B', 'L', 'left']]),
      mk([['A', 'W'], ['B', 'R']], [['A', 'W', 'right'], ['A', 'B'], ['B', 'R', 'right']]),
      addSideBox(tree(), 'A>B').chart,
      addSideChart(tree(), 'A>B').chart,
    ];
    for (const c of charts) {
      for (const it of outline(c)) {
        for (const p of PLACES) {
          const here = it.parent !== undefined && (it.side ?? 'under') === p;
          expect(placeWhy(c, it.box.id, p) === undefined, `${it.box.text} ${p}`).toBe(here || canPlaceItem(c, it.box.id, p));
        }
      }
    }
  });
});
