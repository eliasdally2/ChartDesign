import { describe, expect, it } from 'vitest';
import { normalize } from '../../model/graph';
import { emptyChart } from '../../model/ops';
import type { Chart } from '../../model/types';
import { boxChoices } from './choices';

function mk(rows: string[][], arrows: [string, string][] = []): Chart {
  return normalize({
    ...emptyChart(),
    rows: rows.map((r, i) => ({ id: `r${i}`, boxes: r.map((t) => ({ id: t, text: t, style: {} })) })),
    arrows: arrows.map(([from, to]) => ({ id: `${from}>${to}`, from, to, kind: 'default', label: '' })),
  });
}

describe('boxChoices', () => {
  it('puts names that start with the text first', () => {
    const c = mk([['Insulin release', 'Glucose', 'Blood glucose rises'], ['X']]);
    expect(boxChoices(c, 'glu', 'X', 'out').map((b) => b.box.text)).toEqual(['Glucose', 'Blood glucose rises']);
  });

  it('says why a box cannot be chosen', () => {
    const c = mk([['A'], ['B', 'C'], ['D']], [['A', 'B']]);
    expect(boxChoices(c, 'C', 'B', 'out')).toMatchObject([{ ok: false, why: 'same level' }]);
    expect(boxChoices(c, 'A', 'B', 'in')).toMatchObject([{ ok: false, why: 'already joined' }]);
    expect(boxChoices(c, 'D', 'B', 'out')).toMatchObject([{ ok: true }]);
  });

  it('at most six, none for a blank text', () => {
    const c = mk([['x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7'], ['Y']]);
    expect(boxChoices(c, 'x', 'Y', 'out')).toHaveLength(6);
    expect(boxChoices(c, 'x', 'Y', 'out', 3)).toHaveLength(3);
    expect(boxChoices(c, '  ', 'Y', 'out')).toEqual([]);
  });
});
