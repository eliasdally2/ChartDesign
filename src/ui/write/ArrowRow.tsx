import { useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { setKeepCase } from '../../model/capitals';
import { indexChart, joinOf } from '../../model/graph';
import { clearLabel, removeArrow, updateArrow } from '../../model/ops';
import { addStepOnArrow, canAddStep, setOwnArrow, type BoxArrow } from '../../model/outline';
import type { Arrow, ArrowKind, Box, Chart } from '../../model/types';
import { BesideRow, ColourRow, LineRow, NoteBoxes, SideChartOpener } from '../arrowParts';
import { keepFocus } from '../arrowWords';
import { CapsHint, useCapsField } from '../CapsHint';
import { boxCaption, type Selection } from '../controls';
import type { Apply } from '../history';
import { JoinLook } from '../Look';
import { TermSuggest, useTyping } from '../TermSuggest';

const KINDS: { kind: ArrowKind; text: string }[] = [
  { kind: 'default', text: '↓ Plain' },
  { kind: 'positive', text: '⊕ Stimulates' },
  { kind: 'negative', text: '⊖ Inhibits' },
];

export interface RowProps {
  chart: Chart;
  apply: Apply;
  select: (s: Selection) => void;
  row: BoxArrow;
  /** Whether it points away from the panel's box or at it. */
  way: 'out' | 'into';
  /** The panel's box. */
  me: Box;
  /** A change that may take arrows away: those are told in a notice. */
  change: (fn: (c: Chart) => Chart) => void;
  /** A box was put on the arrow: it is selected, with its field ready to type in. */
  onCreated: (res: { chart: Chart; boxId: string }) => void;
  /** Its ⋯ is open. */
  more: boolean;
  onMore: () => void;
  /** Set (anew each time) when the panel is opened at this arrow's label: its field takes the focus. */
  focus?: object;
  /** Its label's field has taken the focus asked for: once only, not again when the row is drawn anew. */
  onFocused?: () => void;
}

/**
 * One arrow of an item's panel: the box at its other end, its type (the
 * iPad's own picker), a Label switch with the label's field, and ⋯ for its
 * rarer settings under the row.
 */
export function ArrowRow(p: RowProps) {
  const { chart, apply, row, way } = p;
  const a = row.arrow;
  const drawn = !!a && !a.hidden;
  const own = row.role !== 'extra';
  const end = `${way === 'out' ? 'to' : 'from'} “${boxCaption(row.other, 40)}”`;
  const field = useRef<HTMLInputElement>(null);
  const typing = useTyping();
  const caps = useCapsField(a?.label ?? '', field);
  // Turned on and not typed in yet: an empty label is the same as none, so leaving the field turns it off again.
  const [justOn, setJustOn] = useState(false);
  const [focusAsk, setFocusAsk] = useState(0);
  const labelOn = drawn && (!!a.label.trim() || justOn);

  useLayoutEffect(() => {
    const el = field.current;
    if (!focusAsk || !el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [focusAsk]);
  useLayoutEffect(() => {
    if (!p.focus || !drawn) return;
    setJustOn(true);
    setFocusAsk((n) => n + 1);
    p.onFocused?.();
  }, [p.focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const setType = (v: string) => {
    if (v === 'remove') {
      // Taking it away is asked for in so many words: no notice.
      if (a) apply((c) => removeArrow(c, a.id));
    } else if (v === 'none') {
      if (own) p.change((c) => setOwnArrow(c, row.item!, { dir: 'none' }));
    } else {
      const kind = v as ArrowKind;
      if (own) p.change((c) => setOwnArrow(c, row.item!, { dir: a?.up ? 'up' : 'down', kind, color: undefined }));
      else if (a) p.change((c) => updateArrow(c, a.id, { kind, color: undefined, ...(a.hidden ? { hidden: false } : {}) }));
    }
  };
  const toggleLabel = () => {
    if (!a) return;
    if (labelOn) {
      setJustOn(false);
      if (a.label) apply((c) => clearLabel(c, a.id));
    } else {
      setJustOn(true);
      setFocusAsk((n) => n + 1);
    }
  };

  return (
    <div className="ar" role="group" aria-label={`Arrow ${end}`}>
      <div className="ar-row">
        <span className="ar-end">
          <span className="ar-way" aria-hidden>
            {way === 'out' ? '→' : '←'}
          </span>{' '}
          {boxCaption(row.other, 40)}
        </span>
        <select className="ar-type" aria-label={`Type of the arrow ${end}`} value={drawn ? a.kind : 'none'} onChange={(e) => setType(e.target.value)}>
          {KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.text}
            </option>
          ))}
          {(own || a?.hidden) && <option value="none">· No arrow</option>}
          {!own && <option value="remove">× Remove</option>}
        </select>
        {drawn && (
          <>
            <button
              type="button"
              role="switch"
              aria-checked={labelOn}
              className="ar-switch"
              onPointerDown={keepFocus}
              onMouseDown={keepFocus}
              onClick={toggleLabel}
            >
              <span className="ar-track" aria-hidden>
                <span className="ar-knob" />
              </span>
              Label
            </button>
            <button type="button" className={`ar-dots${p.more ? ' on' : ''}`} aria-expanded={p.more} aria-label={`More for the arrow ${end}`} onClick={p.onMore}>
              ⋯
            </button>
          </>
        )}
      </div>
      {labelOn && (
        <>
          <input
            ref={field}
            className="ar-label"
            value={a.label}
            placeholder="Label"
            aria-label={`Label of the arrow ${end}`}
            enterKeyHint="done"
            onFocus={() => {
              typing.onFocus();
              caps.onFocus();
            }}
            onBlur={() => {
              typing.onBlur();
              caps.onBlur();
              setJustOn(false);
              // Leaving the field finishes the label: a one-word label gets its capital now.
              apply((c) => c);
            }}
            onChange={(e) => {
              setJustOn(true);
              caps.onTyped(e.currentTarget);
              apply((c) => updateArrow(c, a.id, { label: e.target.value }), `label:${a.id}`);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
          />
          {typing.typing && (
            <TermSuggest chart={chart} typed={a.label} onPick={(t) => apply((c) => updateArrow(c, a.id, { label: t }))} className="ar-under" />
          )}
          <CapsHint
            typed={caps.typed}
            shown={a.label}
            className="ar-under"
            onKeep={() => {
              apply((c) => setKeepCase(c, a.label, true, caps.typed));
              caps.forget();
            }}
          />
        </>
      )}
      {p.more && drawn && <ArrowMore {...p} arrow={a} />}
    </div>
  );
}

/** Under a row, after ⋯: the arrow's line, colour and way, a box on it, its note boxes and flow chart beside, the joined line. */
function ArrowMore(p: RowProps & { arrow: Arrow }) {
  const { chart, apply, row, way, arrow: a } = p;
  const openSideChart = useContext(SideChartOpener);
  const [join, setJoin] = useState(false);
  const head = a.up ? a.from : a.to;
  const joined = useMemo(() => !!joinOf(indexChart(chart), head)?.arrows.some((x) => x.id === a.id), [chart, head, a.id]);
  const me = `“${boxCaption(p.me, 30)}”`;
  const set = (patch: Parameters<typeof updateArrow>[2]) => apply((c) => updateArrow(c, a.id, patch));
  /** Turns it round. An item's own arrow is drawn down from the box it hangs from: for this box's own, that is toward it. */
  const turn = () => {
    const toward = way === 'out';
    if (row.role === 'extra') p.change((c) => updateArrow(c, a.id, { up: !a.up }));
    else p.change((c) => setOwnArrow(c, row.item!, { dir: (row.role === 'own') === toward ? 'down' : 'up' }));
  };
  return (
    <div className="ar-more">
      <LineRow arrow={a} set={set} />
      <ColourRow arrow={a} set={set} />
      <div className="ac-row">
        <span className="ac-name">Points</span>
        <div className="seg ar-points" role="radiogroup" aria-label="Points">
          {(['out', 'into'] as const).map((w) => (
            <button key={w} type="button" role="radio" aria-checked={way === w} className={way === w ? 'on' : ''} onClick={() => way !== w && turn()}>
              {w === 'out' ? `Away from ${me}` : `Toward ${me}`}
            </button>
          ))}
        </div>
      </div>
      {canAddStep(chart, a.id) && (
        <div className="ac-row">
          <button type="button" className="small" title="A new box on this arrow, between its two boxes" onClick={() => p.onCreated(addStepOnArrow(chart, a.id))}>
            + Put a box on this arrow
          </button>
        </div>
      )}
      {/* A sideways arrow has its label between its two boxes: no room for note boxes or a flow chart there. */}
      {/* A note box typed in keeps the panel's line selected: selecting the note would select the line its arrow starts at,
          which can be far off or folded away, and the list would open and scroll to it. */}
      {!a.side && <NoteBoxes chart={chart} apply={apply} select={() => p.select({ type: 'box', id: p.me.id })} arrow={a} />}
      {!a.side && openSideChart && <BesideRow chart={chart} apply={apply} arrow={a} open={openSideChart} />}
      {joined && (
        <>
          <div className="ac-row">
            <button
              type="button"
              className="small"
              aria-expanded={join}
              title="This arrow runs together with others into the box it points at; that shared line can have its own label"
              onClick={() => setJoin(!join)}
            >
              Label the joined line…
            </button>
          </div>
          {join && <JoinLook chart={chart} apply={apply} boxId={head} />}
        </>
      )}
    </div>
  );
}
