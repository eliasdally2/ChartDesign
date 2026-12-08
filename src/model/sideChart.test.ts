import { describe, expect, it } from 'vitest';
import { applyExtraction, applyNote } from '../ai/extraction';
import { normalize } from './graph';
import { buildFromNL, chartToNL } from './nl';
import { emptyChart } from './ops';
import {
  addSideChart,
  addSideLink,
  parseSubId,
  removeSideChart,
  removeSideLink,
  setSideLinkKind,
  sideChartView,
  subId,
  withSideChartView,
} from './sideChart';
import { joinSameText, renameTerm } from './terms';
import type { Chart } from './types';

/** A chart from row lists of ids and [from, to] pairs; arrow ids are `from>to`. */
function mk(rows: string[][], arrows: [string, string][]): Chart {
  const c = emptyChart();
  return {
    ...c,
    rows: rows.map((r, i) => ({ id: `r${i}`, boxes: r.map((id) => ({ id, text: id, style: {} })) })),
    arrows: arrows.map(([from, to]) => ({ id: `${from}>${to}`, from, to, kind: 'default', label: '' })),
  };
}
const base = () => mk([['A'], ['B', 'C']], [['A', 'B'], ['A', 'C']]);

describe('a flow chart beside an arrow', () => {
  it('starts with one empty box and can be taken away again', () => {
    const { chart, boxId } = addSideChart(base(), 'A>B');
    const sc = chart.arrows.find((a) => a.id === 'A>B')!.sideChart!;
    expect(sc.rows).toHaveLength(1);
    expect(sc.rows[0].boxes).toEqual([{ id: boxId, text: '', style: {} }]);
    expect(sc.arrows).toEqual([]);
    expect(removeSideChart(chart, 'A>B').arrows.find((a) => a.id === 'A>B')!.sideChart).toBeUndefined();
  });

  it('is not added to a sideways arrow or to an arrow that has one already', () => {
    const c = base();
    const side: Chart = { ...c, rows: [c.rows[0], { id: 'r1', boxes: [...c.rows[1].boxes, { id: 'D', text: 'D', style: {} }] }], arrows: [...c.arrows, { id: 'C>D', from: 'C', to: 'D', kind: 'default', label: '', side: 'right' }] };
    expect(addSideChart(side, 'C>D').boxId).toBe('');
    const once = addSideChart(c, 'A>B').chart;
    expect(addSideChart(once, 'A>B')).toEqual({ chart: once, boxId: '' });
  });

  it('is edited as a chart of its own, with the main chart’s settings and colours', () => {
    let c = addSideChart(base(), 'A>B').chart;
    c = { ...c, categories: [{ id: 'k1', name: 'Drugs', color: '#dbeafe' }] };
    const view = sideChartView(c, 'A>B')!;
    expect(view.settings).toBe(c.settings);
    expect(view.categories).toBe(c.categories);
    expect(view.rows).toBe(c.arrows[0].sideChart!.rows);
    const box = view.rows[0].boxes[0];
    const edited: Chart = {
      ...view,
      rows: [{ ...view.rows[0], boxes: [{ ...box, text: 'Drug X' }] }, { id: 'q2', boxes: [{ id: 'x2', text: 'Receptor', style: {} }] }],
      arrows: [{ id: 'y1', from: box.id, to: 'x2', kind: 'negative', label: 'blocks' }],
    };
    const back = withSideChartView(c, 'A>B', edited);
    const sc = back.arrows.find((a) => a.id === 'A>B')!.sideChart!;
    expect(sc.rows.map((r) => r.boxes.map((b) => b.text))).toEqual([['Drug X'], ['Receptor']]);
    expect(sc.arrows).toEqual([{ id: 'y1', from: box.id, to: 'x2', kind: 'negative', label: 'blocks' }]);
    // Nothing else in the main chart changes.
    expect(back.rows).toBe(c.rows);
    expect(back.categories).toBe(c.categories);
    expect(sideChartView(back, 'missing')).toBeNull();
  });

  it('keeps its own note boxes, but no flow chart of its own', () => {
    const c = addSideChart(base(), 'A>B').chart;
    const view = sideChartView(c, 'A>B')!;
    const id = view.rows[0].boxes[0].id;
    const edited: Chart = {
      ...view,
      rows: [...view.rows, { id: 'q2', boxes: [{ id: 'x2', text: 'Y', style: {} }] }],
      arrows: [{ id: 'y1', from: id, to: 'x2', kind: 'default', label: 'L', sideChart: { rows: [{ id: 'z', boxes: [{ id: 'z1', text: 'deep', style: {} }] }], arrows: [] } }],
      sideBoxes: [{ id: 'nb', text: 'note', style: {}, arrowId: 'y1', kind: 'default' }],
    };
    const sc = withSideChartView(c, 'A>B', edited).arrows[0].sideChart!;
    expect(sc.sideBoxes).toEqual([{ id: 'nb', text: 'note', style: {}, arrowId: 'y1', kind: 'default' }]);
    expect(sc.arrows[0].sideChart).toBeUndefined();
  });

  it('points into boxes and arrows of the main chart', () => {
    const made = addSideChart(base(), 'A>B');
    let c = addSideLink(made.chart, 'A>B', { from: made.boxId, to: 'C', kind: 'positive' });
    c = addSideLink(c, 'A>B', { from: made.boxId, to: 'A>C', toArrow: true, kind: 'negative' });
    const links = c.arrows[0].sideChart!.links!;
    expect(links.map((l) => [l.from, l.to, !!l.toArrow, l.kind])).toEqual([
      [made.boxId, 'C', false, 'positive'],
      [made.boxId, 'A>C', true, 'negative'],
    ]);
    expect(new Set(links.map((l) => l.id)).size).toBe(2);
    // The same link twice is one link.
    expect(addSideLink(c, 'A>B', { from: made.boxId, to: 'C', kind: 'default' }).arrows[0].sideChart!.links).toHaveLength(2);
    // A box or arrow that is not there is no target.
    expect(addSideLink(c, 'A>B', { from: made.boxId, to: 'nope', kind: 'default' })).toBe(c);
    expect(addSideLink(c, 'A>B', { from: 'nope', to: 'C', kind: 'default' })).toBe(c);
    expect(removeSideLink(c, 'A>B', links[0].id).arrows[0].sideChart!.links!.map((l) => l.to)).toEqual(['A>C']);
    expect(setSideLinkKind(c, 'A>B', links[0].id, 'negative').arrows[0].sideChart!.links!.map((l) => l.kind)).toEqual(['negative', 'negative']);
    expect(setSideLinkKind(c, 'A>B', 'nope', 'negative')).toBe(c);
  });

  it('loses the arrows into the main chart from a box taken out of it', () => {
    const c = addSideLink(addSideChart(base(), 'A>B').chart, 'A>B', { from: 'n1', to: 'C', kind: 'default' });
    const view = sideChartView(c, 'A>B')!;
    const edited: Chart = { ...view, rows: [{ id: 'q1', boxes: [{ id: 'n2', text: 'other', style: {} }] }] };
    expect(withSideChartView(c, 'A>B', edited).arrows[0].sideChart!.links).toBeUndefined();
  });

  it('loses links to what is gone, and an empty flow chart, when the chart is tidied', () => {
    const made = addSideChart(base(), 'A>B');
    let c = addSideLink(made.chart, 'A>B', { from: made.boxId, to: 'C', kind: 'default' });
    c = addSideLink(c, 'A>B', { from: made.boxId, to: 'A>C', toArrow: true, kind: 'default' });
    const noC: Chart = { ...c, rows: [c.rows[0], { id: 'r1', boxes: [c.rows[1].boxes[0]] }], arrows: c.arrows.filter((a) => a.id !== 'A>C') };
    expect(normalize(noC).arrows[0].sideChart!.links ?? []).toEqual([]);
    const empty: Chart = { ...c, arrows: [{ ...c.arrows[0], sideChart: { rows: [], arrows: [] } }, c.arrows[1]] };
    expect(normalize(empty).arrows[0].sideChart).toBeUndefined();
    // Tidying a tidy chart changes nothing.
    const n = normalize(c);
    expect(normalize(n)).toBe(n);
  });

  it('tidies its own rows and arrows like any chart', () => {
    const made = addSideChart(base(), 'A>B');
    const view = sideChartView(made.chart, 'A>B')!;
    const edited: Chart = {
      ...view,
      rows: [...view.rows, { id: 'q2', boxes: [] }, { id: 'q3', boxes: [{ id: 'x2', text: 'Y', style: {} }] }],
      // An arrow to a box that is not there goes.
      arrows: [{ id: 'y1', from: made.boxId, to: 'x2', kind: 'default', label: '' }, { id: 'y2', from: made.boxId, to: 'gone', kind: 'default', label: '' }],
    };
    const sc = normalize(withSideChartView(made.chart, 'A>B', edited)).arrows[0].sideChart!;
    expect(sc.rows.map((r) => r.boxes.map((b) => b.id))).toEqual([[made.boxId], ['x2']]);
    expect(sc.arrows.map((a) => a.id)).toEqual(['y1']);
  });

  it('names its boxes apart from the main chart’s on the drawing', () => {
    expect(parseSubId(subId('A>B', 'n1'))).toEqual({ arrowId: 'A>B', id: 'n1' });
    expect(parseSubId(subId('e:1', 'n1'))).toEqual({ arrowId: 'e:1', id: 'n1' });
    expect(parseSubId('n1')).toBeNull();
  });
});

describe('a flow chart beside an arrow, when the chart is built again from its lines', () => {
  /** A > B with a flow chart beside it, and a box C whose text can be made the same as B's. */
  const withBeside = () => {
    let c = addSideChart(base(), 'A>B').chart;
    c = addSideLink(c, 'A>B', { from: 'n1', to: 'C', kind: 'positive' });
    return c;
  };
  const besideOf = (c: Chart) => c.arrows.find((a) => a.sideChart)?.sideChart;

  it('stays when the lines are typed in', () => {
    const c = withBeside();
    const { nl } = chartToNL(c);
    const built = buildFromNL(`${nl.text}\nC → D`, { rows: nl.rows, dirs: nl.dirs }, c, nl.text).chart!;
    expect(besideOf(built)).toEqual(besideOf(c));
  });

  it('stays when boxes with the same text are joined, or a term is renamed onto another', () => {
    const c = withBeside();
    const twin: Chart = { ...c, rows: c.rows.map((r) => ({ ...r, boxes: r.boxes.map((b) => (b.id === 'C' ? { ...b, text: 'A' } : b)) })) };
    expect(besideOf(joinSameText(twin))?.rows).toEqual(besideOf(c)!.rows);
    expect(besideOf(renameTerm(c, 'C', 'A'))?.rows).toEqual(besideOf(c)!.rows);
  });

  it('stays when the AI’s answer or a medical note is added', () => {
    const c = withBeside();
    const ex = { title: '', boxes: [{ id: 'x', text: 'C' }, { id: 'y', text: 'E' }], connections: [{ cause: 'x', effect: 'y', type: 'plain' as const, label: '' }] };
    expect(besideOf(applyExtraction(c, ex, 'add').chart)).toEqual(besideOf(c));
    const note = { text: '', kind: 'missing' as const, change: { add: [{ cause: 'B', effect: 'E', type: 'plain' as const, label: '' }], remove: [] } };
    expect(besideOf(applyNote(c, note).chart)).toEqual(besideOf(c));
  });
});
