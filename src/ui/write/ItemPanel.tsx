import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { boxArrows, placeItem, type BoxArrow, type OutlineItem } from '../../model/outline';
import type { Chart } from '../../model/types';
import { boxCaption, type Linking, type Selection } from '../controls';
import type { Apply } from '../history';
import { BoxLook } from '../Look';
import { ArrowRow } from './ArrowRow';
import { NewArrow } from './NewArrow';
import { PlacePart } from './PlacePart';
import type { OpenPanel } from './WritePanel';

export interface PanelProps {
  chart: Chart;
  apply: Apply;
  select: (s: Selection) => void;
  it: OutlineItem;
  /** How it was opened: at an arrow's label, that label's field takes the focus. */
  open: OpenPanel;
  /** The label's field it was opened at has taken the focus. */
  onLabelShown: () => void;
  onClose: () => void;
  /** A change that may take arrows away: those are told in a notice, with Undo. */
  change: (fn: (c: Chart) => Chart) => void;
  /** A box was made: it is selected, with its field ready to type in. */
  onCreated: (res: { chart: Chart; boxId: string }) => void;
  /** Starts picking the other end of a new arrow on the chart. */
  setLinking: (l: Linking) => void;
  /** How many items are under it, at every level. */
  under: number;
  /** How many items the chart has. */
  count: number;
  /** Deletes the item; with everything under it when `branch`. */
  onDelete: (branch: boolean) => void;
}

const rowKey = (r: BoxArrow) => r.arrow?.id ?? `none:${r.item}`;

/**
 * An item's panel (⌄), under its line: every arrow out of its box and into
 * it, one row each, in the order the list shows them, each list with + for a
 * new one; then, closed until tapped, the box's look and its place.
 */
export function ItemPanel(p: PanelProps) {
  const { chart, it } = p;
  const id = it.box.id;
  const ref = useRef<HTMLDivElement>(null);
  const arrows = useMemo(() => boxArrows(chart, id), [chart, id]);
  /** The row whose ⋯ is open. */
  const [more, setMore] = useState<string | null>(null);
  /** The new arrow whose field is open. */
  const [adding, setAdding] = useState<Linking['way'] | null>(null);
  const [look, setLook] = useState(!!p.open.look);
  const [place, setPlace] = useState(false);
  const lookRef = useRef<HTMLElement>(null);
  /** Goes up each time the box's look is asked for, to bring it into view. */
  const [lookAsk, setLookAsk] = useState(p.open.look ? 1 : 0);
  const caption = boxCaption(it.box, 30);

  // Opened with ⌄, the panel itself takes the focus: no field, so no keyboard. Opened at a label, its field has it.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || p.open.label) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Asked again for the box's look (the chart's All settings) while open: it opens.
  const asked = useRef(p.open);
  useLayoutEffect(() => {
    if (asked.current === p.open) return;
    asked.current = p.open;
    if (!p.open.look) return;
    setLook(true);
    setLookAsk((n) => n + 1);
  }, [p.open]);
  useLayoutEffect(() => {
    if (lookAsk) lookRef.current?.scrollIntoView({ block: 'nearest' });
  }, [lookAsk]);

  const newArrow = (way: Linking['way']) => (
    <NewArrow
      chart={chart}
      apply={p.apply}
      id={id}
      way={way}
      open={adding === way}
      onOpen={(o) => setAdding(o ? way : null)}
      onPick={() => {
        setAdding(null);
        p.setLinking({ id, way });
      }}
    />
  );
  /** A part that stays closed until tapped. */
  const disclosure = (name: string, open: boolean, toggle: () => void) => (
    <button type="button" className="ip-fold" aria-expanded={open} onClick={toggle}>
      {name}{' '}
      <span className="ip-tri" aria-hidden>
        ▸
      </span>
    </button>
  );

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
              onFocused={p.onLabelShown}
            />
          );
        })
      ) : (
        <p className="ip-none">None</p>
      )}
      {newArrow(way === 'out' ? 'out' : 'in')}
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
      <section className="ip-part" data-part="look" ref={lookRef}>
        {disclosure('Box look', look, () => setLook(!look))}
        {look && <BoxLook chart={chart} apply={p.apply} boxId={id} select={p.select} />}
      </section>
      <section className="ip-part" data-part="place">
        {disclosure('Place, or delete', place, () => setPlace(!place))}
        {place && (
          <PlacePart
            chart={chart}
            it={it}
            under={p.under}
            count={p.count}
            onPlace={(to) => p.change((c) => placeItem(c, id, to))}
            onDelete={p.onDelete}
          />
        )}
      </section>
      <div className="ip-foot">
        <button type="button" onClick={p.onClose}>
          Done
        </button>
      </div>
    </div>
  );
}
