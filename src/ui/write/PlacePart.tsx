import { useState } from 'react';
import { findBox } from '../../model/ops';
import type { OutlineItem, Place } from '../../model/outline';
import type { Chart } from '../../model/types';
import { boxCaption } from '../controls';
import { placeWhy } from './place';

const PLACES: { place: Place; words: string }[] = [
  { place: 'under', words: 'Under' },
  { place: 'left', words: 'Left of' },
  { place: 'right', words: 'Right of' },
];

export interface PlaceProps {
  chart: Chart;
  it: OutlineItem;
  /** How many items are under it, at every level. */
  under: number;
  /** How many items the chart has. */
  count: number;
  onPlace: (place: Place) => void;
  /** Deletes it; with everything under it when `branch`. */
  onDelete: (branch: boolean) => void;
}

/**
 * Inside Place, or delete: under its parent or beside it, for an item with a
 * parent (greyed with why where it can't go), and Delete, which asks first
 * what to do with the items under it.
 */
export function PlacePart({ chart, it, under, count, onPlace, onDelete }: PlaceProps) {
  const [asking, setAsking] = useState(false);
  const parent = it.parent === undefined ? undefined : findBox(chart, it.parent);
  const here: Place = it.side ?? 'under';
  const caption = boxCaption(it.box, 30);
  // The chart keeps a box: an empty one has no line left to type in.
  const lastWhy = count <= 1 ? 'It is the only box in the chart' : undefined;
  const allWhy = under + 1 >= count ? 'That would leave the chart empty' : undefined;

  return (
    <div className="ip-body">
      {parent && (
        <div className="seg ip-place" role="radiogroup" aria-label="Place">
          {PLACES.map(({ place, words }) => {
            const on = here === place;
            const why = on ? undefined : placeWhy(chart, it.box.id, place);
            return (
              <button
                key={place}
                type="button"
                role="radio"
                aria-checked={on}
                className={on ? 'on' : ''}
                disabled={!!why}
                title={why}
                onClick={() => !on && onPlace(place)}
              >
                <span>
                  {words} “{boxCaption(parent, 30)}”
                </span>
                <Why why={why} />
              </button>
            );
          })}
        </div>
      )}
      <button
        type="button"
        className="danger ip-del"
        aria-expanded={under ? asking : undefined}
        disabled={!!lastWhy}
        title={lastWhy}
        onClick={() => (under ? setAsking(!asking) : onDelete(false))}
      >
        <span>Delete “{caption}”</span>
        <Why why={lastWhy} />
      </button>
      {asking && under > 0 && (
        <div className="ip-delete" role="group" aria-label={`Delete “${caption}” and the items under it?`}>
          <button type="button" onClick={() => onDelete(false)}>
            Delete only this one: its sub-items move up a level
          </button>
          <button type="button" className="danger" disabled={!!allWhy} title={allWhy} onClick={() => onDelete(true)}>
            <span>
              Delete it with its {under} {under === 1 ? 'sub-item' : 'sub-items'}
            </span>
            <Why why={allWhy} />
          </button>
          <button type="button" onClick={() => setAsking(false)}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

/** Why a button is greyed, in grey words inside it: the iPad shows no title. */
function Why({ why }: { why?: string }) {
  if (!why) return null;
  return (
    <>
      {' '}
      <span className="ip-why">{why}</span>
    </>
  );
}
