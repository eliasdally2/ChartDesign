import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { boxArrows, type BoxArrow, type OutlineItem } from '../../model/outline';
import type { Chart } from '../../model/types';
import { boxCaption, type Selection } from '../controls';
import type { Apply } from '../history';
import { ArrowRow } from './ArrowRow';
import type { OpenPanel } from './WritePanel';

export interface PanelProps {
  chart: Chart;
  apply: Apply;
  select: (s: Selection) => void;
  it: OutlineItem;
  /** How it was opened: at an arrow's label, that label's field takes the focus. */
  open: OpenPanel;
  onClose: () => void;
  /** A change that may take arrows away: those are told in a notice, with Undo. */
  change: (fn: (c: Chart) => Chart) => void;
  /** A box was made: it is selected, with its field ready to type in. */
  onCreated: (res: { chart: Chart; boxId: string }) => void;
}

const rowKey = (r: BoxArrow) => r.arrow?.id ?? `none:${r.item}`;

/**
 * An item's panel (⌄), under its line: every arrow out of its box and into
 * it, one row each, in the order the list shows them.
 */
export function ItemPanel(p: PanelProps) {
  const { chart, it } = p;
  const id = it.box.id;
  const ref = useRef<HTMLDivElement>(null);
  const arrows = useMemo(() => boxArrows(chart, id), [chart, id]);
  /** The row whose ⋯ is open. */
  const [more, setMore] = useState<string | null>(null);
  const caption = boxCaption(it.box, 30);

  // Opened with ⌄, the panel itself takes the focus: no field, so no keyboard. Opened at a label, its field has it.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || p.open.label) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const part = (way: 'out' | 'into', rows: BoxArrow[]) => (
    <section className="ip-part" data-part={way}>
      <h3 className="ip-h">{`${way === 'out' ? 'Arrows out of' : 'Arrows into'} “${caption}”`}</h3>
      {rows.length ? (
        rows.map((r) => {
          const k = rowKey(r);
          return (
            <ArrowRow
              key={k}
              chart={chart}
              apply={p.apply}
              select={p.select}
              row={r}
              way={way}
              me={it.box}
              change={p.change}
              onCreated={p.onCreated}
              more={more === k}
              onMore={() => setMore(more === k ? null : k)}
              focus={p.open.label && p.open.label === r.arrow?.id ? p.open : undefined}
            />
          );
        })
      ) : (
        <p className="ip-none">None</p>
      )}
    </section>
  );

  return (
    <div
      className="ip"
      role="group"
      aria-label={`Settings of “${caption}”`}
      tabIndex={-1}
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === 'Escape') p.onClose();
      }}
    >
      {part('out', arrows.out)}
      {part('into', arrows.into)}
      <div className="ip-foot">
        <button type="button" onClick={p.onClose}>
          Done
        </button>
      </div>
    </div>
  );
}
