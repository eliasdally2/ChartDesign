import { describe, expect, it } from 'vitest';
import { normalize } from './graph';
import { addArrow, addUpArrow, emptyChart, sampleChart, updateArrow } from './ops';
import {
  addChildItem,
  addItemAfter,
  addLink,
  canIndent,
  canOutdent,
  chartFromOutline,
  commitTyped,
  indentItem,
  linkTargets,
  moveItem,
  outdentItem,
  outline,
  parseOutlineText,
  pasteItems,
  readTyped,
  removeItem,
  setOwnArrow,
} from './outline';
import type { Chart } from './types';

/** A chart from row lists of ids and [from, to] pairs; arrow ids are `from>to`, texts are the ids. */
function mk(rows: string[][], arrows: [string, string][]): Chart {
  const c = emptyChart();
  return normalize({
    ...c,
    rows: rows.map((r, i) => ({ id: `r${i}`, boxes: r.map((id) => ({ id, text: id, style: {} })) })),
    arrows: arrows.map(([from, to]) => ({ id: `${from}>${to}`, from, to, kind: 'default', label: '' })),
  });
}

/** The list as lines: indent, the item's own arrow (↓ ↑ ∅, none when it has none), text, label; links as ~↑ / ~↓. */
function show(c: Chart): string[] {
  const out: string[] = [];
  for (const it of outline(c)) {
    const a = it.arrow;
    const glyph = !a ? '' : a.hidden ? '∅' : a.up ? '↑' : '↓';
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
});

describe('what a typed item says', () => {
  it('leaves plain text as it is', () => {
    expect(readTyped('Cortisol rises')).toEqual([{ text: 'Cortisol rises' }]);
    expect(readTyped('  Low-dose (5 mg) aspirin ')).toEqual([{ text: 'Low-dose (5 mg) aspirin' }]);
    expect(readTyped('-ve feedback')).toEqual([{ text: '-ve feedback' }]);
    expect(readTyped('(optional)')).toEqual([{ text: '(optional)' }]);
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
