import { describe, expect, it } from 'vitest';
import type { OutlineItem } from '../../model/outline';
import { ARROW_COLORS, type Arrow } from '../../model/types';
import { arrowSign, blockEnd, levelFold, levelLook, openAbove, shownItems, underCounts } from './fold';

// Items from indented ids: two spaces a level
function make(lines: string[]): OutlineItem[] {
  const stack: string[] = [];
  return lines.map((l, row) => {
    const depth = (l.length - l.trimStart().length) / 2;
    const id = l.trim();
    stack.length = depth;
    const parent = depth ? stack[depth - 1] : undefined;
    stack.push(id);
    return { box: { id, text: id } as OutlineItem['box'], depth, row, parent, links: [] };
  });
}
const items = make(['A', '  B', '    D', '  C']);
const ids = (xs: OutlineItem[]) => xs.map((i) => i.box.id);
const arrow = (a: Partial<Arrow>): Arrow => ({ from: 'a', to: 'b', kind: 'default', ...a }) as Arrow;
const withArrow = (a?: Arrow, side?: 'left' | 'right'): OutlineItem => ({ ...items[1], arrow: a, side });

describe('fold', () => {
  it('shownItems hides what is under a folded item', () => {
    expect(ids(shownItems(items, new Set(['B'])))).toEqual(['A', 'B', 'C']);
    expect(ids(shownItems(items, new Set(['A'])))).toEqual(['A']);
    expect(ids(shownItems(items, new Set(['A', 'B'])))).toEqual(['A']);
  });
  it('underCounts counts every level', () => {
    expect([...underCounts(items)]).toEqual([['A', 3], ['B', 1], ['D', 0], ['C', 0]]);
  });
  it('levelFold folds one level', () => {
    expect([...levelFold(items, 1)]).toEqual(['A']);
    expect([...levelFold(items, 2)]).toEqual(['B']);
    expect(levelFold(items, 'all').size).toBe(0);
  });
  it('openAbove opens every folded item above the target', () => {
    expect(openAbove(items, new Set(['A', 'B']), 'D').size).toBe(0);
    const f = new Set(['C']);
    expect(openAbove(items, f, 'D')).toBe(f);
  });
  it('blockEnd finds the last item of a block', () => {
    expect(blockEnd(items, 'A')).toBe('C');
    expect(blockEnd(items, 'B')).toBe('D');
    expect(blockEnd(items, 'D')).toBe('D');
  });
  it('levelLook', () => {
    expect(levelLook(0)).toEqual({ bullet: '●', color: '#2459d6', size: 17, weight: 700 });
    expect(levelLook(1)).toEqual({ bullet: '○', color: '#7a4fd0', size: 16, weight: 500 });
    expect(levelLook(2)).toEqual({ bullet: '▪', color: '#a15c07', size: 15, weight: 400 });
    expect(levelLook(3)).toEqual({ bullet: '▫', color: '#4b5563', size: 15, weight: 400 });
    expect(levelLook(4)).toEqual({ bullet: '●', color: '#2459d6', size: 15, weight: 400 });
  });
  it('arrowSign', () => {
    expect(arrowSign(withArrow(arrow({ kind: 'positive', up: true })))).toEqual({
      sign: '⊕↑', color: ARROW_COLORS.positive, words: 'Arrow up, stimulates',
    });
    expect(arrowSign(withArrow(arrow({ kind: 'negative' })))?.sign).toBe('⊖');
    expect(arrowSign(withArrow(arrow({ kind: 'default' })))?.sign).toBe('↓');
    expect(arrowSign(withArrow(arrow({ up: true })))?.sign).toBe('↑');
    expect(arrowSign(withArrow(arrow({ kind: 'negative', up: true })))?.sign).toBe('⊖↑');
    expect(arrowSign(withArrow(arrow({ hidden: true })))).toEqual({ sign: '·', color: '#9ca3af', words: 'No arrow' });
    expect(arrowSign(withArrow(arrow({ side: 'right' }), 'right'))?.sign).toBe('→');
    expect(arrowSign(withArrow(arrow({ side: 'left' }), 'left'))?.sign).toBe('←');
    expect(arrowSign(withArrow(arrow({ side: 'right', hidden: true }), 'right'))?.sign).toBe('·');
    expect(arrowSign(items[0])).toBeNull();
    expect(arrowSign(withArrow(undefined))).toEqual({ sign: '·', color: '#9ca3af', words: 'No arrow' });
  });
});
