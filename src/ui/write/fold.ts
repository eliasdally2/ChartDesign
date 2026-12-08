import type { OutlineItem } from '../../model/outline';
import { arrowColor } from '../../model/types';
import { arrowWords, pointing } from '../arrowWords';

/** The index just past the block of the item at `i`: the item and the items after it that are deeper. */
function blockStop(items: readonly OutlineItem[], i: number): number {
  let j = i + 1;
  while (j < items.length && items[j].depth > items[i].depth) j++;
  return j;
}

/** The items to list: everything under a folded item is left out. */
export function shownItems(items: readonly OutlineItem[], folded: ReadonlySet<string>): OutlineItem[] {
  const out: OutlineItem[] = [];
  let hideBelow = Infinity;
  for (const it of items) {
    if (it.depth > hideBelow) continue;
    hideBelow = Infinity;
    out.push(it);
    if (folded.has(it.box.id)) hideBelow = it.depth;
  }
  return out;
}

/** How many items are under each item, at every level. */
export function underCounts(items: readonly OutlineItem[]): Map<string, number> {
  const out = new Map<string, number>();
  items.forEach((it, i) => out.set(it.box.id, blockStop(items, i) - i - 1));
  return out;
}

export type ShowLevel = 1 | 2 | 3 | 'all';

/** The items to fold to show only down to `level`: every item one level above it that has sub-items. */
export function levelFold(items: readonly OutlineItem[], level: ShowLevel): Set<string> {
  const out = new Set<string>();
  if (level === 'all') return out;
  items.forEach((it, i) => {
    if (it.depth === level - 1 && blockStop(items, i) > i + 1) out.add(it.box.id);
  });
  return out;
}

/** `folded` without the items above `id`; the same object when none of them is folded. */
export function openAbove(items: readonly OutlineItem[], folded: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const byId = new Map(items.map((it) => [it.box.id, it]));
  const above: string[] = [];
  for (let p = byId.get(id)?.parent; p !== undefined; p = byId.get(p)?.parent) if (folded.has(p)) above.push(p);
  if (!above.length) return folded;
  const next = new Set(folded);
  for (const p of above) next.delete(p);
  return next;
}

/** The last item of the block that starts at `id`. */
export function blockEnd(items: readonly OutlineItem[], id: string): string {
  const i = items.findIndex((it) => it.box.id === id);
  return i < 0 ? id : items[blockStop(items, i) - 1].box.id;
}

export interface LevelLook {
  bullet: string;
  color: string;
  size: number;
  weight: number;
}

const BULLETS = ['●', '○', '▪', '▫'];
const LEVEL_COLORS = ['#2459d6', '#7a4fd0', '#a15c07', '#4b5563'];

/** Bullet, colour and text of a list level; the four looks repeat. */
export function levelLook(depth: number): LevelLook {
  const n = depth % 4;
  const size = depth === 0 ? 17 : depth === 1 ? 16 : 15;
  const weight = depth === 0 ? 700 : depth === 1 ? 500 : 400;
  return { bullet: BULLETS[n], color: LEVEL_COLORS[n], size, weight };
}

const NO_ARROW_COLOR = '#9ca3af';

/** The sign of an item's own arrow, its colour and its words; null for a level-1 item. */
export function arrowSign(it: OutlineItem): { sign: string; color: string; words: string } | null {
  if (it.parent === undefined) return null;
  const a = it.arrow;
  const words = arrowWords(a);
  if (!a || a.hidden) return { sign: '·', color: NO_ARROW_COLOR, words };
  const color = arrowColor(a);
  if (it.side) return { sign: pointing(a) === 'right' ? '→' : '←', color, words };
  const base = a.kind === 'positive' ? '⊕' : a.kind === 'negative' ? '⊖' : '';
  return { sign: a.up ? `${base}↑` : base || '↓', color, words };
}
