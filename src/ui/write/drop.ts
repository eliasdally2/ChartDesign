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
  const far = (g: number, y: number) => (g === home ? Math.max(0, mine[0].top - y, y - mine[mine.length - 1].bottom) : Math.abs(at(g) - y));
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
