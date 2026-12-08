import { createContext } from 'react';
import { addSideBox, removeBox, sideTree, updateBoxText } from '../model/ops';
import { addSideChart, removeSideChart } from '../model/sideChart';
import { ARROW_PALETTE, arrowColor, type Arrow, type Chart, type LineDash, type LineStyle } from '../model/types';
import { isThick } from './arrowWords';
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

/** A change to an arrow's line or colour. */
type LookPatch = { line?: LineStyle; color?: string };

/** An arrow's line: solid, dashed or dotted, and Thick. */
export function LineRow({ arrow, set }: { arrow: Arrow; set: (patch: LookPatch) => void }) {
  const color = arrowColor(arrow);
  return (
    <div className="ac-row">
      <span className="ac-name">Line</span>
      <div className="seg" role="radiogroup" aria-label="Line pattern">
        {DASHES.map((d) => (
          <button
            key={d.title}
            type="button"
            role="radio"
            aria-checked={arrow.line?.dash === d.dash}
            className={arrow.line?.dash === d.dash ? 'on' : ''}
            title={d.title}
            aria-label={d.title}
            onClick={() => set({ line: { ...arrow.line, dash: d.dash } })}
          >
            <svg width="26" height="10" viewBox="0 0 26 10" aria-hidden>
              <line x1="2" y1="5" x2="24" y2="5" stroke={color} strokeWidth="2" strokeDasharray={d.da} strokeLinecap={d.dash === 'dotted' ? 'round' : 'butt'} />
            </svg>
          </button>
        ))}
      </div>
      <button
        type="button"
        className={`toggle${isThick(arrow) ? ' on' : ''}`}
        aria-pressed={isThick(arrow)}
        title="A thicker line, for a main pathway or a strong effect"
        onClick={() => set({ line: { ...arrow.line, width: isThick(arrow) ? undefined : 2.6 } })}
      >
        <svg width="20" height="10" viewBox="0 0 20 10" aria-hidden>
          <line x1="2" y1="5" x2="18" y2="5" stroke={color} strokeWidth="4" />
        </svg>
        Thick
      </button>
    </div>
  );
}

/** An arrow's colour: its type's, or one of the palette's others. */
export function ColourRow({ arrow, set }: { arrow: Arrow; set: (patch: LookPatch) => void }) {
  const color = arrowColor(arrow);
  return (
    <div className="ac-row">
      <span className="ac-name">Colour</span>
      <div className="swatches" role="radiogroup" aria-label="Arrow colour">
        {ARROW_PALETTE.map((c) => (
          <button
            key={c.color}
            type="button"
            role="radio"
            aria-checked={color === c.color}
            aria-label={c.name}
            title={c.name}
            className={`swatch${color === c.color ? ' on' : ''}`}
            style={{ background: c.color }}
            onClick={() => set({ color: c.color })}
          />
        ))}
      </div>
    </div>
  );
}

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
