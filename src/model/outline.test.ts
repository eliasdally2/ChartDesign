import { describe, expect, it } from 'vitest';
import { normalize } from './graph';
import { parseNL } from './nl';
import { addArrow, addSideBox, addUpArrow, emptyChart, sampleChart, updateArrow, updateBoxStyle, updateBoxText } from './ops';
import { addSideChart } from './sideChart';
import { randomFull, rng } from '../test/randomCharts';
import {
  addAboveItem,
  addBesideItem,
  addChildItem,
  addItemAfter,
  addLink,
  addStepOnArrow,
  boxArrows,
  canArrow,
  canAddAbove,
  canAddBeside,
  canAddStep,
  canIndent,
  canOutdent,
  canPlaceItem,
  chartFromOutline,
  commitTyped,
  dropItem,
  indentItem,
  linkTargets,
  moveItem,
  moveUnder,
  outdentItem,
  outline,
  parseOutlineText,
  pasteItems,
  placeItem,
  readTyped,
  canPointToBox,
  pointToBox,
  removeBranch,
  removeItem,
  setOwnArrow,
} from './outline';
import type { Chart } from './types';
import type { BoxArrow } from './outline';

/** A chart from row lists of ids and [from, to] pairs; arrow ids are `from>to`, texts are the ids. */
function mk(rows: string[][], arrows: [string, string, ('left' | 'right')?][]): Chart {
  const c = emptyChart();
  return normalize({
    ...c,
    rows: rows.map((r, i) => ({ id: `r${i}`, boxes: r.map((id) => ({ id, text: id, style: {} })) })),
    arrows: arrows.map(([from, to, side]) => ({ id: `${from}>${to}`, from, to, kind: 'default', label: '', ...(side ? { side } : {}) })),
  });
}

/**
 * The list as lines: indent, the item's own arrow (↓ ↑ ∅, none when it has none; → ← the way it points for a
 * box beside its host, ∅→ ∅← with no line), text, label; links as ~↑ / ~↓.
 */
function show(c: Chart): string[] {
  const out: string[] = [];
  for (const it of outline(c)) {
    const a = it.arrow;
    const sideways = it.side ? ((it.side === 'right') !== !!a!.up ? '→' : '←') : '';
    const glyph = !a ? '' : it.side ? (a.hidden ? `∅${it.side === 'right' ? '→' : '←'}` : sideways) : a.hidden ? '∅' : a.up ? '↑' : '↓';
    out.push(`${'  '.repeat(it.depth)}${glyph}${it.box.text}${a?.label ? ` (${a.label})` : ''}`);
    for (const l of it.links) out.push(`${'  '.repeat(it.depth + 1)}~${l.dir === 'up' ? '↑' : '↓'}${l.other.text}${l.arrow.label ? ` (${l.arrow.label})` : ''}`);
  }
  return out;
}
const rows = (c: Chart) => c.rows.map((r) => r.boxes.map((b) => b.id));
const arrow = (c: Chart, id: string) => c.arrows.find((a) => a.id === id)!;

const tree = () => mk([['A'], ['B', 'C'], ['D']], [['A', 'B'], ['A', 'C'], ['B', 'D']]);

describe('outline', () => {
  it('lists each box under the box it hangs from, with its own arrow', () => {
    expect(show(tree())).toEqual(['A', '  ↓B', '    ↓D', '  ↓C']);
    const items = outline(tree());
    expect(items.map((i) => i.row)).toEqual([0, 1, 2, 1]);
    expect(items[2]).toMatchObject({ parent: 'B', arrow: { id: 'B>D' } });
    expect(items[0].parent).toBeUndefined();
  });

  it('shows an arrow that is not a box’s own under the box it starts at', () => {
    // n5 hangs under n3; the arrow from n4 is a link under n4.
    expect(show(sampleChart())).toEqual([
      'High blood glucose',
      '  ↓Pancreatic β-cells release insulin',
      '    ↓Glucose uptake into muscle and fat (GLUT4 translocation)',
      '      ↓Blood glucose falls',
      '    ↓Hepatic glucose output (gluconeogenesis)',
      '      ~↓Blood glucose falls',
    ]);
    // Feedback: under the box it leaves, pointing up.
    const fb = addUpArrow(tree(), 'D', 'A', 'negative', 'feedback');
    expect(show(fb)).toEqual(['A', '  ↓B', '    ↓D', '      ~↑A (feedback)', '  ↓C']);
    // An arrow down past a row: under the higher box.
    expect(show(addArrow(tree(), 'A', 'D'))).toEqual(['A', '  ~↓D', '  ↓B', '    ↓D', '  ↓C']);
  });

  it('puts a box with no arrow at its row, after the box above it', () => {
    const c = mk([['A'], ['B']], []);
    expect(show(c)).toEqual(['A', '  B']);
    expect(outline(c)[1]).toMatchObject({ depth: 1, parent: 'A' });
    expect(outline(c)[1].arrow).toBeUndefined();
  });

  it('shows an upward and a hidden own arrow', () => {
    let c = updateArrow(tree(), 'A>C', { up: true });
    c = updateArrow(c, 'B>D', { hidden: true });
    expect(show(c)).toEqual(['A', '  ↓B', '    ∅D', '  ↑C']);
  });
});

describe('adding items', () => {
  it('adds an item after another, at the same level and with an arrow from the same box', () => {
    const { chart, boxId } = addItemAfter(tree(), 'B', 'New');
    expect(show(chart)).toEqual(['A', '  ↓B', '    ↓D', '  ↓New', '  ↓C']);
    expect(rows(chart)[1]).toEqual(['B', boxId, 'C']);
  });

  it('adds a top item after a top item, with no arrow', () => {
    const { chart, boxId } = addItemAfter(tree(), 'A', 'Other');
    expect(show(chart)).toEqual(['A', '  ↓B', '    ↓D', '  ↓C', 'Other']);
    expect(rows(chart)[0]).toEqual(['A', boxId]);
  });

  it('adds an item under another, last', () => {
    const { chart } = addChildItem(tree(), 'A', 'New');
    expect(show(chart)).toEqual(['A', '  ↓B', '    ↓D', '  ↓C', '  ↓New']);
    expect(show(addChildItem(tree(), 'D', 'Deep').chart)).toEqual(['A', '  ↓B', '    ↓D', '      ↓Deep', '  ↓C']);
  });
});

describe('level down and up', () => {
  it('hangs an item under the item above it at its level, one row lower, keeping its arrow’s look', () => {
    let c = updateArrow(tree(), 'A>C', { kind: 'negative', label: 'blocks', color: '#1f6feb' });
    expect(canIndent(c, 'C')).toBe(true);
    c = indentItem(c, 'C');
    expect(show(c)).toEqual(['A', '  ↓B', '    ↓D', '    ↓C (blocks)']);
    expect(rows(c)).toEqual([['A'], ['B'], ['D', 'C']]);
    expect(arrow(c, 'A>C')).toMatchObject({ from: 'B', to: 'C', kind: 'negative', label: 'blocks', color: '#1f6feb' });
  });

  it('does nothing for the first item of its level', () => {
    expect(canIndent(tree(), 'B')).toBe(false);
    expect(indentItem(tree(), 'B')).toEqual(tree());
    expect(canIndent(tree(), 'A')).toBe(false);
  });

  it('takes everything under the item along', () => {
    const c = mk([['A'], ['B', 'E'], ['F'], ['G']], [['A', 'B'], ['A', 'E'], ['E', 'F'], ['F', 'G']]);
    const d = indentItem(c, 'E');
    expect(show(d)).toEqual(['A', '  ↓B', '    ↓E', '      ↓F', '        ↓G']);
    expect(rows(d)).toEqual([['A'], ['B'], ['E'], ['F'], ['G']]);
    // And back up again.
    expect(canOutdent(d, 'E')).toBe(true);
    const u = outdentItem(d, 'E');
    expect(show(u)).toEqual(['A', '  ↓B', '  ↓E', '    ↓F', '      ↓G']);
    expect(rows(u)).toEqual([['A'], ['B', 'E'], ['F'], ['G']]);
  });

  it('level up makes the item the next one after the box it hung from', () => {
    const c = outdentItem(tree(), 'D');
    expect(show(c)).toEqual(['A', '  ↓B', '  ↓D', '  ↓C']);
    expect(arrow(c, 'B>D')).toMatchObject({ from: 'A', to: 'D' });
    expect(rows(c)).toEqual([['A'], ['B', 'D', 'C']]);
  });

  it('level up to the top leaves the item with no arrow', () => {
    const c = outdentItem(tree(), 'B');
    expect(show(c)).toEqual(['A', '  ↓C', 'B', '  ↓D']);
    expect(rows(c)).toEqual([['A', 'B'], ['C', 'D']]);
    expect(c.arrows.map((a) => a.id).sort()).toEqual(['A>C', 'B>D']);
    expect(canOutdent(c, 'B')).toBe(false);
    expect(outdentItem(c, 'A')).toEqual(c);
  });

  it('gives a top item an arrow when it goes a level down', () => {
    const c = mk([['A', 'B']], []);
    expect(show(indentItem(c, 'B'))).toEqual(['A', '  ↓B']);
  });

  it('keeps other arrows pointing the way they did, and drops one whose boxes end up in one row', () => {
    // E points back up at A; C is linked down to E.
    let c = mk([['A'], ['B', 'C'], ['D'], ['E']], [['A', 'B'], ['A', 'C'], ['B', 'D'], ['D', 'E']]);
    c = addUpArrow(c, 'E', 'A', 'negative', 'feedback');
    c = addArrow(c, 'C', 'E');
    expect(show(c)).toEqual(['A', '  ↓B', '    ↓D', '      ↓E', '        ~↑A (feedback)', '  ↓C', '    ~↓E']);
    const u = outdentItem(c, 'D');
    // E is now in row 2: still fed back to A, still reached from C (now from the row above it).
    expect(show(u)).toEqual(['A', '  ↓B', '  ↓D', '    ↓E', '      ~↑A (feedback)', '  ↓C', '    ~↓E']);
    const v = outdentItem(u, 'E');
    // E in row 1 beside C: the arrow from C cannot stay.
    expect(show(v)).toEqual(['A', '  ↓B', '  ↓D', '  ↓E', '    ~↑A (feedback)', '  ↓C']);
  });
});

describe('moving, removing', () => {
  it('moves an item among the items of its level', () => {
    expect(show(moveItem(tree(), 'C', -1))).toEqual(['A', '  ↓C', '  ↓B', '    ↓D']);
    expect(moveItem(tree(), 'B', -1)).toEqual(tree());
    expect(show(moveItem(tree(), 'B', 1))).toEqual(['A', '  ↓C', '  ↓B', '    ↓D']);
  });

  it('removing an item moves what hung under it up to the box above', () => {
    let c = updateArrow(tree(), 'B>D', { kind: 'negative', label: 'x' });
    c = removeItem(c, 'B');
    expect(show(c)).toEqual(['A', '  ↓D (x)', '  ↓C']);
    expect(arrow(c, 'B>D')).toMatchObject({ from: 'A', kind: 'negative' });
    expect(rows(c)).toEqual([['A'], ['D', 'C']]);
  });

  it('removing the top item leaves its items at the top', () => {
    expect(show(removeItem(tree(), 'A'))).toEqual(['B', '  ↓D', 'C']);
  });

  it('removing a last item just removes it', () => {
    expect(show(removeItem(tree(), 'D'))).toEqual(['A', '  ↓B', '  ↓C']);
    expect(rows(removeItem(tree(), 'D'))).toEqual([['A'], ['B', 'C']]);
  });
});

describe('an item’s own arrow', () => {
  it('turns it up, hides it and shows it again, in place', () => {
    const up = setOwnArrow(tree(), 'C', { dir: 'up' });
    expect(show(up)).toEqual(['A', '  ↓B', '    ↓D', '  ↑C']);
    const none = setOwnArrow(up, 'C', { dir: 'none' });
    expect(show(none)).toEqual(['A', '  ↓B', '    ↓D', '  ∅C']);
    expect(rows(none)).toEqual(rows(tree()));
    expect(show(setOwnArrow(none, 'C', { dir: 'down' }))).toEqual(show(tree()));
  });

  it('sets type, colour, line and label', () => {
    const c = setOwnArrow(tree(), 'C', { kind: 'negative', label: 'blocks', color: '#8250df', line: { dash: 'dashed' } });
    expect(arrow(c, 'A>C')).toMatchObject({ kind: 'negative', label: 'blocks', color: '#8250df', line: { dash: 'dashed' } });
  });

  it('gives a box with no arrow one from the box above it', () => {
    const c = mk([['A'], ['B']], []);
    expect(show(setOwnArrow(c, 'B', { dir: 'down', label: 'then' }))).toEqual(['A', '  ↓B (then)']);
    expect(show(setOwnArrow(c, 'B', { dir: 'up' }))).toEqual(['A', '  ↑B']);
    // A top item has no box above it.
    expect(setOwnArrow(c, 'A', { dir: 'down' })).toEqual(c);
  });
});

describe('links', () => {
  it('adds an arrow to any box in another row, up or down by where it is', () => {
    expect(show(addLink(tree(), 'D', 'A'))).toEqual(['A', '  ↓B', '    ↓D', '      ~↑A', '  ↓C']);
    expect(show(addLink(tree(), 'C', 'D'))).toEqual(['A', '  ↓B', '    ↓D', '  ↓C', '    ~↓D']);
    // Not within a row, not to itself, not twice.
    expect(addLink(tree(), 'B', 'C')).toEqual(tree());
    expect(addLink(tree(), 'B', 'B')).toEqual(tree());
    const once = addLink(tree(), 'D', 'A');
    expect(addLink(once, 'D', 'A')).toEqual(once);
  });

  it('offers the boxes an arrow can go to', () => {
    const names = (id: string) => linkTargets(tree(), id).map((x) => `${x.box.id}${x.ok ? '' : '!'}`);
    // D can point back up at B, which points down at it.
    expect(names('D')).toEqual(['A', 'B', 'C']);
    // B already has its arrow to D, and C is at B's own level.
    expect(names('B')).toEqual(['A', 'D!', 'C!']);
  });
});

describe('text to list', () => {
  it('reads indents, bullets and numbers as levels', () => {
    expect(parseOutlineText('Stress\n  Hypothalamus\n    Pituitary\n  Other')).toEqual([
      { depth: 0, text: 'Stress' },
      { depth: 1, text: 'Hypothalamus' },
      { depth: 2, text: 'Pituitary' },
      { depth: 1, text: 'Other' },
    ]);
    expect(parseOutlineText('- A\n\t- B\n\t\t* C\n1. D\n\n   2) E').map((i) => `${i.depth}${i.text}`)).toEqual(['0A', '1B', '2C', '0D', '1E']);
    // A level cannot be skipped: an item is at most one deeper than the one before.
    expect(parseOutlineText('A\n        B\n    C').map((i) => `${i.depth}${i.text}`)).toEqual(['0A', '1B', '1C']);
    expect(parseOutlineText('   \n')).toEqual([]);
  });

  it('reads a list copied from Word, whose levels are its bullets', () => {
    const levels = (t: string) => parseOutlineText(t).map((i) => `${i.depth}${i.text}`);
    // Word writes the second level as "o" and the third as a square, with a tab after each.
    expect(levels('•\tStress\no\tCRH released\n§\tACTH\no\tAdrenaline\n•\tInfection')).toEqual(['0Stress', '1CRH released', '2ACTH', '1Adrenaline', '0Infection']);
    expect(levels('\uF0B7\tStress\no\tCRH\n\uF0A7\tACTH')).toEqual(['0Stress', '1CRH', '2ACTH']);
    // The same list with its indents kept is no deeper for it.
    expect(levels('•\tStress\n\to\tCRH\n\t\t§\tACTH\n•\tInfection')).toEqual(['0Stress', '1CRH', '2ACTH', '0Infection']);
    expect(levels('• Stress\n◦ CRH\n▪ ACTH')).toEqual(['0Stress', '1CRH', '2ACTH']);
    // Numbered: 1. then a. then i.
    expect(levels('1.\tAxis\na.\tHypothalamus\ni.\tCRH\nii.\tAVP\nb.\tPituitary\n2.\tFeedback')).toEqual(['0Axis', '1Hypothalamus', '2CRH', '2AVP', '1Pituitary', '0Feedback']);
    expect(levels('1.\tA\nh.\tEighth\ni.\tNinth')).toEqual(['0A', '1Eighth', '1Ninth']);
  });

  it('leaves a letter that is part of the text', () => {
    const texts = (t: string) => parseOutlineText(t).map((i) => i.text);
    expect(texts('n. vagus\no negative blood\na) first')).toEqual(['n. vagus', 'o negative blood', 'a) first']);
  });

  it('builds a chart from a list', () => {
    const c = chartFromOutline(parseOutlineText('Stress\n  Hypothalamus\n    Pituitary\n  Other\nSecond'), emptyChart('Mine'));
    expect(show(c)).toEqual(['Stress', '  ↓Hypothalamus', '    ↓Pituitary', '  ↓Other', 'Second']);
    expect(c.name).toBe('Mine');
  });

  it('pastes lines as items after an item', () => {
    const { chart } = pasteItems(tree(), 'C', parseOutlineText('X\n  Y\nZ'));
    expect(show(chart)).toEqual(['A', '  ↓B', '    ↓D', '  ↓C', '  ↓X', '    ↓Y', '  ↓Z']);
    // Into an empty item: the first line fills it.
    const blank = addItemAfter(tree(), 'C', '');
    const filled = pasteItems(blank.chart, blank.boxId, parseOutlineText('X\n  Y'));
    expect(show(filled.chart)).toEqual(['A', '  ↓B', '    ↓D', '  ↓C', '  ↓X', '    ↓Y']);
  });
  it('reads pasted lines of connections: the arrow’s items under the line’s first box, and so are the indented lines', () => {
    const id = emptyChart().rows[0].boxes[0].id;
    const blank = updateBoxText(emptyChart(), id, '');
    const { chart } = pasteItems(blank, id, parseOutlineText('Stress → CRH\n\tCortisol'));
    expect(show(chart)).toEqual(['Stress', '  ↓CRH', '  ↓Cortisol']);
  });

  it('reads arrow words in a pasted line', () => {
    const id = emptyChart().rows[0].boxes[0].id;
    const { chart } = pasteItems(updateBoxText(emptyChart(), id, ''), id, parseOutlineText('Insulin → inhibits → Glucose output'));
    expect(show(chart)).toEqual(['Insulin', '  ↓Glucose output']);
    expect(chart.arrows[0].kind).toBe('negative');
  });
});

describe('what a typed item says', () => {
  it('leaves plain text as it is', () => {
    expect(readTyped('Cortisol rises')).toEqual([{ text: 'Cortisol rises' }]);
    expect(readTyped('  Low-dose (5 mg) aspirin ')).toEqual([{ text: 'Low-dose (5 mg) aspirin' }]);
    expect(readTyped('-ve feedback')).toEqual([{ text: '-ve feedback' }]);
    expect(readTyped('(optional)')).toEqual([{ text: '(optional)' }]);
    // Brackets that are part of a name: nothing stands between them and the word.
    expect(readTyped('(R)-warfarin')).toEqual([{ text: '(R)-warfarin' }]);
    expect(readTyped('(Pro)renin receptor')).toEqual([{ text: '(Pro)renin receptor' }]);
    expect(readTyped('(+)-catechin')).toEqual([{ text: '(+)-catechin' }]);
    expect(readTyped('(Na+, K+)-ATPase')).toEqual([{ text: '(Na+, K+)-ATPase' }]);
    expect(readTyped('+ (S)-ketamine')).toEqual([{ text: '(S)-ketamine', kind: 'positive' }]);
  });

  it('reads + or - and a space at the start as the arrow’s type', () => {
    expect(readTyped('+ Cortisol')).toEqual([{ text: 'Cortisol', kind: 'positive' }]);
    expect(readTyped('- Insulin')).toEqual([{ text: 'Insulin', kind: 'negative' }]);
    expect(readTyped('⊖ Insulin')).toEqual([{ text: 'Insulin', kind: 'negative' }]);
  });

  it('reads brackets at the start as the arrow’s label, or its type', () => {
    expect(readTyped('(via ACTH) Cortisol')).toEqual([{ text: 'Cortisol', label: 'via ACTH' }]);
    expect(readTyped('(inhibit: negative feedback) CRH')).toEqual([{ text: 'CRH', kind: 'negative', label: 'negative feedback' }]);
    expect(readTyped('(stimulates) CRH')).toEqual([{ text: 'CRH', kind: 'positive' }]);
    expect(readTyped('+ (via ACTH) Cortisol')).toEqual([{ text: 'Cortisol', kind: 'positive', label: 'via ACTH' }]);
  });

  it('splits at arrows into an item and the items under it', () => {
    expect(readTyped('Stress -> + CRH → (via ACTH) Cortisol')).toEqual([
      { text: 'Stress' },
      { text: 'CRH', kind: 'positive' },
      { text: 'Cortisol', label: 'via ACTH' },
    ]);
    expect(readTyped('Stress ->')).toEqual([{ text: 'Stress' }]);
    expect(readTyped('->')).toEqual([{ text: '->' }]);
  });

  it('reads arrow words as the next item’s arrow, as the Lines do', () => {
    expect(readTyped('Insulin → inhibits → Glucose output')).toEqual([{ text: 'Insulin' }, { text: 'Glucose output', kind: 'negative' }]);
    const line = 'ACTH → leads to Cortisol';
    const e = parseNL(line)[0].edges[0];
    expect(readTyped(line)[1]).toEqual({ text: e.head, ...(e.kind ? { kind: e.kind } : {}), ...(e.label ? { label: e.label } : {}) });
    expect(readTyped('A → (inhibit: feedback) B')).toEqual([{ text: 'A' }, { text: 'B', kind: 'negative', label: 'feedback' }]);
  });
});

describe('taking what was typed into the chart', () => {
  it('sets the item’s text and its arrow’s type and label', () => {
    const c = commitTyped(tree(), 'B', '+ (via ACTH) Cortisol');
    expect(show(c.chart)).toEqual(['A', '  ↓Cortisol (via ACTH)', '    ↓D', '  ↓C']);
    expect(arrow(c.chart, 'A>B').kind).toBe('positive');
    expect(c.boxId).toBe('B');
  });

  it('adds the items after an arrow under the item', () => {
    const c = commitTyped(tree(), 'C', 'Stress -> - CRH -> Cortisol');
    expect(show(c.chart)).toEqual(['A', '  ↓B', '    ↓D', '  ↓Stress', '    ↓CRH', '      ↓Cortisol']);
    const crh = outline(c.chart).find((i) => i.box.text === 'CRH')!;
    expect(crh.arrow!.kind).toBe('negative');
    expect(outline(c.chart).find((i) => i.box.id === c.boxId)!.box.text).toBe('Cortisol');
  });

  it('leaves a top item’s text alone, as it has no arrow to set', () => {
    const c = commitTyped(tree(), 'A', '+ Stress');
    expect(show(c.chart)[0]).toBe('+ Stress');
  });

  it('shows a hidden arrow again when a type or label is typed', () => {
    const hidden = setOwnArrow(tree(), 'B', { dir: 'none' });
    const c = commitTyped(hidden, 'B', '- B');
    expect(show(c.chart)[1]).toBe('  ↓B');
    expect(arrow(c.chart, 'A>B').kind).toBe('negative');
  });

  it('changes nothing for plain text that is already the item’s', () => {
    const t = tree();
    expect(commitTyped(t, 'B', 'B').chart).toBe(t);
  });
});

describe('a typed name of a box that is already there', () => {
  const hpa = () => mk([['Stress'], ['CRH'], ['ACTH'], ['Cortisol']], [['Stress', 'CRH'], ['CRH', 'ACTH'], ['ACTH', 'Cortisol']]);
  const count = (c: Chart) => c.rows.reduce((n, r) => n + r.boxes.length, 0);

  it('links to a lower box instead of adding one', () => {
    const c = commitTyped(hpa(), 'CRH', 'CRH → Cortisol');
    expect(count(c.chart)).toBe(4);
    expect(c.chart.arrows.filter((a) => a.from === 'CRH' && a.to === 'Cortisol' && !a.up)).toHaveLength(1);
    expect(c.boxId).toBe('Cortisol');
  });

  it('points up to a higher box, with the type typed', () => {
    const c = commitTyped(hpa(), 'Cortisol', 'Cortisol → (inhibit) CRH');
    expect(count(c.chart)).toBe(4);
    expect(c.chart.arrows.filter((a) => a.from === 'CRH' && a.to === 'Cortisol' && a.up && a.kind === 'negative')).toHaveLength(1);
  });

  it('goes on from the box it linked to', () => {
    const c = commitTyped(mk([['A', 'X'], ['B']], [['X', 'B']]), 'A', 'A → B → C');
    const items = outline(c.chart);
    expect(items.filter((i) => i.box.text === 'B')).toHaveLength(1);
    expect(items.find((i) => i.box.text === 'C')!.parent).toBe('B');
  });

  it('adds a box as before when the box of that name is in the same row', () => {
    const c = commitTyped(tree(), 'B', 'B → C');
    expect(c.chart.rows.flatMap((r) => r.boxes).filter((b) => b.text === 'C')).toHaveLength(2);
  });

  it('never merges the item’s own text into another box', () => {
    const c = commitTyped(tree(), 'B', 'C');
    expect(c.chart.rows.flatMap((r) => r.boxes).filter((b) => b.text === 'C')).toHaveLength(2);
  });
});

describe('a box beside a box', () => {
  /** A, with B and C under it, D under B, and X on the right of B. */
  const withX = () => addBesideItem(tree(), 'B', 'right', 'X');
  const x = () => withX().boxId;
  const idOf = (c: Chart, text: string) => outline(c).find((i) => i.box.text === text)!.box.id;

  it('is added in the row of its host, on the side asked for, with an arrow to it', () => {
    const res = withX();
    expect(rows(res.chart)).toEqual([['A'], ['B', res.boxId, 'C'], ['D']]);
    const a = res.chart.arrows.find((k) => k.to === res.boxId)!;
    expect(a).toMatchObject({ from: 'B', side: 'right', kind: 'default', label: '' });
    expect(a.up).toBeUndefined();
    const left = addBesideItem(tree(), 'B', 'left', 'X');
    expect(rows(left.chart)).toEqual([['A'], [left.boxId, 'B', 'C'], ['D']]);
    expect(left.chart.arrows.find((k) => k.to === left.boxId)).toMatchObject({ from: 'B', side: 'left' });
  });

  it('is listed under its host, before the boxes under it, with the way its arrow points', () => {
    const c = withX().chart;
    expect(show(c)).toEqual(['A', '  ↓B', '    →X', '    ↓D', '  ↓C']);
    expect(outline(c).find((i) => i.box.text === 'X')).toMatchObject({ parent: 'B', side: 'right', depth: 2, row: 1 });
    expect(outline(c).find((i) => i.box.id === 'D')!.side).toBeUndefined();
    expect(show(addBesideItem(c, 'B', 'left', 'L').chart)).toEqual(['A', '  ↓B', '    ←L', '    →X', '    ↓D', '  ↓C']);
  });

  it('is not added where a box already is', () => {
    const c = withX().chart;
    expect(canAddBeside(c, 'B', 'right')).toBe(false);
    expect(canAddBeside(c, 'B', 'left')).toBe(true);
    expect(addBesideItem(c, 'B', 'right', 'Y')).toEqual({ chart: c, boxId: '' });
    // On the left of X is B itself; on its right the line can go on.
    expect(canAddBeside(c, x(), 'left')).toBe(false);
    expect(canAddBeside(c, x(), 'right')).toBe(true);
    const more = addBesideItem(c, x(), 'right', 'Y');
    expect(rows(more.chart)[1]).toEqual(['B', x(), more.boxId, 'C']);
    expect(show(more.chart)).toEqual(['A', '  ↓B', '    →X', '      →Y', '    ↓D', '  ↓C']);
    expect(canAddBeside(c, 'nope', 'left')).toBe(false);
  });

  it('has its arrow turned round, hidden and shown again', () => {
    let c = setOwnArrow(withX().chart, x(), { dir: 'up' });
    expect(show(c)[2]).toBe('    ←X');
    expect(c.arrows.find((a) => a.to === x())).toMatchObject({ from: 'B', side: 'right', up: true });
    c = setOwnArrow(c, x(), { dir: 'none' });
    expect(show(c)[2]).toBe('    ∅→X');
    expect(rows(c)[1]).toEqual(['B', x(), 'C']);
    c = setOwnArrow(c, x(), { dir: 'down' });
    expect(show(c)[2]).toBe('    →X');
    c = setOwnArrow(c, x(), { kind: 'negative', label: 'blocks', color: '#2563eb' });
    expect(c.arrows.find((a) => a.to === x())).toMatchObject({ kind: 'negative', label: 'blocks', color: '#2563eb', side: 'right' });
  });

  it('takes the type and label typed into it', () => {
    const c = commitTyped(withX().chart, x(), '+ (via cAMP) Target');
    expect(show(c.chart)[2]).toBe('    →Target (via cAMP)');
    expect(c.chart.arrows.find((a) => a.to === x())!.kind).toBe('positive');
  });

  it('can have boxes under it, one level further in', () => {
    const res = addChildItem(withX().chart, x(), 'Y');
    expect(rows(res.chart)).toEqual([['A'], ['B', x(), 'C'], ['D', res.boxId]]);
    expect(show(res.chart)).toEqual(['A', '  ↓B', '    →X', '      ↓Y', '    ↓D', '  ↓C']);
  });

  it('is followed, on Enter, by a new box under its host', () => {
    const res = addItemAfter(withX().chart, x(), 'N');
    expect(show(res.chart)).toEqual(['A', '  ↓B', '    →X', '    ↓N', '    ↓D', '  ↓C']);
    expect(rows(res.chart)[2]).toEqual([res.boxId, 'D']);
    // With nothing under the host yet, the row is made.
    const flat = addBesideItem(mk([['A']], []), 'A', 'right', 'X');
    const made = addItemAfter(flat.chart, flat.boxId, 'N');
    expect(show(made.chart)).toEqual(['A', '  →X', '  ↓N']);
  });

  it('goes a level up: after its host, no longer beside it', () => {
    expect(canOutdent(withX().chart, x())).toBe(true);
    const c = outdentItem(setOwnArrow(withX().chart, x(), { label: 'kept' }), x());
    expect(show(c)).toEqual(['A', '  ↓B', '    ↓D', '  ↓X (kept)', '  ↓C']);
    expect(rows(c)).toEqual([['A'], ['B', x(), 'C'], ['D']]);
    expect(c.arrows.find((a) => a.to === x())).toMatchObject({ from: 'A' });
    expect(c.arrows.find((a) => a.to === x())!.side).toBeUndefined();
  });

  it('goes a level down: under the item above it at its level', () => {
    const two = addBesideItem(withX().chart, 'B', 'left', 'L');
    expect(canIndent(two.chart, two.boxId)).toBe(false);
    expect(canIndent(two.chart, x())).toBe(true);
    const c = indentItem(two.chart, x());
    expect(show(c)).toEqual(['A', '  ↓B', '    ←L', '      ↓X', '    ↓D', '  ↓C']);
    expect(rows(c)).toEqual([['A'], [two.boxId, 'B', 'C'], [x(), 'D']]);
    expect(c.arrows.find((a) => a.to === x())).toMatchObject({ from: two.boxId });
    expect(c.arrows.find((a) => a.to === x())!.side).toBeUndefined();
    // A box under the host goes under the box beside it the same way.
    const under = indentItem(withX().chart, 'D');
    expect(show(under)).toEqual(['A', '  ↓B', '    →X', '      ↓D', '  ↓C']);
    expect(rows(under)).toEqual([['A'], ['B', x(), 'C'], ['D']]);
  });

  it('gives a box under it back to its host on level up', () => {
    const y = addChildItem(withX().chart, x(), 'Y');
    const c = outdentItem(y.chart, y.boxId);
    expect(show(c)).toEqual(['A', '  ↓B', '    →X', '    ↓Y', '    ↓D', '  ↓C']);
    expect(rows(c)).toEqual([['A'], ['B', x(), 'C'], [y.boxId, 'D']]);
    expect(c.arrows.find((a) => a.to === y.boxId)).toMatchObject({ from: 'B' });
  });

  it('goes under its host’s host on level up, when it is the second box in a line', () => {
    const y = addBesideItem(withX().chart, x(), 'right', 'Y');
    const c = outdentItem(y.chart, y.boxId);
    expect(show(c)).toEqual(['A', '  ↓B', '    →X', '    ↓Y', '    ↓D', '  ↓C']);
    expect(rows(c)).toEqual([['A'], ['B', x(), 'C'], [y.boxId, 'D']]);
    expect(c.arrows.find((a) => a.to === y.boxId)).toEqual({ id: expect.any(String), from: 'B', to: y.boxId, kind: 'default', label: '' });
  });

  it('takes a box with no arrow under it a row up on level up, after the whole line', () => {
    const base = mk([['A', 'X'], ['Z']], [['A', 'X', 'right']]);
    const c = outdentItem(base, 'Z');
    expect(rows(c)).toEqual([['A', 'X', 'Z']]);
    expect(show(c)).toEqual(['A', '  →X', 'Z']);
  });

  it('is removed with the boxes under it going to its host', () => {
    const y = addChildItem(withX().chart, x(), 'Y');
    const c = removeItem(y.chart, x());
    expect(show(c)).toEqual(['A', '  ↓B', '    ↓Y', '    ↓D', '  ↓C']);
    expect(rows(c)).toEqual([['A'], ['B', 'C'], [y.boxId, 'D']]);
    expect(c.arrows.some((a) => a.side)).toBe(false);
  });

  it('closes the line when a box in the middle of it is removed', () => {
    let c = withX().chart;
    const y = addBesideItem(c, x(), 'right', 'Y');
    c = setOwnArrow(y.chart, y.boxId, { label: 'then' });
    const out = removeItem(c, x());
    expect(show(out)).toEqual(['A', '  ↓B', '    →Y (then)', '    ↓D', '  ↓C']);
    expect(out.arrows.find((a) => a.to === y.boxId)).toMatchObject({ from: 'B', side: 'right' });
  });

  it('takes its host’s place among the items when the host is removed', () => {
    const c = removeItem(withX().chart, 'B');
    expect(show(c)).toEqual(['A', '  ↓X', '  ↓D', '  ↓C']);
    expect(rows(c)).toEqual([['A'], [x(), 'D', 'C']]);
    expect(c.arrows.some((a) => a.side)).toBe(false);
  });

  it('moves with its host, and other boxes move past the two of them', () => {
    const c = withX().chart;
    expect(rows(moveItem(c, 'C', -1))[1]).toEqual(['C', 'B', x()]);
    expect(rows(moveItem(c, 'B', 1))[1]).toEqual(['C', 'B', x()]);
    expect(moveItem(c, x(), 1)).toBe(c);
    expect(moveItem(c, x(), -1)).toBe(c);
    const left = addBesideItem(tree(), 'C', 'left', 'L');
    expect(rows(left.chart)[1]).toEqual(['B', left.boxId, 'C']);
    expect(rows(moveItem(left.chart, 'C', -1))[1]).toEqual([left.boxId, 'C', 'B']);
    expect(rows(moveItem(left.chart, 'B', 1))[1]).toEqual([left.boxId, 'C', 'B']);
  });

  it('takes other arrows as links: from a box in another row, never from one of its row', () => {
    const c = withX().chart;
    const t = linkTargets(c, x());
    expect(t.find((k) => k.box.id === 'B')).toMatchObject({ ok: false, why: 'same level' });
    expect(t.find((k) => k.box.id === 'A')).toMatchObject({ ok: true });
    const linked = addLink(c, 'A', x());
    expect(show(linked)).toEqual(['A', '  ~↓X', '  ↓B', '    →X', '    ↓D', '  ↓C']);
    expect(outline(linked).find((i) => i.box.text === 'X')!.arrow!.side).toBe('right');
    expect(idOf(linked, 'X')).toBe(x());
  });

  it('keeps a box with no arrow under the host, not under the box beside it', () => {
    // Z is in the row below, with no arrow: it sits under A, so a box added beside A does not regroup the list.
    const base = mk([['A', 'X'], ['Z']], [['A', 'X', 'right']]);
    expect(show(base)).toEqual(['A', '  →X', '  Z']);
    expect(outline(base).find((i) => i.box.id === 'Z')).toMatchObject({ parent: 'A', row: 1, depth: 1 });
  });
});

describe('a box with no arrow from the row above', () => {
  // S leads down a chain to Im; In also leads to Im, and nothing leads to In.
  const chain = () => mk([['S'], ['C', 'Ad'], ['AC'], ['Co', 'In'], ['Im']], [['S', 'C'], ['S', 'Ad'], ['C', 'AC'], ['AC', 'Co'], ['Co', 'Im'], ['In', 'Im']]);

  it('is listed with the boxes of its row: after everything under the last box of the row above', () => {
    expect(rows(chain())).toEqual([['S'], ['C', 'Ad'], ['AC'], ['Co', 'In'], ['Im']]);
    expect(show(chain())).toEqual(['S', '  ↓C', '    ↓AC', '      ↓Co', '        ↓Im', '      In', '        ~↓Im', '  ↓Ad']);
    const it = outline(chain()).find((x) => x.box.id === 'In')!;
    expect([it.depth, it.row, it.parent, it.arrow]).toEqual([3, 3, 'AC', undefined]);
  });

  it('can be moved a level, and given an arrow from the box it sits under', () => {
    const c = chain();
    expect(canOutdent(c, 'In')).toBe(true);
    expect(rows(outdentItem(c, 'In'))[2]).toEqual(['AC', 'In']);
    const drawn = setOwnArrow(c, 'In', { dir: 'down' });
    expect(show(drawn)).toContain('      ↓In');
    expect(drawn.arrows.some((a) => a.from === 'AC' && a.to === 'In' && !a.up)).toBe(true);
  });

  it('sits under the box of the row above, not under a box beside that one', () => {
    const c = mk([['A'], ['B', 'D'], ['C']], [['A', 'B'], ['B', 'C'], ['D', 'C']]);
    expect(show(c)).toEqual(['A', '  ↓B', '    ↓C', '  D', '    ~↓C']);
    const { chart } = addBesideItem(c, 'A', 'right', 'S');
    expect(show(chart)).toEqual(['A', '  →S', '  ↓B', '    ↓C', '  D', '    ~↓C']);
    expect(outline(chart).find((x) => x.box.id === 'D')!.parent).toBe('A');
  });

  it('keeps every box once, in a list whose levels never skip one', () => {
    for (const c of [chain(), mk([['A'], ['B', 'D'], ['C']], [['A', 'B'], ['B', 'C'], ['D', 'C']]), mk([['A', 'X'], ['B'], ['C', 'Y'], ['Z']], [['A', 'B'], ['B', 'C'], ['Y', 'Z']])]) {
      const items = outline(c);
      expect(items.map((x) => x.box.id).sort()).toEqual(c.rows.flatMap((r) => r.boxes.map((b) => b.id)).sort());
      items.forEach((x, i) => {
        expect(x.depth, x.box.id).toBeLessThanOrEqual(i ? items[i - 1].depth + 1 : 0);
        if (x.parent) expect(items.find((p) => p.box.id === x.parent)!.depth, x.box.id).toBe(x.depth - 1);
      });
    }
  });
});

describe('a box above a box', () => {
  /** A, with B and C under it; B is also reached from Z; D under B, E under D. */
  const chain = () => {
    const c = mk([['A', 'Z'], ['B', 'C'], ['D'], ['E']], [['A', 'B'], ['A', 'C'], ['Z', 'B'], ['B', 'D'], ['D', 'E']]);
    return updateArrow(c, 'A>B', { kind: 'negative', label: 'blocks', color: '#1f6feb', line: { dash: 'dashed' } });
  };

  it('puts the new box between a box and the box it hangs from, keeping the arrow’s look on the upper arrow', () => {
    expect(canAddAbove(chain(), 'B')).toBe(true);
    const { chart, boxId } = addAboveItem(chain(), 'B', 'New');
    expect(rows(chart)).toEqual([['A', 'Z'], [boxId, 'C'], ['B'], ['D'], ['E']]);
    expect(arrow(chart, 'A>B')).toMatchObject({ from: 'A', to: boxId, kind: 'negative', label: 'blocks', color: '#1f6feb', line: { dash: 'dashed' } });
    const added = chart.arrows.filter((a) => !chain().arrows.some((b) => b.id === a.id));
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ from: boxId, to: 'B', kind: 'default', label: '' });
    expect(added[0].up).toBeUndefined();
    // The other arrow into B still comes from Z.
    expect(arrow(chart, 'Z>B')).toMatchObject({ from: 'Z', to: 'B' });
    expect(show(chart).slice(0, 6)).toEqual(['A', '  ↓New (blocks)', '    ↓B', '      ↓D', '        ↓E', '  ↓C']);
  });

  it('puts the new box at the place of a top box, with an arrow down to it', () => {
    const { chart, boxId } = addAboveItem(tree(), 'A', 'Top');
    expect(rows(chart)).toEqual([[boxId], ['A'], ['B', 'C'], ['D']]);
    expect(show(chart)).toEqual(['Top', '  ↓A', '    ↓B', '      ↓D', '    ↓C']);
    const next = addAboveItem(mk([['A', 'Z'], ['B']], [['A', 'B']]), 'Z', 'New');
    expect(rows(next.chart)).toEqual([['A', next.boxId], ['B', 'Z']]);
    expect(next.chart.arrows.find((a) => a.to === 'Z')).toMatchObject({ from: next.boxId });
  });

  it('keeps an upward or a hidden arrow as it was, on the upper arrow', () => {
    const c = updateArrow(updateArrow(tree(), 'A>B', { up: true }), 'B>D', { hidden: true });
    const up = addAboveItem(c, 'B', 'N');
    expect(arrow(up.chart, 'A>B')).toMatchObject({ from: 'A', to: up.boxId, up: true });
    const hid = addAboveItem(c, 'D', 'N');
    expect(arrow(hid.chart, 'B>D')).toMatchObject({ from: 'B', to: hid.boxId, hidden: true });
    expect(hid.chart.arrows.find((a) => a.to === 'D')).toMatchObject({ from: hid.boxId });
  });

  it('is not offered for a box beside another, and takes the boxes beside a box along', () => {
    const { chart: c, boxId: s } = addBesideItem(tree(), 'B', 'right', 'S');
    expect(canAddAbove(c, s)).toBe(false);
    expect(addAboveItem(c, s, 'N').boxId).toBe('');
    const { chart, boxId } = addAboveItem(c, 'B', 'N');
    expect(rows(chart)).toEqual([['A'], [boxId, 'C'], ['B', s], ['D']]);
    expect(chart.arrows.find((a) => a.to === s)).toMatchObject({ from: 'B', side: 'right' });
  });

  it('moves a box and the boxes beside it down together when an arrow from a moved box needs it lower', () => {
    let c = mk([['A'], ['B', 'C'], ['E']], [['A', 'B'], ['A', 'C'], ['C', 'E']]);
    const beside = addBesideItem(c, 'E', 'right', 'S');
    c = addArrow(beside.chart, 'B', beside.boxId);
    const { chart, boxId } = addAboveItem(c, 'B', 'N');
    expect(rows(chart)).toEqual([['A'], [boxId, 'C'], ['B'], ['E', beside.boxId]]);
    expect(chart.arrows.find((a) => a.to === beside.boxId && a.side)).toMatchObject({ from: 'E', side: 'right' });
    expect(chart.arrows.map((a) => a.id).sort()).toEqual([...c.arrows.map((a) => a.id), chart.arrows.at(-1)!.id].sort());
  });
});

describe('a step on an arrow', () => {
  it('is offered for a shown arrow down to the next row only', () => {
    expect(canAddStep(tree(), 'B>D')).toBe(true);
    expect(canAddStep(tree(), 'nope')).toBe(false);
    expect(canAddStep(updateArrow(tree(), 'A>C', { up: true }), 'A>C')).toBe(false);
    expect(canAddStep(updateArrow(tree(), 'B>D', { hidden: true }), 'B>D')).toBe(false);
    const skip = addArrow(tree(), 'A', 'D');
    expect(canAddStep(skip, skip.arrows.find((a) => a.from === 'A' && a.to === 'D')!.id)).toBe(false);
    const { chart: side, boxId: s } = addBesideItem(tree(), 'C', 'right', 'S');
    expect(canAddStep(side, side.arrows.find((a) => a.to === s)!.id)).toBe(false);
    // An arrow into a box beside another: that box cannot have a box above it.
    const into = addArrow(side, 'A', s);
    expect(canAddStep(into, into.arrows.find((a) => a.from === 'A' && a.to === s)!.id)).toBe(false);
  });

  it('routes only that arrow through the new box when it is not the box’s own arrow', () => {
    const c = addArrow(tree(), 'C', 'D', 'positive', 'via x');
    const link = c.arrows.find((a) => a.from === 'C' && a.to === 'D')!;
    expect(canAddStep(c, link.id)).toBe(true);
    const { chart, boxId } = addStepOnArrow(c, link.id, 'Step');
    expect(rows(chart)).toEqual([['A'], ['B', 'C'], [boxId], ['D']]);
    expect(arrow(chart, link.id)).toMatchObject({ from: 'C', to: boxId, kind: 'positive', label: 'via x' });
    expect(arrow(chart, 'B>D')).toMatchObject({ from: 'B', to: 'D' });
    expect(chart.arrows.find((a) => a.from === boxId)).toMatchObject({ to: 'D', kind: 'default', label: '' });
    expect(outline(chart).find((i) => i.box.id === 'D')!.parent).toBe(boxId);
  });

  it('does nothing for an arrow it is not offered for', () => {
    const c = updateArrow(tree(), 'B>D', { hidden: true });
    expect(addStepOnArrow(c, 'B>D', 'Step')).toEqual({ chart: c, boxId: '' });
  });
});

describe('moving a box under another', () => {
  const c = () => mk([['A'], ['B', 'C'], ['D'], ['E']], [['A', 'B'], ['A', 'C'], ['B', 'D'], ['D', 'E']]);

  it('puts the box and its items under the new box, with its arrow from it', () => {
    const m = moveUnder(c(), 'D', 'C');
    expect(show(m)).toEqual(['A', '  ↓B', '  ↓C', '    ↓D', '      ↓E']);
    expect(arrow(m, 'B>D')).toMatchObject({ from: 'C', to: 'D' });
    expect(show(moveUnder(mk([['A', 'Z']], []), 'Z', 'A'))).toEqual(['A', '  ↓Z']);
  });

  it('does nothing when the new box is under the box', () => {
    expect(rows(moveUnder(c(), 'B', 'E'))).toEqual(rows(c()));
    expect(moveUnder(c(), 'B', 'B').arrows).toEqual(c().arrows);
  });
});

describe('a box above and a step, on random charts', () => {
  const ids = (c: Chart) => c.rows.flatMap((r) => r.boxes.map((b) => b.id));
  const rowOf = (c: Chart) => new Map(c.rows.flatMap((r, i) => r.boxes.map((b) => [b.id, i] as const)));
  function check(before: Chart, res: { chart: Chart; boxId: string }, what: string) {
    const after = res.chart;
    expect(res.boxId, what).not.toBe('');
    expect(ids(after).sort(), what).toEqual([...ids(before), res.boxId].sort());
    const kept = new Set(after.arrows.map((a) => a.id));
    expect(before.arrows.filter((a) => !kept.has(a.id)).map((a) => a.id), what).toEqual([]);
    expect(after.arrows.length, what).toBe(before.arrows.length + 1);
    const row = rowOf(after);
    for (const a of after.arrows) {
      if (a.side) expect(row.get(a.to), `${what}: ${a.id} beside`).toBe(row.get(a.from));
      else expect(row.get(a.to)! > row.get(a.from)!, `${what}: ${a.id} down`).toBe(true);
    }
    for (const a of before.arrows) if (a.side) expect(after.arrows.find((b) => b.id === a.id)!.side, `${what}: ${a.id} still beside`).toBe(a.side);
  }

  it('keeps every box and arrow, adds one box, and keeps every arrow going down the rows', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rand = rng(seed * 31 + 7);
      let c = normalize(randomFull(seed));
      // Some boxes beside others, some of them reached by an arrow from the row above.
      for (let k = 0; k < 2; k++) {
        const all = ids(c);
        const host = all[Math.floor(rand() * all.length)];
        const res = addBesideItem(c, host, rand() < 0.5 ? 'left' : 'right', `side ${k}`);
        if (!res.boxId) continue;
        c = res.chart;
        const r = rowOf(c).get(res.boxId)!;
        if (r > 0 && rand() < 0.6) {
          const above = c.rows[r - 1].boxes;
          c = normalize(addArrow(c, above[Math.floor(rand() * above.length)].id, res.boxId));
        }
      }
      const boxes = ids(c).filter((id) => canAddAbove(c, id));
      const x = boxes[Math.floor(rand() * boxes.length)];
      const above = addAboveItem(c, x, 'New');
      check(c, above, `seed ${seed}, above ${x}`);
      const was = rowOf(c).get(x)!;
      expect(rowOf(above.chart).get(above.boxId), `seed ${seed}`).toBe(was);
      expect(rowOf(above.chart).get(x), `seed ${seed}`).toBe(was + 1);

      const steps = c.arrows.filter((a) => canAddStep(c, a.id));
      if (!steps.length) continue;
      const a = steps[Math.floor(rand() * steps.length)];
      const step = addStepOnArrow(c, a.id, 'Step');
      check(c, step, `seed ${seed}, step on ${a.id}`);
      expect(arrow(step.chart, a.id), `seed ${seed}`).toMatchObject({ from: a.from, to: step.boxId });
      expect(step.chart.arrows.find((b) => b.from === step.boxId), `seed ${seed}`).toMatchObject({ to: a.to });
    }
  });
});

describe('arrows of a box', () => {
  const c = mk([['A'], ['B', 'C'], ['D']], [['A', 'B'], ['A', 'C'], ['B', 'D'], ['C', 'D']]);
  const c2 = addUpArrow(c, 'D', 'A');
  const ends = (l: BoxArrow[]) => l.map((x) => `${x.role}:${x.other.id}`);

  it('canArrow says why an arrow cannot go', () => {
    expect(canArrow(c, 'B', 'C')).toEqual({ ok: false, why: 'same level' });
    expect(canArrow(c, 'A', 'B')).toEqual({ ok: false, why: 'already joined' });
    expect(canArrow(c, 'B', 'A')).toEqual({ ok: true });
    expect(canArrow(c2, 'D', 'A')).toEqual({ ok: false, why: 'already joined' });
    expect(canArrow(c, 'A', 'D')).toEqual({ ok: true });
  });

  it("boxArrows lists a box's arrows by the end it is", () => {
    const a = boxArrows(c2, 'A');
    expect(ends(a.out)).toEqual(['kid:B', 'kid:C']);
    expect(ends(a.into)).toEqual(['extra:D']);
    const d = boxArrows(c2, 'D');
    expect(ends(d.into)).toEqual(['own:B', 'extra:C']);
    expect(ends(d.out)).toEqual(['extra:A']);
    const b = boxArrows(c2, 'B');
    expect(ends(b.out)).toEqual(['kid:D']);
    expect(ends(b.into)).toEqual(['own:A']);
  });

  it('boxArrows puts an own arrow that points up in out, after the kids', () => {
    const x = setOwnArrow(c, 'B', { dir: 'up' });
    expect(ends(boxArrows(x, 'B').out)).toEqual(['kid:D', 'own:A']);
    expect(boxArrows(x, 'B').into).toEqual([]);
  });

  it('boxArrows gives an item with a parent and no arrow an empty own entry', () => {
    const x = mk([['A'], ['B', 'Y']], [['A', 'B']]);
    const into = boxArrows(x, 'Y').into;
    expect(into).toHaveLength(1);
    expect(into[0].role).toBe('own');
    expect(into[0].other.id).toBe('A');
    expect(into[0].arrow).toBeUndefined();
    expect(boxArrows(x, 'A').into).toEqual([]);
  });

  it('boxArrows lists the arrow to a box beside', () => {
    const x = mk([['A', 'S']], [['A', 'S', 'right']]);
    expect(ends(boxArrows(x, 'A').out)).toEqual(['kid:S']);
    expect(ends(boxArrows(x, 'S').into)).toEqual(['own:A']);
  });
});

describe('dropItem', () => {
  it('drops an item at the top, first', () => {
    expect(show(dropItem(tree(), 'D', { depth: 0 }))).toEqual(['D', 'A', '  ↓B', '  ↓C']);
  });

  it('drops an item as the last sub-item of another', () => {
    const c = updateArrow(tree(), 'A>C', { kind: 'positive' });
    const next = dropItem(c, 'C', { after: 'D', depth: 2 });
    expect(show(next)).toEqual(['A', '  ↓B', '    ↓D', '    ↓C']);
    expect(arrow(next, 'A>C')).toMatchObject({ from: 'B', kind: 'positive' });
  });

  it('the same place and level changes nothing', () => {
    expect(show(dropItem(tree(), 'C', { after: 'D', depth: 1 }))).toEqual(show(tree()));
  });

  it('the same gap one level in is the same as indent', () => {
    expect(show(dropItem(tree(), 'C', { after: 'D', depth: 2 }))).toEqual(show(indentItem(tree(), 'C')));
  });

  it('changes nothing for a level with no parent, or a gap inside the item', () => {
    const c = tree();
    expect(dropItem(c, 'C', { depth: 2 })).toBe(c);
    expect(dropItem(c, 'B', { after: 'D', depth: 2 })).toBe(c);
    expect(dropItem(c, 'C', { after: 'A', depth: 3 })).toBe(c);
  });

  it('an item with no arrow gets a plain one', () => {
    const x = mk([['A', 'X'], ['B']], [['A', 'B']]);
    const next = dropItem(x, 'X', { after: 'B', depth: 1 });
    expect(show(next)).toEqual(['A', '  ↓B', '  ↓X']);
    expect(next.arrows.find((a) => a.from === 'A' && a.to === 'X')?.kind).toBe('default');
  });

  it('keeps its links, and a link whose boxes end up in one row goes, its label kept as a term', () => {
    const x = updateArrow(
      mk([['A'], ['B', 'C'], ['D']], [['A', 'B'], ['A', 'C'], ['B', 'D'], ['C', 'D']]),
      'C>D',
      { label: 'Feeds' },
    );
    const next = dropItem(x, 'D', { after: 'C', depth: 1 });
    expect(next.arrows.find((a) => a.id === 'C>D')).toBeUndefined();
    expect(next.textList).toContain('Feeds');
    expect(next.rows.flatMap((r) => r.boxes.map((b) => b.id)).sort()).toEqual(['A', 'B', 'C', 'D']);
  });

  it('never lands between a box and the box beside it', () => {
    const x = mk([['A'], ['B', 'S', 'C']], [['A', 'B'], ['B', 'S', 'right'], ['A', 'C']]);
    expect(rows(dropItem(x, 'C', { after: 'B', depth: 1 }))[1]).toEqual(['B', 'S', 'C']);
    expect(rows(dropItem(x, 'C', { after: 'A', depth: 1 }))[1]).toEqual(['C', 'B', 'S']);
  });

  it('random drops keep every box', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rand = rng(seed * 17 + 3);
      const c = normalize(randomFull(seed));
      const list = outline(c);
      const item = list[Math.floor(rand() * list.length)];
      const i = list.indexOf(item);
      let end = i + 1;
      while (end < list.length && list[end].depth > item.depth) end++;
      const rest = [...list.slice(0, i), ...list.slice(end)];
      const pick = rand() < 0.2 || !rest.length ? undefined : rest[Math.floor(rand() * rest.length)];
      const depth = Math.floor(rand() * ((pick ? pick.depth + 1 : 0) + 1));
      const next = dropItem(c, item.box.id, { after: pick?.box.id, depth });
      const boxes = (x: Chart) => x.rows.flatMap((r) => r.boxes.map((b) => b.id)).sort();
      expect(boxes(next), `seed ${seed}`).toEqual(boxes(c));
      const rowOf = new Map(next.rows.flatMap((r, ri) => r.boxes.map((b) => [b.id, ri] as const)));
      const own = list[i].arrow?.id;
      // An arrow between the item and its new parent may merge into the one that now joins them.
      const now = outline(next).find((it) => it.box.id === item.box.id)!.parent;
      for (const a of c.arrows) {
        if (a.id === own || next.arrows.some((b) => b.id === a.id)) continue;
        if ([a.from, a.to].sort().join() === [item.box.id, now].sort().join()) continue;
        expect(rowOf.get(a.from), `seed ${seed}: ${a.id} gone`).toBe(rowOf.get(a.to));
      }
      for (const a of next.arrows) if (!a.side) expect(rowOf.get(a.from), `seed ${seed}: ${a.id}`).not.toBe(rowOf.get(a.to));
    }
  });
});

describe('placeItem', () => {
  it('left turns an item into a box beside its parent', () => {
    const c = updateArrow(tree(), 'A>B', { label: 'Raises' });
    const next = placeItem(c, 'B', 'left');
    expect(show(next)).toEqual(['A', '  ←B (Raises)', '    ↓D', '  ↓C']);
    expect(rows(next)[0]).toEqual(['B', 'A']);
  });

  it('under brings a box beside back under its parent', () => {
    const x = mk([['A', 'S'], ['D']], [['A', 'S', 'right'], ['S', 'D']]);
    const next = placeItem(x, 'S', 'under');
    expect(show(next)).toEqual(['A', '  ↓S', '    ↓D']);
    expect(rows(next)).toEqual([['A'], ['S'], ['D']]);
  });

  it('keeps the boxes beside an item next to it', () => {
    const x = mk([['A', 'W'], ['L', 'B']], [['A', 'W', 'right'], ['A', 'B'], ['B', 'L', 'left']]);
    const next = placeItem(x, 'B', 'left');
    expect(rows(next)[0]).toEqual(['L', 'B', 'A', 'W']);
    expect(show(next)).toEqual(['A', '  ←B', '    ←L', '  →W']);
    const y = mk([['A', 'W'], ['B', 'R']], [['A', 'W', 'right'], ['A', 'B'], ['B', 'R', 'right']]);
    expect(canPlaceItem(y, 'B', 'left')).toBe(false);
    expect(placeItem(y, 'B', 'left')).toBe(y);
    expect(canPlaceItem(x, 'B', 'right')).toBe(false);
  });

  it('keeps boxes beside an item next to it when it moves a level', () => {
    const x = mk([['A'], ['L', 'B', 'R'], ['D']], [['A', 'B'], ['B', 'L', 'left'], ['B', 'R', 'right'], ['B', 'D']]);
    expect(rows(outdentItem(x, 'B'))[0]).toEqual(['A', 'L', 'B', 'R']);
  });

  it('canPlaceItem says no where it cannot', () => {
    const c = tree();
    for (const p of ['under', 'left', 'right'] as const) expect(canPlaceItem(c, 'A', p)).toBe(false);
    expect(canPlaceItem(c, 'B', 'under')).toBe(false);
    expect(placeItem(c, 'B', 'under')).toBe(c);
    const x = mk([['A', 'S'], ['C']], [['A', 'S', 'right'], ['A', 'C']]);
    expect(canPlaceItem(x, 'C', 'right')).toBe(false);
    expect(placeItem(x, 'C', 'right')).toBe(x);
    expect(canPlaceItem(x, 'S', 'right')).toBe(false);
    const note = addSideBox(tree(), 'A>B').chart;
    expect(canPlaceItem(note, 'B', 'left')).toBe(false);
    expect(placeItem(note, 'B', 'left')).toBe(note);
    const flow = addSideChart(tree(), 'A>B').chart;
    expect(canPlaceItem(flow, 'B', 'left')).toBe(false);
    expect(placeItem(flow, 'B', 'left')).toBe(flow);
  });
});

describe('removeBranch and pointToBox', () => {
  it('removeBranch removes an item and everything under it, keeping their texts as terms', () => {
    const next = removeBranch(tree(), 'B');
    expect(show(next)).toEqual(['A', '  ↓C']);
    expect(next.textList).toContain('B');
    expect(next.textList).toContain('D');
  });

  it("pointToBox draws the parent's arrow to the other box instead", () => {
    let x = mk([['A'], ['B', 'C'], ['X']], [['A', 'B'], ['A', 'C'], ['B', 'X']]);
    x = updateArrow(x, 'A>C', { kind: 'negative', label: 'Blocks', line: { dash: 'dashed' } });
    expect(canPointToBox(x, 'C', 'X')).toBe(true);
    const next = pointToBox(x, 'C', 'X');
    expect(next.rows.flatMap((r) => r.boxes.map((b) => b.id))).not.toContain('C');
    const made = next.arrows.filter((a) => !x.arrows.some((o) => o.id === a.id));
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ from: 'A', to: 'X', kind: 'negative', label: 'Blocks', line: { dash: 'dashed' } });
    expect(made[0].up).toBeFalsy();
    expect(next.textList ?? '').toEqual(x.textList ?? '');
  });

  it('pointToBox points up at a higher box', () => {
    const x = mk([['A', 'E'], ['B', 'C'], ['D']], [['A', 'B'], ['A', 'C'], ['B', 'D']]);
    const next = pointToBox(x, 'D', 'E');
    expect(next.arrows.some((a) => a.from === 'E' && a.to === 'B' && a.up === true)).toBe(true);
  });

  it('pointToBox is offered only where nothing but the line’s box and its own arrow would go', () => {
    // A with B and C under it, D under B; X in D's row. C is the line being typed.
    const x = mk([['A'], ['B', 'C'], ['D', 'X']], [['A', 'B'], ['A', 'C'], ['B', 'D']]);
    expect(canPointToBox(x, 'C', 'X')).toBe(true);
    const typed = addItemAfter(x, 'C', 'X');
    expect(canPointToBox(typed.chart, typed.boxId, 'X')).toBe(true);
    const lose: [string, Chart][] = [
      ['another arrow out', addArrow(x, 'C', 'D')],
      ['an arrow in from another box', addUpArrow(x, 'D', 'C')],
      ['a note box on its arrow', addSideBox(x, 'A>C', 'Note').chart],
      ['a flow chart beside its arrow', addSideChart(x, 'A>C').chart],
      ['a look of its own', updateBoxStyle(x, 'C', { fill: '#fde68a' })],
      ['a category', { ...x, rows: x.rows.map((r) => ({ ...r, boxes: r.boxes.map((b) => (b.id === 'C' ? { ...b, category: 'k1' } : b)) })) }],
    ];
    for (const [what, c] of lose) {
      expect(canPointToBox(c, 'C', 'X'), what).toBe(false);
      expect(pointToBox(c, 'C', 'X'), what).toBe(c);
    }
    // A look put back to the chart's is none.
    expect(canPointToBox(updateBoxStyle(x, 'C', { fill: undefined }), 'C', 'X')).toBe(true);
  });

  it('pointToBox does nothing where it cannot', () => {
    const c = tree();
    for (const [id, other] of [['D', 'C'], ['D', 'B'], ['C', 'B'], ['B', 'C'], ['A', 'D']]) {
      expect(canPointToBox(c, id, other)).toBe(false);
      expect(pointToBox(c, id, other)).toBe(c);
    }
  });
});
