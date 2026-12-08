import { describe, expect, it } from 'vitest';
import { describeMarks, diffMarks } from './marks';
import { buildFromNL } from './nl';
import { addCategory, emptyChart, findBox, setBoxCategory, updateBoxText } from './ops';
import type { Chart } from './types';

const chart = (lines: string): Chart => buildFromNL(lines, {}, emptyChart()).chart!;
const HPA = 'Stress → Hypothalamus\nHypothalamus → (stimulate: CRH) Anterior pituitary';

const boxId = (c: Chart, text: string) => c.rows.flatMap((r) => r.boxes).find((b) => b.text === text)!.id;
/** The arrow between two boxes, by their texts, either way. */
const arrowId = (c: Chart, a: string, b: string) => {
  const [x, y] = [boxId(c, a), boxId(c, b)];
  return c.arrows.find((r) => (r.from === x && r.to === y) || (r.from === y && r.to === x))!.id;
};
/** The same chart with every id new: what a chart made again from an answer looks like. */
const newIds = (c: Chart): Chart => ({
  ...c,
  rows: c.rows.map((r) => ({ ...r, id: `x${r.id}`, boxes: r.boxes.map((b) => ({ ...b, id: `x${b.id}` })) })),
  arrows: c.arrows.map((a) => ({ ...a, id: `x${a.id}`, from: `x${a.from}`, to: `x${a.to}` })),
});

describe('diffMarks', () => {
  it('marks a new box and its arrow', () => {
    const after = chart(`${HPA}\nAnterior pituitary → (stimulate: ACTH) Adrenal cortex`);
    expect(diffMarks(chart(HPA), after)).toEqual({ boxes: [boxId(after, 'Adrenal cortex')], arrows: [arrowId(after, 'Anterior pituitary', 'Adrenal cortex')] });
  });

  it('marks an arrow whose type, label or direction changed', () => {
    for (const line of ['Hypothalamus → (inhibit: CRH) Anterior pituitary', 'Hypothalamus → (stimulate: TRH) Anterior pituitary', 'Anterior pituitary → (stimulate: CRH) Hypothalamus']) {
      const after = chart(`Stress → Hypothalamus\n${line}`);
      expect(diffMarks(chart(HPA), after), line).toEqual({ boxes: [], arrows: [arrowId(after, 'Hypothalamus', 'Anterior pituitary')] });
    }
  });

  it('marks a box whose category changed', () => {
    const cat = addCategory(chart(HPA), 'Triggers');
    const after = setBoxCategory(cat.chart, boxId(cat.chart, 'Stress'), cat.id);
    expect(diffMarks(chart(HPA), after)).toEqual({ boxes: [boxId(after, 'Stress')], arrows: [] });
  });

  it('marks nothing for what was only taken out', () => {
    expect(diffMarks(chart(`${HPA}\nNoise`), chart(HPA))).toEqual({ boxes: [], arrows: [] });
  });

  it('marks nothing in a chart made again with new ids but the same boxes and arrows', () => {
    const before = chart(HPA);
    const after = newIds(before);
    expect(findBox(after, boxId(before, 'Stress'))).toBeUndefined();
    expect(diffMarks(before, after)).toEqual({ boxes: [], arrows: [] });
  });
});

describe('describeMarks', () => {
  it('says what was added, changed and taken out', () => {
    const after = chart('Stress → Hypothalamus\nHypothalamus → (inhibit: CRH) Anterior pituitary\nAnterior pituitary → Adrenal cortex → Cortisol');
    expect(describeMarks(chart(HPA), after)).toBe('Added 2 boxes and 2 arrows, changed 1 arrow');
    expect(describeMarks(chart(`${HPA}\nNoise`), chart(HPA))).toBe('Removed 1 box');
    expect(describeMarks(chart(HPA), chart('Stress → Hypothalamus\nHypothalamus\nAnterior pituitary'))).toBe('Removed 1 arrow');
  });

  it('does not count the empty box of a new chart as taken out', () => {
    expect(describeMarks(updateBoxText(emptyChart(), 'n1', ''), chart('Stress → Cortisol'))).toBe('Added 2 boxes and 1 arrow');
  });

  it('says when nothing changed', () => {
    expect(describeMarks(chart(HPA), newIds(chart(HPA)))).toBe('No change');
  });
});
