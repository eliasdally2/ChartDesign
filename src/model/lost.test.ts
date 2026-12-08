import { describe, expect, it } from 'vitest';
import { normalize } from './graph';
import { lostArrows, lostNotice } from './lost';
import { emptyChart } from './ops';
import { dropItem, removeBranch } from './outline';
import type { Chart } from './types';

/** Boxes by id (texts from `texts` when given), arrows as [from, to, hidden?]. */
function mk(rows: string[][], arrows: [string, string, boolean?][], texts: Record<string, string> = {}): Chart {
  const c = emptyChart();
  return normalize({
    ...c,
    rows: rows.map((r, i) => ({ id: `r${i}`, boxes: r.map((id) => ({ id, text: texts[id] ?? id, style: {} })) })),
    arrows: arrows.map(([from, to, hidden]) => ({
      id: `${from}>${to}`,
      from,
      to,
      kind: 'default',
      label: '',
      ...(hidden ? { hidden: true } : {}),
    })),
  });
}

const tree = (hidden = false) =>
  mk([['A'], ['B', 'C'], ['D']], [['A', 'B'], ['A', 'C'], ['B', 'D', hidden]]);

describe('lostNotice', () => {
  it('names an arrow whose boxes ended up on one level', () => {
    const x = mk(
      [['A'], ['B', 'C'], ['D']],
      [['A', 'B'], ['A', 'C'], ['B', 'D'], ['C', 'D']],
      { C: 'Insulin release', D: 'Glucagon release' },
    );
    expect(lostNotice(x, dropItem(x, 'D', { after: 'C', depth: 1 }))).toBe(
      '1 arrow went: Insulin release → Glucagon release; they are now on the same level.',
    );
  });

  it("names an item's own arrow when it goes to the top level", () => {
    const c = tree();
    expect(lostNotice(c, dropItem(c, 'D', { depth: 0 }))).toBe('1 arrow went: B → D.');
  });

  it('says nothing for arrows that went with a deleted box', () => {
    const c = tree();
    expect(lostNotice(c, removeBranch(c, 'B'))).toBeNull();
  });

  it('says nothing for an arrow that was not drawn', () => {
    const c = tree(true);
    expect(lostNotice(c, dropItem(c, 'D', { depth: 0 }))).toBeNull();
  });

  it('lists three and counts the rest', () => {
    const ids = ['A', 'B', 'C', 'D', 'E'];
    const before = mk([['X'], ids], ids.map((id) => ['X', id] as [string, string]));
    const after = mk([['X', ...ids]], []);
    expect(lostArrows(before, after)).toHaveLength(5);
    expect(lostNotice(before, after)).toBe(
      '5 arrows went: X → A, X → B, X → C and 2 more; their boxes are now on the same level.',
    );
  });

  it('shortens long texts and names an empty box', () => {
    const before = mk([['A'], ['B']], [['A', 'B']], { A: '  ' + 'x'.repeat(40), B: '' });
    const after = mk([['A'], ['B']], []);
    expect(lostNotice(before, after)).toBe(`1 arrow went: ${'x'.repeat(29)}… → (empty box).`);
  });
});
