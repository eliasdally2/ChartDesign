import { dropItem, outline } from '../../model/outline';
import type { Chart } from '../../model/types';

/** Sideways movement that changes the level by one, in px. */
export const LEVEL_STEP = 28;

export interface ShownLine {
  id: string;
  depth: number;
  top: number;
  bottom: number;
  folded: boolean;
  /** The last id of the line's block of sub-items. */
  end: string;
}

export interface DropTarget {
  /** The item to drop after; none at the top. */
  after?: string;
  depth: number;
  /** Which gap between the other lines (0 is the top). */
  gap: number;
  /** Where the drop line is drawn. */
  y: number;
  /** The item the dropped block goes under. */
  parent?: string;
  /** A folded item the drop opens. */
  opens?: string;
  /** Dropping here changes nothing. */
  still: boolean;
}

/**
 * The gaps between the lines not in the dragged block: where each is drawn, and how far it is from `y`. The block's own
 * gap (`home`) is drawn at its top edge and is as far as the block is: none anywhere over it, so a finger on the grip of
 * an item with many sub-items stays in its own gap.
 */
function gaps(lines: readonly ShownLine[], block: ReadonlySet<string>) {
  const others = lines.filter((l) => !block.has(l.id));
  const mine = lines.filter((l) => block.has(l.id));
  const first = lines.findIndex((l) => block.has(l.id));
  const home = first < 0 ? -1 : lines.slice(0, first).filter((l) => !block.has(l.id)).length;
  const at = (g: number) =>
    g === home ? mine[0].top : g === 0 ? others[0].top : g === others.length ? others[g - 1].bottom : (others[g - 1].bottom + others[g].top) / 2;
  const far = (g: number, y: number) =>
    g === home ? Math.max(0, mine[0].top - y, y - mine[mine.length - 1].bottom) : Math.abs(at(g) - y);
  return { others, home, at, far };
}

/** Where a block dragged to `y` (moved `dx` sideways, starting at level `depth0`) would land among the lines not in it. */
export function dropTarget(lines: readonly ShownLine[], block: ReadonlySet<string>, y: number, dx: number, depth0: number): DropTarget {
  const { others, home, at, far } = gaps(lines, block);
  if (!others.length) return { gap: 0, depth: 0, still: true, y: lines[0]?.top ?? 0 };
  let gap = 0;
  for (let g = 1; g <= others.length; g++) if (far(g, y) < far(gap, y)) gap = g;
  const prev = others[gap - 1];
  const next = others[gap];
  const least = next ? next.depth : 0;
  const most = prev ? prev.depth + 1 : 0;
  const depth = Math.min(most, Math.max(least, depth0 + Math.round(dx / LEVEL_STEP)));
  let parent: string | undefined;
  if (prev && depth === prev.depth + 1) parent = prev.id;
  else if (depth > 0) for (let i = gap - 1; i >= 0; i--) if (others[i].depth === depth - 1) { parent = others[i].id; break; }
  return {
    after: prev ? (prev.folded ? prev.end : prev.id) : undefined,
    depth,
    gap,
    y: at(gap),
    parent,
    opens: prev && prev.folded && depth === prev.depth + 1 ? prev.id : undefined,
    still: gap === home && depth === depth0,
  };
}

/** Where the drop line is drawn, and what its tag says: the level the item lands at, and the item it is under. */
export interface DropLine {
  y: number;
  depth: number;
  parent?: string;
}

/**
 * The drop line of a drop at `t`, from the chart the drop makes: in a chart with merging arrows, a row's order or an
 * arrow from another box that came first can put the item elsewhere than the gap says. The line is drawn under the
 * line the item will follow (where that one is hidden, under the folded item that hides it), at the level it will be,
 * and the tag names the item it will be under.
 */
export function dropLine(chart: Chart, id: string, t: DropTarget, lines: readonly ShownLine[], block: ReadonlySet<string>): DropLine {
  const here = { y: t.y, depth: t.depth, parent: t.parent };
  if (t.still) return here;
  const next = dropItem(chart, id, { after: t.after, depth: t.depth });
  if (next === chart) return here;
  const items = outline(next);
  const k = items.findIndex((it) => it.box.id === id);
  if (k < 0) return here;
  const { others, at } = gaps(lines, block);
  const up = new Map(outline(chart).map((it) => [it.box.id, it.parent]));
  let gap = 0;
  for (let p: string | undefined = items[k - 1]?.box.id; p !== undefined && !gap; p = up.get(p)) {
    gap = others.findIndex((l) => l.id === p) + 1;
  }
  return { y: at(gap), depth: items[k].depth, parent: items[k].parent };
}
