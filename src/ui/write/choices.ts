import { canArrow } from '../../model/outline';
import { boxKey } from '../../model/nl';
import type { Box, Chart } from '../../model/types';

/**
 * The boxes already in the chart whose names contain what is typed, those that start with it first. `ok` and `why`
 * say whether an arrow can go to (`out`) or from (`in`) the box `id`.
 */
export function boxChoices(chart: Chart, typed: string, id: string, way: 'out' | 'in', max = 6): { box: Box; ok: boolean; why?: string }[] {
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
  return sorted.slice(0, max).map(({ box }) => ({ box, ...(way === 'out' ? canArrow(chart, id, box.id) : canArrow(chart, box.id, id)) }));
}
