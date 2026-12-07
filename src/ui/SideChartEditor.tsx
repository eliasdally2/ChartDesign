/**
 * Edits the flow chart beside an arrow: the same list as the main chart's,
 * bound to that flow chart, and the arrows from its boxes into the main chart.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isSideBox } from '../model/ops';
import { addLink, linkTargets } from '../model/outline';
import { addSideLink, removeSideLink, setSideLinkKind, sideChartView, withSideChartView } from '../model/sideChart';
import { arrowColor, type Arrow, type ArrowKind, type Box, type Chart } from '../model/types';
import { ArrowMark, boxCaption, Icon, type Selection } from './controls';
import type { Apply } from './history';
import { ListPanel } from './ListPanel';

const KINDS: { kind: ArrowKind; label: string }[] = [
  { kind: 'default', label: '→ Points at' },
  { kind: 'positive', label: '⊕ Stimulates' },
  { kind: 'negative', label: '⊖ Inhibits' },
];

/** An arrow of the main chart, the way it points, with its label. */
export function arrowCaption(chart: Chart, a: Arrow, n = 16): string {
  const box = (id: string) => chart.rows.flatMap((r) => r.boxes).find((b) => b.id === id);
  const [tail, head] = a.up ? [a.to, a.from] : [a.from, a.to];
  const label = a.label.trim();
  return `${boxCaption(box(tail), n)} → ${boxCaption(box(head), n)}${label ? ` (${label.length > n ? `${label.slice(0, n - 1)}…` : label})` : ''}`;
}

interface Props {
  chart: Chart;
  apply: Apply;
  arrowId: string;
  /** A box of it tapped on the chart (or just made), and whether to type in it; `n` changes with every tap. */
  tap?: { id?: string; type?: boolean; n: number };
  onDone: () => void;
  onInfo: (text: string) => void;
}

export function SideChartEditor({ chart, apply, arrowId, tap, onDone, onInfo }: Props) {
  const view = useMemo(() => sideChartView(chart, arrowId), [chart, arrowId]);
  const [selection, setSelection] = useState<Selection>(null);
  const [focusBox, setFocusBox] = useState<string | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  // Gone (undone, or taken away): back to the main chart.
  useEffect(() => {
    if (!view) onDone();
  }, [view, onDone]);

  const subApply: Apply = useCallback(
    (fn, key) =>
      apply((c) => {
        const v = sideChartView(c, arrowId);
        return v ? withSideChartView(c, arrowId, fn(v)) : c;
      }, key && `beside:${arrowId}:${key}`),
    [apply, arrowId],
  );

  const linkTo = useCallback(
    (target: string) => {
      const v = viewRef.current;
      if (!v || !linking || target === linking) return;
      const t = linkTargets(v, linking).find((x) => x.box.id === target);
      if (!t?.ok) {
        onInfo(t?.why === 'same level' ? 'Those two boxes are on the same level, so no arrow can run between them.' : 'An arrow already joins those two boxes that way.');
        return;
      }
      const next = addLink(v, linking, target);
      const made = next.arrows.find((a) => !v.arrows.some((o) => o.id === a.id));
      subApply(() => next);
      setLinking(null);
      setSelection(made ? { type: 'arrow', id: made.id } : { type: 'box', id: linking });
    },
    [linking, subApply, onInfo],
  );

  // A tap on one of its boxes on the chart: the end of an arrow being drawn, or the box to work on.
  const lastTap = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!tap || tap.n === lastTap.current) return;
    lastTap.current = tap.n;
    const v = viewRef.current;
    if (!tap.id || !v?.rows.some((r) => r.boxes.some((b) => b.id === tap.id))) return;
    if (linking) linkTo(tap.id);
    else {
      setSelection({ type: 'box', id: tap.id });
      if (tap.type) setFocusBox(tap.id);
    }
  }, [tap, linking, linkTo]);

  const select = useCallback(
    (s: Selection) => {
      const v = viewRef.current;
      if (linking && s?.type === 'box' && v && !isSideBox(v, s.id)) linkTo(s.id);
      else setSelection(s);
    },
    [linking, linkTo],
  );

  if (!view) return null;
  const arrow = chart.arrows.find((a) => a.id === arrowId)!;
  return (
    <ListPanel
      chart={view}
      apply={subApply}
      selection={selection}
      select={select}
      focusBox={focusBox}
      setFocusBox={setFocusBox}
      linking={linking}
      setLinking={setLinking}
      onLinkTo={linkTo}
      top={
        <div className="beside-top">
          <div className="beside-head">
            <button type="button" className="small" onClick={onDone} title="Back to the list of the main chart">
              <Icon name="left" /> Main chart
            </button>
            <span className="beside-title">
              Flow chart beside <b>{arrowCaption(chart, arrow, 18)}</b>
            </span>
          </div>
          <p className="hint beside-hint">
            Its own boxes and arrows, drawn in a frame beside the arrow’s label. Its boxes can also point into the main chart.
          </p>
          <IntoMain chart={chart} apply={apply} arrowId={arrowId} own={view.rows.flatMap((r) => r.boxes)} selected={selection?.type === 'box' ? selection.id : undefined} />
        </div>
      }
    />
  );
}

/** The arrows from the flow chart's boxes into the main chart: each with its type, and a way to add one. */
function IntoMain({ chart, apply, arrowId, own, selected }: { chart: Chart; apply: Apply; arrowId: string; own: Box[]; selected?: string }) {
  const links = chart.arrows.find((a) => a.id === arrowId)?.sideChart?.links ?? [];
  const mainBoxes = chart.rows.flatMap((r) => r.boxes);
  const mainArrows = chart.arrows.filter((a) => !a.hidden);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [kind, setKind] = useState<ArrowKind>('default');
  const fromId = own.some((b) => b.id === from) ? from : selected && own.some((b) => b.id === selected) ? selected : (own[0]?.id ?? '');
  const ownCaption = (id: string) => boxCaption(own.find((b) => b.id === id), 22);
  const target = (l: { to: string; toArrow?: true }) => {
    if (!l.toArrow) return boxCaption(mainBoxes.find((b) => b.id === l.to), 22);
    const a = chart.arrows.find((x) => x.id === l.to);
    return a ? `the arrow ${arrowCaption(chart, a, 16)}` : '';
  };
  return (
    <section className="into-main" aria-label="Arrows into the main chart">
      <div className="into-name">Arrows into the main chart</div>
      {links.map((l) => (
        <div key={l.id} className="into-row">
          <ArrowMark dir="right" kind={l.kind} color={arrowColor({ kind: l.kind })} />
          <span className="into-text">
            {ownCaption(l.from)} <span className="hint">to</span> {target(l)}
          </span>
          <select
            value={l.kind}
            aria-label={`Type of the arrow from “${ownCaption(l.from)}”`}
            onChange={(e) => apply((c) => setSideLinkKind(c, arrowId, l.id, e.target.value as ArrowKind))}
          >
            {KINDS.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="ghost icon danger"
            title="Remove this arrow"
            aria-label={`Remove the arrow from “${ownCaption(l.from)}”`}
            onClick={() => apply((c) => removeSideLink(c, arrowId, l.id))}
          >
            <Icon name="x" />
          </button>
        </div>
      ))}
      <div className="into-add">
        <select value={fromId} aria-label="From its box" onChange={(e) => setFrom(e.target.value)}>
          {own.map((b) => (
            <option key={b.id} value={b.id}>
              {boxCaption(b, 28)}
            </option>
          ))}
        </select>
        <select value={kind} aria-label="Type of the new arrow" onChange={(e) => setKind(e.target.value as ArrowKind)}>
          {KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </select>
        <select value={to} aria-label="What it points at in the main chart" onChange={(e) => setTo(e.target.value)}>
          <option value="">…in the main chart</option>
          <optgroup label="Boxes">
            {mainBoxes.map((b) => (
              <option key={b.id} value={`box:${b.id}`}>
                {boxCaption(b, 28)}
              </option>
            ))}
          </optgroup>
          {mainArrows.length > 0 && (
            <optgroup label="Arrows">
              {mainArrows.map((a) => (
                <option key={a.id} value={`arrow:${a.id}`}>
                  {arrowCaption(chart, a, 14)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <button
          type="button"
          className="small"
          disabled={!fromId || !to}
          onClick={() => {
            const toArrow = to.startsWith('arrow:');
            const id = to.slice(toArrow ? 6 : 4);
            apply((c) => addSideLink(c, arrowId, { from: fromId, to: id, toArrow, kind }));
            setTo('');
          }}
        >
          <Icon name="plus" /> Add arrow
        </button>
      </div>
    </section>
  );
}
