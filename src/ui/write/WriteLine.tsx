import { useLayoutEffect, useMemo, useRef, type CSSProperties, type ReactNode } from 'react';
import { setKeepCase } from '../../model/capitals';
import { updateBoxText } from '../../model/ops';
import { canIndent, canOutdent, canPointToBox, commitTyped, pointToBox, type OutlineItem } from '../../model/outline';
import { isSampleText } from '../../model/presets';
import { joinSameText } from '../../model/terms';
import { arrowColor, type Arrow, type Chart } from '../../model/types';
import { arrowWords, keepFocus } from '../arrowWords';
import { CapsHint, useCapsField } from '../CapsHint';
import { boxCaption, Icon, type Selection } from '../controls';
import type { Apply } from '../history';
import { TermSuggest, useTyping } from '../TermSuggest';
import { boxChoices } from './choices';
import { arrowSign, levelLook } from './fold';

/** While an arrow is being drawn: the box it is drawn from (or to), or whether this box can be its other end. */
export type Pick = 'from' | { ok: boolean; why?: string } | undefined;

export interface LineProps {
  chart: Chart;
  apply: Apply;
  select: (s: Selection) => void;
  it: OutlineItem;
  /** The list's width, so the text field's height follows a resize. */
  width: number;
  first: boolean;
  selected: boolean;
  /** Another box has the same text. */
  dup: boolean;
  /** It is being dragged, or is under the item being dragged. */
  faded: boolean;
  /** A press on the grip: it may become a drag. */
  onGrip: (e: React.PointerEvent) => void;
  /** Ids of the boxes and arrows the AI's last answer changed. */
  marked: Set<string>;
  /** How many items are under it, at every level. */
  kids: number;
  /** What is under it is hidden. */
  folded: boolean;
  onFold: () => void;
  focus: boolean;
  /** The ids of the items typed in since their text was last read. */
  typed: Set<string>;
  onFocused: () => void;
  pick: Pick;
  /** `in` when a tapped box is where the arrow being drawn comes from. */
  way: 'out' | 'in';
  onPick: () => void;
  /** Its panel (⌄) is open. */
  open: boolean;
  onOpen: () => void;
  /** The label was tapped: the panel opens at it. */
  onLabel: () => void;
  /** Its panel, while open: shown under the line. */
  panel?: ReactNode;
  onEnter: () => void;
  onBackEmpty: () => void;
  onLevel: (d: -1 | 1) => void;
  onMove: (d: -1 | 1) => void;
  onStep: (d: -1 | 1) => void;
  onPaste: (text: string) => boolean;
  lineRef: (el: HTMLElement | null) => void;
}

/** The sign after "→ also to": the arrow's type, nothing for a plain one, · for one not drawn. */
function alsoSign(a: Arrow): string {
  if (a.hidden) return '·';
  return a.kind === 'positive' ? '⊕' : a.kind === 'negative' ? '⊖' : '';
}

/**
 * One line of Write: an item of the list. From the left: the grip, the indent,
 * room for the collapse triangle, the level's bullet, the sign of the arrow
 * from the line above, the text, the arrow's label, ← → on the line being
 * worked on, and ⌄ for its panel. Under it, its other arrows and the hints.
 */
export function WriteLine(p: LineProps) {
  const { chart, apply, it } = p;
  const id = it.box.id;
  const a = it.arrow;
  const ref = useRef<HTMLTextAreaElement>(null);
  const typing = useTyping();
  const caps = useCapsField(it.box.text, ref);
  const look = levelLook(it.depth);
  const sign = arrowSign(it);
  const label = a && !a.hidden ? a.label.trim() : '';
  const caption = boxCaption(it.box, 30);
  const picking = p.pick !== undefined;
  // A name already in the chart: a line with a parent and no sub-items can turn into an arrow from its parent to that box.
  const boxes = useMemo(
    () =>
      it.parent && typing.typing
        ? boxChoices(chart, it.box.text, it.parent, 'out')
            .filter((b) => canPointToBox(chart, id, b.box.id))
            .map((b) => ({ box: b.box, note: 'in the chart · draws an arrow to it' }))
        : [],
    [chart, it.parent, it.box.text, id, typing.typing],
  );
  const canPick = typeof p.pick === 'object' && p.pick.ok;
  // ← and → only on the line being worked on, so the other lines keep their room.
  const levels = p.selected && !picking;

  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight + 2}px`;
  }, [it.box.text, p.width, it.depth, label, levels]);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!p.focus || !t) return;
    t.focus();
    if (isSampleText(id, t.value)) t.select();
    else t.setSelectionRange(t.value.length, t.value.length);
    t.scrollIntoView({ block: 'nearest' });
    p.onFocused();
  }, [p.focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectMe = () => {
    if (!p.selected) p.select({ type: 'box', id });
  };
  const keys = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      p.onEnter();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      p.onLevel(e.shiftKey ? -1 : 1);
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      p.onMove(e.key === 'ArrowUp' ? -1 : 1);
    }
  };
  const pickWords = p.way === 'out' ? (canPick ? 'Arrow to' : 'No arrow can go to') : canPick ? 'Arrow from' : 'No arrow can come from';

  return (
    <div
      className={`wl${p.selected ? ' sel' : ''}${p.faded ? ' faded' : ''}`}
      role="listitem"
      ref={p.lineRef}
      data-id={id}
      data-depth={it.depth}
      style={{ '--d': it.depth } as CSSProperties}
    >
      {/* A thin line down the left of the sub-items of each level above, in that level's colour. */}
      {Array.from({ length: it.depth }, (_, k) => (
        <span key={k} className="wl-guide" aria-hidden style={{ '--k': k, background: levelLook(k).color } as CSSProperties} />
      ))}
      <div
        className={`wl-row${p.pick === 'from' ? ' from' : ''}${picking && !canPick && p.pick !== 'from' ? ' off' : ''}${
          p.marked.has(id) || (a && p.marked.has(a.id)) ? ' marked' : ''
        }`}
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest('button, textarea')) selectMe();
        }}
      >
        {/* Held and dragged, it moves the item with everything under it; a tap changes nothing, and leaves the keyboard up. */}
        <button
          type="button"
          className="wl-grip"
          aria-label={`Move “${caption}”`}
          onPointerDown={(e) => {
            keepFocus(e);
            p.onGrip(e);
          }}
          onMouseDown={keepFocus}
        >
          ⠿
        </button>
        <span className="wl-indent" aria-hidden />
        {p.kids > 0 ? (
          <button
            type="button"
            className={`wl-fold${p.folded ? '' : ' open'}`}
            aria-expanded={!p.folded}
            aria-label={`${p.folded ? 'Show' : 'Hide'} what is under “${caption}”`}
            disabled={picking}
            onPointerDown={keepFocus}
            onMouseDown={keepFocus}
            onClick={p.onFold}
          >
            ▸
          </button>
        ) : (
          <span className="wl-fold" aria-hidden />
        )}
        <span className="wl-bullet" aria-hidden style={{ color: look.color }}>
          {look.bullet}
        </span>
        {sign && (
          <span className="wl-sign" role="img" aria-label={sign.words} title={sign.words} style={{ color: sign.color }}>
            {sign.sign}
          </span>
        )}
        <span className="wl-body">
          <textarea
            ref={ref}
            className="wl-text"
            data-spot={`box:${id}`}
            value={it.box.text}
            rows={1}
            style={{ fontSize: look.size, fontWeight: look.weight }}
            placeholder={p.first ? 'Type the first box…' : it.side ? `Box on the ${it.side}…` : it.parent ? 'Box under the one above…' : 'Box…'}
            aria-label={`Item ${caption}, level ${it.depth + 1}`}
            enterKeyHint="next"
            readOnly={picking}
            onFocus={(e) => {
              typing.onFocus();
              caps.onFocus();
              selectMe();
              // A preset's sample text is there to be typed over: select it, once the tap has put its cursor down.
              const t = e.currentTarget;
              if (isSampleText(id, t.value)) setTimeout(() => document.activeElement === t && isSampleText(id, t.value) && t.select());
            }}
            onBlur={() => {
              typing.onBlur();
              caps.onBlur();
              if (p.typed.delete(id)) apply((c) => commitTyped(c, id).chart);
            }}
            onChange={(e) => {
              p.typed.add(id);
              caps.onTyped(e.currentTarget);
              apply((c) => updateBoxText(c, id, e.target.value), `text:${id}`);
            }}
            onKeyDown={(e) => {
              const t = e.currentTarget;
              if (e.key === 'Backspace' && !t.value) {
                e.preventDefault();
                // A held key stops once the item is empty: taking it away needs a press of its own.
                if (!e.repeat) p.onBackEmpty();
              } else if (e.key === 'ArrowUp' && !e.altKey && t.selectionStart === 0 && t.selectionEnd === 0) {
                e.preventDefault();
                p.onStep(-1);
              } else if (e.key === 'ArrowDown' && !e.altKey && t.selectionStart === t.value.length) {
                e.preventDefault();
                p.onStep(1);
              } else keys(e);
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text/plain');
              if (/\n/.test(text) && p.onPaste(text)) e.preventDefault();
            }}
          />
          {p.folded && p.kids > 0 && <span className="wl-hidden">+{p.kids} hidden</span>}
          {label && (
            <button
              type="button"
              className="wl-label"
              aria-label={`Label “${label}”: change it`}
              title="The arrow’s label: tap to change it"
              disabled={picking}
              onClick={p.onLabel}
            >
              {label}
            </button>
          )}
        </span>
        <span className="wl-tools">
          {levels && (
            <>
              <button
                type="button"
                className="wl-level"
                aria-label="One level out"
                title="One level out (Shift+Tab): after the item it is under"
                disabled={!canOutdent(chart, id)}
                onPointerDown={keepFocus}
                onMouseDown={keepFocus}
                onClick={() => p.onLevel(-1)}
              >
                ←
              </button>
              <button
                type="button"
                className="wl-level"
                aria-label="One level in"
                title="One level in (Tab): under the item above it, with an arrow from it"
                disabled={!canIndent(chart, id)}
                onPointerDown={keepFocus}
                onMouseDown={keepFocus}
                onClick={() => p.onLevel(1)}
              >
                →
              </button>
            </>
          )}
          <button
            type="button"
            className={`wl-open${p.open ? ' on' : ''}`}
            aria-expanded={p.open}
            aria-label={`Arrows and settings of “${caption}”`}
            title={p.open ? 'Close' : 'Its arrows, label, look and place'}
            disabled={picking}
            onClick={p.onOpen}
          >
            <Icon name="chevron" size={18} />
          </button>
        </span>
        {picking && p.pick !== 'from' && (
          <button type="button" className="wl-pick" disabled={!canPick} aria-label={`${pickWords} “${caption}”`} onClick={p.onPick}>
            {!canPick && typeof p.pick === 'object' && p.pick.why && <span className="wl-why">{p.pick.why}</span>}
          </button>
        )}
      </div>
      {it.links.map((l) => {
        const s = alsoSign(l.arrow);
        const text = l.arrow.hidden ? '' : l.arrow.label.trim();
        return (
          <div key={l.arrow.id} className={`wl-also${p.marked.has(l.arrow.id) ? ' marked' : ''}`}>
            → also to <i>{boxCaption(l.other, 40)}</i>
            {s && (
              <>
                {' '}
                <span className="wl-also-sign" role="img" aria-label={arrowWords(l.arrow)} style={{ color: arrowColor(l.arrow) }}>
                  {s}
                </span>
              </>
            )}
            {text && (
              <>
                {' '}
                <span className="wl-also-label">{text}</span>
              </>
            )}
          </div>
        );
      })}
      {typing.typing && !picking && (
        <TermSuggest
          chart={chart}
          typed={it.box.text}
          onPick={(t) => apply((c) => updateBoxText(c, id, t))}
          boxes={boxes}
          onBox={(other) => {
            apply((c) => pointToBox(c, id, other));
            if (it.parent) p.select({ type: 'box', id: it.parent });
          }}
          className="wl-under"
        />
      )}
      {!picking && (
        <CapsHint
          typed={caps.typed}
          shown={it.box.text}
          className="wl-under"
          onKeep={() => {
            apply((c) => setKeepCase(c, it.box.text, true, caps.typed));
            caps.forget();
          }}
        />
      )}
      {p.dup && p.selected && !picking && (
        <div className="dup-note wl-under" role="status">
          <span className="hint">Another box has the same text.</span>
          <button type="button" className="small" onClick={() => apply(joinSameText)}>
            Make them one box
          </button>
        </div>
      )}
      {p.panel}
    </div>
  );
}
