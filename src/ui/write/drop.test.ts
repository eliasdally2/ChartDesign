import { describe, expect, it } from 'vitest';
import { normalize } from '../../model/graph';
import { emptyChart } from '../../model/ops';
import { dropItem, outline } from '../../model/outline';
import type { Chart } from '../../model/types';
import { randomTree, rng } from '../../test/randomCharts';
import { dropLine, dropTarget, type ShownLine } from './drop';

function stack(rows: [string, number, boolean?, string?][]): ShownLine[] {
  return rows.map(([id, depth, folded = false, end = id], i) => ({ id, depth, top: i * 48, bottom: i * 48 + 48, folded, end }));
}

/** A chart from row lists of ids and [from, to] pairs; texts are the ids. */
function mk(rows: string[][], arrows: [string, string][]): Chart {
  return normalize({
    ...emptyChart(),
    rows: rows.map((r, i) => ({ id: `r${i}`, boxes: r.map((id) => ({ id, text: id, style: {} })) })),
    arrows: arrows.map(([from, to]) => ({ id: `${from}>${to}`, from, to, kind: 'default', label: '' })),
  });
}

/** A chart's list as lines, 48 px each; `folded` items show without what is under them. */
function linesOf(c: Chart, folded: string[] = []): ShownLine[] {
  const items = outline(c);
  const rows: [string, number, boolean, string][] = [];
  let hide = Infinity;
  items.forEach((it, i) => {
    if (it.depth > hide) return;
    hide = folded.includes(it.box.id) ? it.depth : Infinity;
    let end = i;
    while (items[end + 1] && items[end + 1].depth > it.depth) end++;
    rows.push([it.box.id, it.depth, folded.includes(it.box.id), items[end].box.id]);
  });
  return stack(rows);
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

describe('dropLine', () => {
  it('in a tree the item lands right after the line before the gap, at its level, and the line says just that', () => {
    let drops = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const rand = rng(seed * 31 + 7);
      const c = normalize(randomTree(seed));
      const items = outline(c);
      const l = linesOf(c);
      const i = Math.floor(rand() * items.length);
      const id = items[i].box.id;
      const block = new Set([id]);
      for (let k = i + 1; k < items.length && items[k].depth > items[i].depth; k++) block.add(items[k].box.id);
      const t = dropTarget(l, block, rand() * l.length * 48, (rand() - 0.5) * 200, items[i].depth);
      if (t.still) continue;
      drops++;
      const next = outline(dropItem(c, id, { after: t.after, depth: t.depth }));
      const k = next.findIndex((it) => it.box.id === id);
      expect([next[k - 1]?.box.id, next[k].depth, next[k].parent], `seed ${seed}`).toEqual([t.after, t.depth, t.parent]);
      expect(dropLine(c, id, t, l, block), `seed ${seed}`).toEqual({ y: t.y, depth: t.depth, parent: t.parent });
    }
    expect(drops).toBeGreaterThan(100);
  });

  it('with merging arrows the line is drawn where the item really lands', () => {
    // A; B and C under A; D and E under B; F under C, with a second arrow B → F.
    const c = mk([['A'], ['B', 'C'], ['D', 'E', 'F']], [['A', 'B'], ['A', 'C'], ['B', 'D'], ['B', 'E'], ['C', 'F'], ['B', 'F']]);
    expect(outline(c).map((it) => it.box.id)).toEqual(['A', 'B', 'D', 'E', 'C', 'F']);
    const l = linesOf(c);
    const block = new Set(['D']);
    // D dragged to the first place under C: between C (192 to 240) and F.
    const t = dropTarget(l, block, 240, 0, 2);
    expect(t).toMatchObject({ after: 'C', depth: 2, parent: 'C', y: 240 });
    // The row's order keeps F with B's boxes, so D lands after F: the line is drawn under F.
    expect(outline(dropItem(c, 'D', { after: 'C', depth: 2 })).map((it) => it.box.id)).toEqual(['A', 'B', 'E', 'C', 'F', 'D']);
    expect(dropLine(c, 'D', t, l, block)).toEqual({ y: 288, depth: 2, parent: 'C' });
  });

  it('where an arrow from another box comes first, the tag names that box', () => {
    // A with B and C under it, X under B; Z beside A in the top row, with an arrow to X that came before B's.
    const c = mk([['A', 'Z'], ['B', 'C'], ['X']], [['A', 'B'], ['A', 'C'], ['Z', 'X'], ['B', 'X']]);
    expect(outline(c).map((it) => it.box.id)).toEqual(['A', 'B', 'X', 'C', 'Z']);
    const l = linesOf(c);
    // X dragged a level out, after B: the gap says under A.
    const t = dropTarget(l, new Set(['X']), 120, -28, 2);
    expect(t).toMatchObject({ after: 'B', depth: 1, parent: 'A' });
    // In the row under Z's, X hangs from Z: it is listed under Z, after it.
    expect(outline(dropItem(c, 'X', { after: 'B', depth: 1 })).map((it) => [it.box.id, it.parent])).toEqual([
      ['A', undefined],
      ['B', 'A'],
      ['C', 'A'],
      ['Z', undefined],
      ['X', 'Z'],
    ]);
    expect(dropLine(c, 'X', t, l, new Set(['X']))).toEqual({ y: 240, depth: 1, parent: 'Z' });
  });

  it('where it lands after an item hidden in a folded one, the line is drawn under the folded one', () => {
    const c = mk([['A'], ['B', 'C'], ['D', 'E', 'F']], [['A', 'B'], ['A', 'C'], ['B', 'D'], ['B', 'E'], ['C', 'F'], ['B', 'F']]);
    const l = linesOf(c, ['C']);
    expect(l.map((x) => x.id)).toEqual(['A', 'B', 'D', 'E', 'C']);
    // E dragged to its own level after C, folded: it lands after F, hidden under C.
    const t = dropTarget(l, new Set(['E']), 240, 0, 2);
    expect(t).toMatchObject({ after: 'F', depth: 2, parent: 'C' });
    expect(dropLine(c, 'E', t, l, new Set(['E']))).toEqual({ y: 240, depth: 2, parent: 'C' });
  });

  it('a drop that changes nothing keeps the line where the gap is', () => {
    const c = mk([['A'], ['B', 'C']], [['A', 'B'], ['A', 'C']]);
    const l = linesOf(c);
    const t = dropTarget(l, new Set(['C']), 100, 0, 1);
    expect(t.still).toBe(true);
    expect(dropLine(c, 'C', t, l, new Set(['C']))).toEqual({ y: t.y, depth: 1, parent: 'A' });
  });
});
