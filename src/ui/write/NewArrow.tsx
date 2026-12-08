import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addLink } from '../../model/outline';
import type { Chart } from '../../model/types';
import { keepFocus } from '../arrowWords';
import { boxCaption } from '../controls';
import type { Apply } from '../history';
import { boxChoices } from './choices';

export interface NewArrowProps {
  chart: Chart;
  apply: Apply;
  /** The panel's box. */
  id: string;
  /** An arrow from it to another box (`out`), or from another box to it (`in`). */
  way: 'out' | 'in';
  /** Its field is open. */
  open: boolean;
  onOpen: (open: boolean) => void;
  /** Pick on the chart: the next box tapped is the arrow's other end. */
  onPick: () => void;
}

/**
 * "+ Arrow to another box" (or from one), under the panel's arrows: a field
 * that offers the boxes whose names have what is typed, greyed with why where
 * no arrow can go, and Pick on the chart.
 */
export function NewArrow(p: NewArrowProps) {
  return (
    <>
      <button type="button" className="ip-add" aria-expanded={p.open} onClick={() => p.onOpen(!p.open)}>
        {p.way === 'out' ? '+ Arrow to another box' : '+ Arrow from another box'}
      </button>
      {p.open && <NameField {...p} />}
    </>
  );
}

function NameField({ chart, apply, id, way, onOpen, onPick }: NewArrowProps) {
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const choices = useMemo(() => boxChoices(chart, text, id, way), [chart, text, id, way]);

  // It was asked for to type in: the field takes the focus.
  useLayoutEffect(() => field.current?.focus(), []);

  /** The arrow, in one Undo step; the field closes. */
  const choose = (other: string) => {
    apply((c) => (way === 'out' ? addLink(c, id, other) : addLink(c, other, id)));
    onOpen(false);
  };

  return (
    <div className="ip-new">
      <div className="ip-new-row">
        <input
          ref={field}
          className="ip-name"
          value={text}
          placeholder="Type the name of a box"
          aria-label="Type the name of a box"
          enterKeyHint="done"
          autoComplete="off"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              const first = choices.find((c) => c.ok);
              if (first) choose(first.box.id);
            } else if (e.key === 'Escape') {
              // Closes the field only, not the panel.
              e.stopPropagation();
              onOpen(false);
            }
          }}
        />
        <button type="button" onClick={onPick}>
          Pick on the chart
        </button>
      </div>
      {choices.length > 0 && (
        <div className="ip-choices" role="group" aria-label={way === 'out' ? 'Boxes the arrow can go to' : 'Boxes the arrow can come from'}>
          {choices.map((c) => (
            <button
              key={c.box.id}
              type="button"
              className="ip-choice"
              disabled={!c.ok}
              onPointerDown={keepFocus}
              onMouseDown={keepFocus}
              onClick={() => choose(c.box.id)}
            >
              <span>{boxCaption(c.box, 60)}</span>
              {c.why && (
                <>
                  {' '}
                  <span className="ip-why">{c.why}</span>
                </>
              )}
            </button>
          ))}
        </div>
      )}
      {text.trim() && !choices.length && <p className="ip-none">No box has a name with that in it.</p>}
    </div>
  );
}
