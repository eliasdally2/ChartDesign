import { describe, expect, it } from 'vitest';
import { normalize } from './graph';
import { addCategory, emptyChart, findBox, removeArrow, removeBox, removeJoin, setBoxCategory, updateBoxText } from './ops';
import { removeItem } from './outline';
import { PRESETS, presetChart } from './presets';
import { deleteTerm, renameTerm, setTermInfo, suggestTerms, termList } from './terms';
import type { Chart, SideBox } from './types';

/** A chart from rows of texts (ids are the texts) and [from, to, label] arrows (ids `from>to`). */
function mk(rows: string[][], arrows: [string, string, string?][], extra: Partial<Chart> = {}): Chart {
  return normalize({
    ...emptyChart(),
    rows: rows.map((r, i) => ({ id: `r${i}`, boxes: r.map((id) => ({ id, text: id, style: {} })) })),
    arrows: arrows.map(([from, to, label]) => ({ id: `${from}>${to}`, from, to, kind: 'default', label: label ?? '' })),
    ...extra,
  });
}

const kept = (c: Chart) => termList(c).filter((t) => t.source === 'list').map((t) => t.text);

describe('deleted texts stay as terms', () => {
  it('a deleted box stays as a term, not used, and is offered while typing', () => {
    const c = mk([['Stress'], ['Cortisol'], ['Blood sugar']], [['Stress', 'Cortisol'], ['Cortisol', 'Blood sugar']]);
    const after = removeItem(c, 'Cortisol');
    expect(findBox(after, 'Cortisol')).toBeUndefined();
    expect(termList(after).find((t) => t.text === 'Cortisol')).toMatchObject({ text: 'Cortisol', used: false, source: 'list' });
    expect(suggestTerms('cort', termList(after)).map((t) => t.text)).toContain('Cortisol');
  });

  it('removing a box whose text another box still has keeps nothing', () => {
    const c = mk([['A'], ['B', 'B2']], [['A', 'B'], ['A', 'B2']]);
    const twin = updateBoxText(c, 'B2', 'B');
    expect(removeBox(twin, 'B2').textList).toBeUndefined();
  });

  it('removing an arrow keeps its label', () => {
    const c = mk([['A'], ['B']], [['A', 'B', 'binds']]);
    expect(kept(removeArrow(c, 'A>B'))).toEqual(['binds']);
  });

  it('removing a joined line keeps its label', () => {
    const c = mk([['A', 'B'], ['C']], [['A', 'C'], ['B', 'C']]);
    const joined = {
      ...c,
      rows: c.rows.map((r) => ({ ...r, boxes: r.boxes.map((b) => (b.id === 'C' ? { ...b, joined: true as const, join: { label: 'together', kind: 'default' as const } } : b)) })),
    };
    expect(findBox(joined, 'C')!.join?.label).toBe('together');
    expect(kept(removeJoin(joined, 'C'))).toEqual(['together']);
  });

  it('removing a box keeps the labels of its arrows and the texts of their label boxes', () => {
    const c = mk([['A'], ['B', 'C']], [['A', 'B', 'binds'], ['A', 'C', 'blocks']]);
    const note: SideBox = { id: 'n1', text: 'in the liver', style: {}, arrowId: 'A>C', kind: 'default' };
    const after = removeBox({ ...c, sideBoxes: [note] }, 'C');
    expect(kept(after)).toEqual(['C', 'blocks', 'in the liver']);
  });

  it('removing a label box keeps its text', () => {
    const c = mk([['A'], ['B']], [['A', 'B', 'binds']]);
    const note: SideBox = { id: 'n1', text: 'in the liver', style: {}, arrowId: 'A>B', kind: 'default' };
    expect(kept(removeBox({ ...c, sideBoxes: [note] }, 'n1'))).toEqual(['in the liver']);
  });

  it('changing a text keeps nothing', () => {
    const c = mk([['Stress'], ['Cortiso']], [['Stress', 'Cortiso']]);
    expect(renameTerm(c, 'Cortiso', 'Cortisol').textList).toBeUndefined();
    expect(updateBoxText(c, 'Cortiso', 'Cortisol').textList).toBeUndefined();
  });

  it('a text that already has a meaning is not added twice', () => {
    const c = setTermInfo(mk([['A'], ['ACTH']], [['A', 'ACTH']]), 'ACTH', { meaning: 'adrenocorticotropic hormone' });
    const after = removeBox(c, 'ACTH');
    expect(after.textList).toBeUndefined();
    expect(termList(after).filter((t) => t.key === 'acth')).toHaveLength(1);
  });

  it('a kept term can be deleted in Terms', () => {
    const c = mk([['Stress'], ['Cortisol']], [['Stress', 'Cortisol']]);
    const after = removeItem(c, 'Cortisol');
    expect(kept(after)).toEqual(['Cortisol']);
    expect(kept(deleteTerm(after, 'Cortisol'))).toEqual([]);
  });

  it('only removing a category takes it away: deleting its last box leaves it', () => {
    const base = mk([['A'], ['B']], [['A', 'B']]);
    const { chart, id } = addCategory(base, 'Hormones');
    const c = setBoxCategory(chart, 'B', id);
    expect(removeBox(c, 'B').categories).toEqual(c.categories);
  });

  it('a new chart starts with no kept terms', () => {
    for (const p of PRESETS) expect(presetChart(p.id)!.textList).toBeUndefined();
  });
});
