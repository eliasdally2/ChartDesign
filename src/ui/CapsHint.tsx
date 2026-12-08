import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { wasCapitalized } from '../model/capitals';

/** How long "Don't capitalize this" stays after a field is left, so it can still be tapped. */
const LINGER_MS = 6000;

/**
 * What a text field needs around the app's capitals: what the user last typed
 * there (so "Don't capitalize this" knows the app changed it), and the caret
 * put back where it was when the app capitalized the text under it.
 */
export function useCapsField<T extends HTMLInputElement | HTMLTextAreaElement>(value: string, ref: RefObject<T | null>) {
  const [typed, setTyped] = useState<string | null>(null);
  const sel = useRef<[number, number] | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // A capital put in by the app keeps the length, so the caret goes back to the same place.
  useLayoutEffect(() => {
    const el = ref.current;
    const s = sel.current;
    if (!el || !s || typed === null || document.activeElement !== el) return;
    if (value !== typed && value.length === typed.length && (el.selectionStart !== s[0] || el.selectionEnd !== s[1])) el.setSelectionRange(s[0], s[1]);
  }, [value, typed, ref]);
  return {
    /** What was typed last, or the value itself when nothing was. */
    typed: typed ?? value,
    /** Call with the field on every change the user makes. */
    onTyped: (el: T) => {
      window.clearTimeout(timer.current);
      setTyped(el.value);
      sel.current = [el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length];
    },
    onFocus: () => window.clearTimeout(timer.current),
    onBlur: () => {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setTyped(null), LINGER_MS);
    },
    forget: () => setTyped(null),
  };
}

/** "Don't capitalize this", under a field whose text the app has just given a capital letter. */
export function CapsHint({
  typed,
  shown,
  onKeep,
  className = '',
  style,
}: {
  typed: string;
  shown: string;
  onKeep: () => void;
  className?: string;
  style?: CSSProperties;
}) {
  if (!wasCapitalized(typed, shown, 'title')) return null;
  return (
    <div className={`caps-hint ${className}`} style={style}>
      <button
        type="button"
        className="small"
        // The field keeps the focus (and the iPad its keyboard).
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onKeep}
        title={`Keep “${typed.trim()}” as you typed it, everywhere in the chart`}
      >
        Don't capitalize this
      </button>
    </div>
  );
}
