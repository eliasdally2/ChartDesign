import { describe, expect, it } from 'vitest';
import { indexChart, joinOf, meetingOf, normalize } from './graph';
import {
  addArrow,
  addChildBox,
  isDefaultName,
  isEmptyChart,
  addCategory,
  addSideBox,
  addUpArrow,
  clearLabel,
  availableHigherBoxes,
  emptyChart,
  insertRowAbove,
  removeArrow,
  removeBox,
  removeCategory,
  removeJoin,
  removeRow,
  sampleChart,
  setApart,
  setBoxCategory,
  setJoined,
  shiftSideBoxLevel,
  sideTree,
  updateArrow,
  updateBoxText,
  updateJoin,
  updateSideBoxKind,
  usedCategories,
} from './ops';
import { APART_GAP, CATEGORY_COLORS, resolveBoxStyle, type Chart } from './types';

/** A chart from row lists of ids and [from, to] pairs; arrow ids are `from>to`. */
function mk(rows: string[][], arrows: [string, string][]): Chart {
  const c = emptyChart();
  return {
    ...c,
    rows: rows.map((r, i) => ({ id: `r${i}`, boxes: r.map((id) => ({ id, text: id, style: {} })) })),
    arrows: arrows.map(([from, to]) => ({ id: `${from}>${to}`, from, to, kind: 'default', label: '' })),
  };
}
const chain = () => mk([['A'], ['B'], ['C'], ['D']], [['A', 'B'], ['B', 'C'], ['C', 'D']]);
const pairs = (c: Chart) => c.arrows.map((a) => `${a.from}${a.up ? '<' : '>'}${a.to}`);

describe('upward arrows', () => {
  it('adds an arrow up to any higher row, once', () => {
    let c = addUpArrow(chain(), 'D', 'A', 'negative', 'feedback');
    expect(pairs(c)).toContain('A<D');
    expect(indexChart(c).loops.map((a) => a.label)).toEqual(['feedback']);
    // Not to the same row or a lower one, and not twice.
    expect(addUpArrow(c, 'B', 'C')).toBe(c);
    expect(addUpArrow(c, 'D', 'A')).toBe(c);
    expect(pairs(c)).toEqual(['A>B', 'B>C', 'C>D', 'A<D']);
    // B>C points down already: an arrow back up runs around the outside.
    c = addUpArrow(c, 'C', 'B');
    expect(pairs(c)).toEqual(['A>B', 'B>C', 'C>D', 'A<D', 'B<C']);
    expect(addUpArrow(c, 'C', 'B')).toBe(c);
  });

  it('turns an arrow between neighbouring rows round, both ways', () => {
    let c = updateArrow(chain(), 'B>C', { up: true });
    expect(pairs(c)).toContain('B<C');
    c = updateArrow(c, 'B>C', { up: false });
    expect(pairs(c)).toContain('B>C');
    expect(c.arrows.find((a) => a.id === 'B>C')).not.toHaveProperty('up');
  });

  it('lets an arrow skip rows either way, and turns it round', () => {
    const c = addUpArrow(chain(), 'D', 'A');
    const loop = c.arrows.find((a) => a.up)!;
    expect(pairs(updateArrow(c, loop.id, { up: false }))).toContain('A>D');
    // It may move to another higher box, however far up, pointing either way.
    expect(pairs(updateArrow(c, loop.id, { from: 'B' }))).toContain('B<D');
    expect(pairs(updateArrow(chain(), 'C>D', { from: 'A' }))).toContain('A>D');
    // Not to a box the lower one is already joined to the same way.
    const both = updateArrow(c, 'C>D', { from: 'A' });
    expect(pairs(both)).toEqual(['A>B', 'B>C', 'A>D', 'A<D']);
    expect(updateArrow(both, loop.id, { up: false })).toBe(both);
    expect(updateArrow(both, 'A>D', { up: true })).toBe(both);
    // Not to its own row or below.
    expect(updateArrow(c, 'C>D', { from: 'D' })).toBe(c);
  });

  it('adds a downward arrow across rows', () => {
    const c = addArrow(chain(), 'A', 'C');
    expect(pairs(c)).toContain('A>C');
    expect(indexChart(c).loops.map((a) => `${a.from}>${a.to}`)).toEqual(['A>C']);
    expect(addArrow(c, 'C', 'A')).toBe(c);
    expect(addArrow(c, 'A', 'C')).toBe(c);
  });

  it('offers every row above as a target, minus boxes already joined', () => {
    const c = mk([['A', 'A2'], ['B'], ['C']], [['A', 'B'], ['B', 'C']]);
    expect(availableHigherBoxes(c, 'C')).toEqual([
      { row: 0, boxes: c.rows[0].boxes },
    ]);
    expect(availableHigherBoxes(c, 'B').map((g) => g.boxes.map((b) => b.id))).toEqual([['A2']]);
    expect(availableHigherBoxes(c, 'A')).toEqual([]);
    // Pointing up, A can still be offered: A>B points down.
    expect(availableHigherBoxes(c, 'B', true).map((g) => g.boxes.map((b) => b.id))).toEqual([['A', 'A2']]);
  });

  it('turns a loop into a neighbouring arrow when the rows between go', () => {
    let c = addUpArrow(chain(), 'C', 'A');
    c = removeRow(c, 1);
    // The bridge A>C and the loop now join the same two boxes, one each way;
    // the one pointing up still runs around the outside.
    expect(pairs(c).filter((p) => p.startsWith('A'))).toEqual(['A<C', 'A>C']);
    expect(indexChart(c).loops.map((a) => a.up)).toEqual([true]);
    c = removeArrow(c, c.arrows.find((a) => a.from === 'A' && !a.up)!.id);
    expect(indexChart(c).loops).toEqual([]);
  });

  it('keeps one arrow each way between two boxes', () => {
    let c = addUpArrow(chain(), 'C', 'B', 'negative', 'back');
    const idx = indexChart(c);
    // The arrow down stays in the tree; the one back up goes around the outside.
    expect(idx.incoming.get('C')!.map((a) => a.id)).toEqual(['B>C']);
    expect(idx.loops.map((a) => a.label)).toEqual(['back']);
    expect(idx.outgoing.get('C')!.map((a) => a.id)).toEqual(['C>D']);
    // A second arrow the same way is dropped when the chart is tidied.
    c = normalize({ ...c, arrows: [...c.arrows, { id: 'dup', from: 'B', to: 'C', kind: 'default', label: '', up: true }] });
    expect(pairs(c)).toEqual(['A>B', 'B>C', 'C>D', 'B<C']);
    // Deleting the arrow down brings the arrow up back between the rows.
    c = removeArrow(c, 'B>C');
    expect(indexChart(c).loops).toEqual([]);
    expect(indexChart(c).outgoing.get('B')!.map((a) => a.label)).toEqual(['back']);
  });

  it('keeps an upward arrow across an inserted row as a loop', () => {
    const c = updateArrow(chain(), 'B>C', { up: true, label: 'back' });
    const res = insertRowAbove(c, 2);
    const up = res.chart.arrows.find((a) => a.up)!;
    expect([up.from, up.to, up.label]).toEqual(['B', 'C', 'back']);
    expect(indexChart(res.chart).loops).toHaveLength(1);
  });
});

describe('joined lines', () => {
  // A and B both point at C, which joins them; C points at D.
  const merge = () => setJoined(mk([['A', 'B'], ['C'], ['D']], [['A', 'C'], ['B', 'C'], ['C', 'D']]), 'C', true);
  const join = (c: Chart, id: string) => c.rows.flatMap((r) => r.boxes).find((b) => b.id === id)!.join;

  it('labels only a line where arrows really join', () => {
    const c = updateJoin(merge(), 'C', { label: 'together' });
    expect(join(c, 'C')).toEqual({ label: 'together', kind: 'default' });
    expect(join(updateJoin(c, 'C', { kind: 'positive' }), 'C')).toEqual({ label: 'together', kind: 'positive' });
    // D has one arrow in: nothing to label.
    expect(updateJoin(c, 'D', { label: 'x' })).toBe(c);
    expect(join(removeJoin(c, 'C'), 'C')).toBeUndefined();
  });

  it('goes when the arrows stop joining, and only then', () => {
    const c = updateJoin(merge(), 'C', { label: 'together' });
    expect(join(removeArrow(c, 'B>C'), 'C')).toBeUndefined();
    expect(join(normalize(c), 'C')).toEqual({ label: 'together', kind: 'default' });
    expect(normalize(normalize(c))).toBe(normalize(c));
    // An arrow from around the outside comes into the box on a line of its own: nothing joins.
    const outside = addArrow(chain(), 'A', 'C');
    expect(updateJoin(outside, 'C', { label: 'both' })).toBe(outside);
  });

  it('moves up to an inserted row with the arrows, and down when a row goes', () => {
    const c = updateJoin(merge(), 'C', { label: 'together' });
    const res = insertRowAbove(c, 1);
    const box = (x: Chart, id: string) => x.rows.flatMap((r) => r.boxes).find((b) => b.id === id)!;
    expect(box(res.chart, res.boxId)).toMatchObject({ joined: true, join: { label: 'together' } });
    expect(join(res.chart, 'C')).toBeUndefined();
    const back = removeRow(res.chart, 1);
    expect(box(back, 'C')).toMatchObject({ joined: true, join: { label: 'together' } });
  });
});

describe('arrows into one box', () => {
  const merge = () => mk([['A', 'B'], ['C'], ['D']], [['A', 'C'], ['B', 'C'], ['C', 'D']]);
  const box = (c: Chart, id: string) => c.rows.flatMap((r) => r.boxes).find((b) => b.id === id)!;

  it('are apart unless the box joins them', () => {
    const idx = indexChart(merge());
    expect(joinOf(idx, 'C')).toBeNull();
    expect(meetingOf(idx, 'C')?.arrows).toHaveLength(2);
    const j = setJoined(merge(), 'C', true);
    expect(box(j, 'C').joined).toBe(true);
    expect(joinOf(indexChart(j), 'C')?.edge).toBe('top');
    // D has one arrow in: nothing to join.
    expect(setJoined(j, 'D', true)).toBe(j);
  });

  it('keep their gap while joined, and write it down when apart again', () => {
    const j = setJoined(setApart(merge(), 'C', 40), 'C', true);
    expect(box(j, 'C')).toMatchObject({ joined: true, apart: 40 });
    const a = setJoined(j, 'C', false);
    expect(box(a, 'C').joined).toBeUndefined();
    expect(box(a, 'C').apart).toBe(40);
    expect(box(setJoined(setJoined(merge(), 'C', true), 'C', false), 'C').apart).toBe(APART_GAP.start);
    // A new gap brings them apart.
    expect(box(setApart(j, 'C', 30), 'C')).toMatchObject({ apart: 30 });
    expect(box(setApart(j, 'C', 30), 'C').joined).toBeUndefined();
  });

  it('stay joined, in a chart saved when joining was the rule, where the joined line has a label', () => {
    const labelled = merge();
    labelled.rows[1].boxes[0] = { ...labelled.rows[1].boxes[0], join: { label: 'both', kind: 'default' } };
    expect(box(normalize(labelled), 'C').joined).toBe(true);
    // A label kept while apart stays unseen.
    const apart = setJoined(updateJoin(setJoined(merge(), 'C', true), 'C', { label: 'both' }), 'C', false);
    expect(box(normalize(apart), 'C').joined).toBeUndefined();
    expect(box(normalize(apart), 'C').join?.label).toBe('both');
  });

  it('forget being joined once fewer than two arrows point at the box', () => {
    const j = setJoined(merge(), 'C', true);
    expect(box(removeArrow(j, 'B>C'), 'C').joined).toBeUndefined();
  });
});

describe('arrows apart', () => {
  const merge = () => mk([['A', 'B'], ['C'], ['D']], [['A', 'C'], ['B', 'C'], ['C', 'D']]);
  const apart = (c: Chart, id: string) => c.rows.flatMap((r) => r.boxes).find((b) => b.id === id)!.apart;

  it('sets the gap only on a box that two or more arrows point at', () => {
    const c = setApart(merge(), 'C', 30);
    expect(apart(c, 'C')).toBe(30);
    expect(setApart(c, 'D', 30)).toBe(c);
  });

  it('keeps the gap whole and within its range', () => {
    expect(apart(setApart(merge(), 'C', 30.6), 'C')).toBe(31);
    expect(apart(setApart(merge(), 'C', 1), 'C')).toBe(APART_GAP.min);
    expect(apart(setApart(merge(), 'C', 999), 'C')).toBe(APART_GAP.max);
    expect(setApart(merge(), 'C', Number.NaN)).toEqual(merge());
  });

  it('goes when fewer than two arrows point at the box, and only then', () => {
    const c = setApart(merge(), 'C', 30);
    expect(normalize(c)).toBe(normalize(normalize(c)));
    expect(apart(normalize(c), 'C')).toBe(30);
    expect(apart(removeArrow(c, 'B>C'), 'C')).toBeUndefined();
  });
});

describe('label boxes', () => {
  it('adds boxes pointing at a label and edits them like a box', () => {
    const res = addSideBox(chain(), 'B>C', 'note');
    expect(res.chart.sideBoxes).toEqual([{ id: res.boxId, text: 'note', style: {}, arrowId: 'B>C', kind: 'default' }]);
    // A second box pointing at the same label.
    const two = addSideBox(res.chart, 'B>C', 'second');
    expect(two.boxId).not.toBe(res.boxId);
    expect(normalize(two.chart).sideBoxes).toHaveLength(2);
    let c = updateBoxText(res.chart, res.boxId, 'changed');
    c = updateSideBoxKind(c, res.boxId, 'negative');
    expect(c.sideBoxes![0]).toMatchObject({ text: 'changed', kind: 'negative' });
    expect(removeBox(c, res.boxId).sideBoxes).toEqual([]);
    // Row boxes are untouched by removing a label box.
    expect(removeBox(c, res.boxId).rows).toEqual(c.rows);
  });

  it('goes with its arrow', () => {
    const c = addSideBox(chain(), 'B>C', 'note').chart;
    expect(removeArrow(c, 'B>C').sideBoxes).toEqual([]);
    expect(removeBox(c, 'C').sideBoxes ?? []).toEqual([]);
  });

  it('builds chains of boxes pointing at boxes, with columns out from the label', () => {
    let c = addSideBox(chain(), 'B>C', 'A').chart;
    const a = c.sideBoxes![0].id;
    const b = addSideBox(c, 'B>C', 'B', a);
    const d = addSideBox(b.chart, 'B>C', 'D', b.boxId);
    const e = addSideBox(d.chart, 'B>C', 'E', a);
    c = e.chart;
    const tree = () => sideTree(c, 'B>C').map((n) => `${n.box.text}:${n.depth}:${n.level}`);
    // Drawn in order down the chain; E (pointing at A) after B's branch.
    expect(tree()).toEqual(['A:0:1', 'B:1:2', 'D:2:3', 'E:1:2']);
    // A box only points at a box of the same arrow.
    expect(addSideBox(c, 'A>B', 'x', a).boxId).toBe('');
    // Further out takes the boxes pointing at it along; never nearer than its target allows.
    c = shiftSideBoxLevel(c, b.boxId, 1);
    expect(tree()).toEqual(['A:0:1', 'B:1:3', 'D:2:4', 'E:1:2']);
    c = shiftSideBoxLevel(c, b.boxId, -5);
    expect(tree()).toEqual(['A:0:1', 'B:1:2', 'D:2:3', 'E:1:2']);
    expect(c.sideBoxes!.every((s) => s.level === undefined)).toBe(true);
    c = shiftSideBoxLevel(c, a, 2);
    expect(tree()).toEqual(['A:0:3', 'B:1:4', 'D:2:5', 'E:1:4']);
    // Removing a box in the middle joins the chain up.
    c = removeBox(c, b.boxId);
    expect(sideTree(c, 'B>C').map((n) => [n.box.text, n.box.target ?? null])).toEqual([['A', null], ['D', a], ['E', a]]);
  });

  it('points a box at the label when what it pointed at is gone or makes a circle', () => {
    let c = addSideBox(chain(), 'B>C', 'A').chart;
    const a = c.sideBoxes![0].id;
    c = addSideBox(c, 'B>C', 'B', a).chart;
    const b = c.sideBoxes![1].id;
    c = { ...c, sideBoxes: c.sideBoxes!.map((s) => (s.id === a ? { ...s, target: b } : s)) };
    const n = normalize(c);
    expect(n.sideBoxes!.filter((s) => s.target)).toHaveLength(1);
    const lost = normalize({ ...c, sideBoxes: [{ ...c.sideBoxes![1], target: 'nope', level: 0 }] });
    expect(lost.sideBoxes![0].target).toBeUndefined();
    expect(lost.sideBoxes![0].level).toBeUndefined();
  });

  it('follows its arrow through an inserted row, onto the lower half', () => {
    const c = addSideBox(updateArrow(chain(), 'B>C', { label: 'more' }), 'B>C', 'note').chart;
    const res = insertRowAbove(c, 2);
    const arrow = res.chart.arrows.find((a) => a.id === res.chart.sideBoxes![0].arrowId)!;
    expect([arrow.from, arrow.to, arrow.label]).toEqual([res.boxId, 'C', 'more']);
  });

  it('follows its arrow when the row it crosses is removed', () => {
    const c = addSideBox(chain(), 'C>D', 'note').chart;
    const next = removeRow(c, 2);
    const arrow = next.arrows.find((a) => a.id === next.sideBoxes![0].arrowId)!;
    expect([arrow.from, arrow.to]).toEqual(['B', 'D']);
  });
});

describe('categories', () => {
  it('adds categories with the next free colour, one category per box', () => {
    let c = sampleChart();
    const a = addCategory(c, 'Physiology');
    const b = addCategory(a.chart, 'Pharmacology');
    c = b.chart;
    expect(c.categories!.map((k) => k.color)).toEqual([CATEGORY_COLORS[0].color, CATEGORY_COLORS[1].color]);
    const [x, y] = c.rows.flatMap((r) => r.boxes).map((bx) => bx.id);
    c = setBoxCategory(c, x, a.id);
    // Already in Physiology: it cannot also go into Pharmacology.
    expect(setBoxCategory(c, x, b.id)).toBe(c);
    c = setBoxCategory(c, y, b.id);
    const box = (id: string) => c.rows.flatMap((r) => r.boxes).find((bx) => bx.id === id)!;
    expect(resolveBoxStyle(box(x), c.settings, c.categories).fill).toBe(CATEGORY_COLORS[0].color);
    // Out of its category, then into the other one.
    c = setBoxCategory(setBoxCategory(c, x, null), x, b.id);
    expect(box(x).category).toBe(b.id);
    // Removing a category frees its boxes; a freed colour is used again.
    c = removeCategory(c, b.id);
    expect(box(x).category).toBeUndefined();
    expect(addCategory(c, 'New').chart.categories!.at(-1)!.color).toBe(CATEGORY_COLORS[1].color);
    expect(usedCategories(c)).toEqual([]);
  });

  it('puts label boxes in categories too', () => {
    let c = sampleChart();
    const s = addSideBox(c, c.arrows[0].id, 'Note');
    const k = addCategory(s.chart, 'Notes');
    c = setBoxCategory(k.chart, s.boxId, k.id);
    expect(c.sideBoxes![0]).toMatchObject({ category: k.id, arrowId: c.arrows[0].id });
    c = setBoxCategory(c, s.boxId, null);
    expect(c.sideBoxes![0].category).toBeUndefined();
    expect(c.sideBoxes![0].arrowId).toBe(c.arrows[0].id);
  });
});

describe('arrow colour and hidden arrows', () => {
  const colourOf = (c: Chart, id: string) => c.arrows.find((a) => a.id === id)!.color;

  it('sets a colour, and drops one that is not a colour or is the type’s own', () => {
    let c = updateArrow(chain(), 'A>B', { color: '#1F6FEB' });
    expect(colourOf(c, 'A>B')).toBe('#1f6feb');
    expect(updateArrow(c, 'A>B', { color: 'blue-ish' })).toBe(c);
    c = updateArrow(c, 'A>B', { color: undefined });
    expect('color' in c.arrows.find((a) => a.id === 'A>B')!).toBe(false);
    // Black on a black arrow, green on a green one: nothing to keep.
    expect(colourOf(updateArrow(chain(), 'A>B', { color: '#111111' }), 'A>B')).toBeUndefined();
    c = updateArrow(chain(), 'A>B', { kind: 'positive', color: '#1a7f37' });
    expect(colourOf(c, 'A>B')).toBeUndefined();
    expect(colourOf(updateArrow(c, 'A>B', { color: '#111111' }), 'A>B')).toBe('#111111');
  });

  it('hides and shows an arrow without moving anything', () => {
    const c = updateArrow(chain(), 'B>C', { hidden: true });
    expect(c.arrows.find((a) => a.id === 'B>C')!.hidden).toBe(true);
    expect(c.rows.map((r) => r.boxes.map((b) => b.id))).toEqual([['A'], ['B'], ['C'], ['D']]);
    const back = updateArrow(c, 'B>C', { hidden: false });
    expect('hidden' in back.arrows.find((a) => a.id === 'B>C')!).toBe(false);
  });
});

describe('a sideways arrow', () => {
  const beside = (): Chart =>
    normalize({ ...chain(), rows: [{ id: 'r1', boxes: ['A', 'S'].map((id) => ({ id, text: id, style: {} })) }], arrows: [{ id: 'A>S', from: 'A', to: 'S', kind: 'default', label: '', side: 'right' }] });

  it('is turned round where it is, and keeps its host', () => {
    const c = updateArrow(beside(), 'A>S', { up: true });
    expect(c.arrows).toEqual([{ id: 'A>S', from: 'A', to: 'S', kind: 'default', label: '', side: 'right', up: true }]);
    expect(updateArrow(c, 'A>S', { up: false }).arrows[0].up).toBeUndefined();
    expect(updateArrow(beside(), 'A>S', { from: 'S' })).toEqual(beside());
  });

  it('has no note boxes', () => {
    const c = beside();
    expect(addSideBox(c, 'A>S', 'note')).toEqual({ chart: c, boxId: '' });
    const forced = normalize({ ...c, sideBoxes: [{ id: 's1', text: 'note', style: {}, arrowId: 'A>S', kind: 'default' }] });
    expect(forced.sideBoxes).toEqual([]);
  });
});

describe('isEmptyChart', () => {
  it('is a chart with no text in its boxes and no notes', () => {
    const c = emptyChart();
    const blank = updateBoxText(c, c.rows[0].boxes[0].id, '  ');
    expect(isEmptyChart(blank)).toBe(true);
    expect(isEmptyChart(updateBoxText(c, c.rows[0].boxes[0].id, 'Stress'))).toBe(false);
    expect(isEmptyChart({ ...blank, notes: 'Stress raises cortisol.' })).toBe(false);
    expect(isEmptyChart({ ...blank, notes: '   ' })).toBe(true);
  });

  it('is a blank chart whose name, still the one it was made with, is in Title Case', () => {
    const c = emptyChart();
    const blank = updateBoxText(c, c.rows[0].boxes[0].id, '');
    expect(isEmptyChart({ ...blank, name: 'Untitled Flowchart' })).toBe(true);
    expect(isDefaultName('Untitled Flowchart')).toBe(true);
    expect(isDefaultName('Untitled flowchart of stress')).toBe(false);
  });

  it('is not a chart with anything else the user made: terms, a text list, categories, kept texts, a name, settings, boxes or arrows', () => {
    const c = emptyChart();
    const blank = updateBoxText(c, c.rows[0].boxes[0].id, '');
    expect(isEmptyChart({ ...blank, terms: { Insulin: { meaning: 'A hormone' } } })).toBe(false);
    expect(isEmptyChart({ ...blank, textList: 'Insulin' })).toBe(false);
    expect(isEmptyChart({ ...blank, textList: ' \n ' })).toBe(true);
    expect(isEmptyChart({ ...blank, categories: [{ id: 'k1', name: 'Hormones', color: '#1f6feb' }] })).toBe(false);
    expect(isEmptyChart({ ...blank, keepCase: ['ph'] })).toBe(false);
    expect(isEmptyChart({ ...blank, name: 'Stress response' })).toBe(false);
    expect(isEmptyChart({ ...blank, settings: { ...blank.settings, labelFontSize: blank.settings.labelFontSize + 2 } })).toBe(false);
    expect(isEmptyChart(addChildBox(blank, blank.rows[0].boxes[0].id).chart)).toBe(false);
  });
});

describe('clearLabel', () => {
  it('keeps the text as a term', () => {
    const c = normalize({
      ...emptyChart(),
      rows: [{ id: 'r0', boxes: [{ id: 'A', text: 'A', style: {} }] }, { id: 'r1', boxes: [{ id: 'B', text: 'B', style: {} }] }],
      arrows: [{ id: 'A>B', from: 'A', to: 'B', kind: 'default', label: 'Blocks' }],
    });
    const x = clearLabel(c, 'A>B');
    expect(x.arrows[0].label).toBe('');
    expect(x.textList?.split('\n')).toContain('Blocks');
  });
});
