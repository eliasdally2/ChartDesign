import { createContext } from 'react';
import { addSideBox, removeBox, sideTree, updateBoxText } from '../model/ops';
import { addSideChart, removeSideChart } from '../model/sideChart';
import type { Arrow, Chart, LineDash } from '../model/types';
import { Icon, type Selection } from './controls';
import type { Apply } from './history';

/** How an arrow card opens the flow chart beside its arrow. */
export const SideChartOpener = createContext<((arrowId: string, boxId?: string) => void) | undefined>(undefined);

/** Makes, opens or takes away the flow chart beside an arrow. */
export function BesideRow({ chart, apply, arrow, open }: { chart: Chart; apply: Apply; arrow: Arrow; open: (arrowId: string, boxId?: string) => void }) {
  const n = arrow.sideChart?.rows.reduce((k, r) => k + r.boxes.length, 0) ?? 0;
  return (
    <div className="ac-row beside">
      <span className="ac-name">Beside</span>
      {arrow.sideChart ? (
        <>
          <button type="button" className="small" title="Change the flow chart beside this arrow" onClick={() => open(arrow.id)}>
            <Icon name="pen" /> Flow chart beside it ({n} box{n === 1 ? '' : 'es'})
          </button>
          <button
            type="button"
            className="ghost icon danger"
            title="Remove the flow chart beside this arrow"
            aria-label="Remove the flow chart beside this arrow"
            onClick={() => apply((c) => removeSideChart(c, arrow.id))}
          >
            <Icon name="trash" />
          </button>
        </>
      ) : (
        <button
          type="button"
          className="ghost small"
          title="A small flow chart of its own, in a frame beside this arrow's label; its boxes can point into this chart"
          onClick={() => {
            const res = addSideChart(chart, arrow.id);
            if (!res.boxId) return;
            apply(() => res.chart);
            open(arrow.id, res.boxId);
          }}
        >
          <Icon name="plus" /> Flow chart beside this arrow
        </button>
      )}
    </div>
  );
}

export const DASHES: { dash: LineDash | undefined; title: string; da?: string }[] = [
  { dash: undefined, title: 'Solid line' },
  { dash: 'dashed', title: 'Dashed line', da: '5 3' },
  { dash: 'dotted', title: 'Dotted line', da: '0.1 4' },
];

/** The note boxes beside an arrow's label: their text, and a button to add one. */
export function NoteBoxes({ chart, apply, select, arrow }: { chart: Chart; apply: Apply; select: (s: Selection) => void; arrow: Arrow }) {
  const notes = sideTree(chart, arrow.id);
  return (
    <div className="ac-row notes">
      <span className="ac-name">Notes</span>
      <div className="ac-notes">
        {notes.map((n) => (
          <div key={n.box.id} className="ac-note" style={{ marginLeft: n.depth * 14 }}>
            <input
              value={n.box.text}
              data-spot={`side:${n.box.id}`}
              placeholder="Text of the note box"
              aria-label="Text of the note box beside the label"
              onFocus={() => select({ type: 'box', id: n.box.id })}
              onChange={(e) => apply((c) => updateBoxText(c, n.box.id, e.target.value), `text:${n.box.id}`)}
            />
            <button type="button" className="ghost icon danger" title="Remove this note box" aria-label="Remove this note box" onClick={() => apply((c) => removeBox(c, n.box.id))}>
              <Icon name="x" />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="ghost small"
          title="A small box beside this arrow's label, with a short arrow pointing at it"
          onClick={() => {
            const res = addSideBox(chart, arrow.id);
            if (res.boxId) apply(() => res.chart);
          }}
        >
          <Icon name="plus" /> Note box beside the label
        </button>
      </div>
    </div>
  );
}
