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

/** Where a block dragged to `y` (moved `dx` sideways, starting at level `depth0`) would land among the lines not in it. */
export function dropTarget(lines: readonly ShownLine[], block: ReadonlySet<string>, y: number, dx: number, depth0: number): DropTarget {
  const others = lines.filter((l) => !block.has(l.id));
  if (!others.length) return { gap: 0, depth: 0, still: true, y: lines[0]?.top ?? 0 };
  const gapY = (g: number) =>
    g === 0 ? others[0].top : g === others.length ? others[g - 1].bottom : (others[g - 1].bottom + others[g].top) / 2;
  let gap = 0;
  for (let g = 1; g <= others.length; g++) if (Math.abs(gapY(g) - y) < Math.abs(gapY(gap) - y)) gap = g;
  const prev = others[gap - 1];
  const next = others[gap];
  const least = next ? next.depth : 0;
  const most = prev ? prev.depth + 1 : 0;
  const depth = Math.min(most, Math.max(least, depth0 + Math.round(dx / LEVEL_STEP)));
  let parent: string | undefined;
  if (prev && depth === prev.depth + 1) parent = prev.id;
  else if (depth > 0) for (let i = gap - 1; i >= 0; i--) if (others[i].depth === depth - 1) { parent = others[i].id; break; }
  const first = lines.findIndex((l) => block.has(l.id));
  const home = lines.slice(0, Math.max(first, 0)).filter((l) => !block.has(l.id)).length;
  return {
    after: prev ? (prev.folded ? prev.end : prev.id) : undefined,
    depth,
    gap,
    y: gapY(gap),
    parent,
    opens: prev && prev.folded && depth === prev.depth + 1 ? prev.id : undefined,
    still: gap === home && depth === depth0,
  };
}
