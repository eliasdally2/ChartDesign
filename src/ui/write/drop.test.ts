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
    expect(dropTarget(lines, block, 150, 0, 1)).toMatchObject({ after: 'C' });
  });

  it('a tie takes the lower gap; with no other lines it stays', () => {
    expect(dropTarget(lines, new Set(['C']), 24, 0, 1).gap).toBe(0);
    expect(dropTarget(lines.slice(0, 1), new Set(['A']), 30, 0, 0)).toEqual({ gap: 0, depth: 0, still: true, y: 0 });
  });
});
