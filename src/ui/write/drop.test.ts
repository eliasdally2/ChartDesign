import { describe, expect, it } from 'vitest';
import { dropTarget, type ShownLine } from './drop';

function stack(rows: [string, number, boolean?, string?][]): ShownLine[] {
  return rows.map(([id, depth, folded = false, end = id], i) => ({ id, depth, top: i * 48, bottom: i * 48 + 48, folded, end }));
}

const lines = stack([['A', 0], ['B', 1], ['D', 2], ['C', 1]]);

describe('dropTarget', () => {
  it('the top is level 1', () => {
    expect(dropTarget(lines, new Set(['C']), 2, 200, 1)).toMatchObject({ gap: 0, depth: 0, after: undefined });
  });

  it("the next line's level is the least", () => {
    expect(dropTarget(lines, new Set(['C']), 48, -100, 1)).toMatchObject({ depth: 1, after: 'A', parent: 'A' });
  });

  it('one more than the line above is the most', () => {
    expect(dropTarget(lines, new Set(['C']), 96, 0, 1)).toMatchObject({ depth: 2, after: 'B', parent: 'B' });
  });

  it('after a folded line, one level in lands after its hidden items and opens it', () => {
    const l = stack([['A', 0, true, 'C'], ['E', 0], ['F', 0]]);
    expect(dropTarget(l, new Set(['F']), 48, 28, 0)).toMatchObject({ depth: 1, after: 'C', opens: 'A', parent: 'A' });
    const flat = dropTarget(l, new Set(['F']), 48, 0, 0);
    expect(flat).toMatchObject({ depth: 0, after: 'C' });
    expect(flat.opens).toBeUndefined();
  });

  it('its own gap at its level is still', () => {
    expect(dropTarget(lines, new Set(['C']), 160, 0, 1).still).toBe(true);
    expect(dropTarget(lines, new Set(['C']), 160, -28, 1)).toMatchObject({ depth: 0, still: false });
  });

  it('the lines being dragged are skipped', () => {
    const block = new Set(['B', 'D']);
    expect(dropTarget(lines, block, 100, 0, 1)).toMatchObject({ gap: 1, still: true });
    // Past the middle of C, the line after the block (144 to 192).
    expect(dropTarget(lines, block, 175, 0, 1)).toMatchObject({ after: 'C' });
  });

  it('a small drift of an item with sub-items is still: its own gap is anywhere over its faded block', () => {
    const l = stack([['A', 0], ['P', 0], ['X', 0], ['X1', 1], ['X2', 1], ['X3', 1], ['X4', 1], ['N', 0]]);
    const block = new Set(['X', 'X1', 'X2', 'X3', 'X4']);
    // The grip is in the middle of X's line, 96 to 144.
    for (const y of [115, 120, 125]) expect(dropTarget(l, block, y, 0, 0), `y ${y}`).toMatchObject({ gap: 2, still: true, y: 96 });
    // Past the middle of the line before it or after it, it moves.
    expect(dropTarget(l, block, 70, 0, 0)).toMatchObject({ gap: 1, after: 'A', still: false });
    expect(dropTarget(l, block, 370, 0, 0)).toMatchObject({ gap: 3, after: 'N', still: false });
  });

  it('a tie takes the lower gap; with no other lines it stays', () => {
    expect(dropTarget(lines, new Set(['C']), 24, 0, 1).gap).toBe(0);
    expect(dropTarget(lines.slice(0, 1), new Set(['A']), 30, 0, 0)).toEqual({ gap: 0, depth: 0, still: true, y: 0 });
  });
});
