import { useCallback, useMemo, useRef, useState } from 'react';
import { boxKey } from '../model/nl';
import { nearTerm, suggestTerms, termsBesides } from '../model/terms';
import type { Box, Chart } from '../model/types';

/** Keeps the focus (and the iPad keyboard) in the field being typed in. */
const keepFocus = (e: React.SyntheticEvent) => e.preventDefault();

const WHY = {
  meaning: 'You typed what it stands for.',
  other: 'You typed another name for it.',
  form: 'Only capitals, marks or a plural s differ.',
  typo: 'It is spelled a little differently.',
} as const;

/**
 * Under a box text or label being typed: the chart's terms that match it, to
 * tap instead of typing on, and a hint when what is typed looks like a
 * different term already in the chart ("Same as Cortisol?").
 */
export function TermSuggest({
  chart,
  typed,
  onPick,
  boxes,
  onBox,
  className = '',
  style,
}: {
  chart: Chart;
  typed: string;
  onPick: (text: string) => void;
  /** Boxes already in the chart to offer first, each with its note; their names are left out of the terms. */
  boxes?: { box: Box; note: string }[];
  onBox?: (id: string) => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  const terms = useMemo(() => termsBesides(chart, typed), [chart, typed]);
  const chips = useMemo(() => {
    const named = new Set((boxes ?? []).map((b) => boxKey(b.box.text)));
    return suggestTerms(typed, terms).filter((t) => !named.has(boxKey(t.text)));
  }, [typed, terms, boxes]);
  const near = useMemo(() => nearTerm(typed, terms), [typed, terms]);
  if (!chips.length && !near && !boxes?.length) return null;
  return (
    <div className={`term-suggest ${className}`} style={style} role="group" aria-label="Terms to pick">
      {boxes?.map((b) => (
        <button
          key={b.box.id}
          type="button"
          className="term-box"
          onPointerDown={keepFocus}
          onMouseDown={keepFocus}
          onClick={() => onBox?.(b.box.id)}
        >
          <b>{b.box.text}</b> <span className="hint">{b.note}</span>
        </button>
      ))}
      {near && (
        <div className="term-near" role="status">
          <span>
            Same as <b>{near.term.text}</b>? <span className="hint">{WHY[near.why]}</span>
          </span>
          <button type="button" className="small primary" onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={() => onPick(near.term.text)}>
            Use {near.term.text}
          </button>
        </div>
      )}
      {chips.length > 0 && (
        <div className="term-chips">
          {chips.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`term-chip${t.used ? '' : ' unused'}`}
              title={t.meaning ? `${t.text}: ${t.meaning}` : t.used ? 'In the chart' : 'In your terms, not used yet'}
              onPointerDown={keepFocus}
              onMouseDown={keepFocus}
              onClick={() => onPick(t.text)}
            >
              {t.text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Whether a field is being typed in. Leaving it hides the suggestions a
 * moment later, so a tap on one still lands if the field lost focus first.
 */
export function useTyping(): { typing: boolean; onFocus: () => void; onBlur: () => void } {
  const [typing, setTyping] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const onFocus = useCallback(() => {
    window.clearTimeout(timer.current);
    setTyping(true);
  }, []);
  const onBlur = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setTyping(false), 250);
  }, []);
  return { typing, onFocus, onBlur };
}
