import { canArrow, canGiveWay, canPointToBox } from '../../model/outline';
import { boxKey } from '../../model/nl';
import type { Box, Chart } from '../../model/types';

/**
 * The boxes already in the chart whose names contain what is typed, those that start with it first: at most `max` of
 * those `keep` lets through. `ok` and `why` say whether an arrow can go to (`out`) or from (`in`) the box `id`.
 */
export function boxChoices(
  chart: Chart,
  typed: string,
  id: string,
  way: 'out' | 'in',
  max = 6,
  keep: (box: Box) => boolean = () => true,
): { box: Box; ok: boolean; why?: string }[] {
  const key = boxKey(typed);
  if (!key) return [];
  const found: { box: Box; starts: boolean }[] = [];
  for (const row of chart.rows) {
    for (const box of row.boxes) {
      const k = boxKey(box.text);
      if (box.id !== id && k.includes(key)) found.push({ box, starts: k.startsWith(key) });
    }
  }
  const sorted = [...found.filter((f) => f.starts), ...found.filter((f) => !f.starts)];
  const kept: Box[] = [];
  for (const { box } of sorted) {
    if (kept.length >= max) break;
    if (keep(box)) kept.push(box);
  }
  return kept.map((box) => ({ box, ...(way === 'out' ? canArrow(chart, id, box.id) : canArrow(chart, box.id, id)) }));
}

/** The boxes a line being typed, `id` under `parent`, can give way to: an arrow from its parent to that box (see pointToBox). */
export function pointChoices(chart: Chart, id: string, parent: string, typed: string, max = 6): Box[] {
  if (!canGiveWay(chart, id)) return [];
  return boxChoices(chart, typed, parent, 'out', max, (b) => canPointToBox(chart, id, b.id)).map((b) => b.box);
}
