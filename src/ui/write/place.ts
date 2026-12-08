import { canAddBeside, outline, type Place } from '../../model/outline';
import type { Box, Chart } from '../../model/types';
import { boxCaption } from '../controls';

/**
 * Why an item can't be put under its parent or beside it on a side, in plain
 * words; nothing where it can, or where it is already. The same cases as
 * `canPlaceItem`, in its order.
 */
export function placeWhy(chart: Chart, id: string, place: Place): string | undefined {
  const items = outline(chart);
  const it = items.find((x) => x.box.id === id);
  const parent = it?.parent === undefined ? undefined : items.find((x) => x.box.id === it.parent);
  if (!it || !parent) return 'It is not under another item';
  if (place === 'under' || it.side === place) return undefined;
  const name = (b: Box) => `“${boxCaption(b, 30)}”`;
  if (!canAddBeside(chart, parent.box.id, place)) return `${name(parent.box)} has a box on its ${place} already`;
  const facing = place === 'left' ? 'right' : 'left';
  if (items.some((k) => k.parent === id && k.side === facing)) {
    return `${name(it.box)} has a box on its ${facing}, which would come between it and ${name(parent.box)}`;
  }
  const a = it.arrow;
  if (!a) return undefined;
  const cant = 'which a sideways arrow can’t hold';
  if (a.sideChart) return `Its arrow has a flow chart beside it, ${cant}`;
  const notes = (chart.sideBoxes ?? []).filter((s) => s.arrowId === a.id).length;
  if (notes) return `Its arrow has ${notes === 1 ? 'a note box' : 'note boxes'} beside it, ${cant}`;
  return undefined;
}
