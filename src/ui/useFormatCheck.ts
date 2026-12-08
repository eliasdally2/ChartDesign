import { useCallback, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import type { AIErrorCode } from '../ai/client';
import { applyFormatFixes, caretAfterFix, chartSpots, spotKey, spotsToCheck, type FormatFix, type SpotFix } from '../ai/format';
import type { Chart } from '../model/types';
import type { Apply } from './history';

/** Texts were reformatted: what changed, and how to put them back. */
export interface FormatNotice {
  changed: FormatFix[];
  undo: () => void;
}

interface Options {
  chart: Chart;
  apply: Apply;
  apiKey: string;
  /** The user has the check switched on. */
  enabled: boolean;
  /** Not now: the AI is rebuilding the chart, or text is typed where a change under the cursor would get in the way. */
  paused: boolean;
  onFixed: (n: FormatNotice) => void;
  /** The check cannot go on (the key was refused, the credit ran out). */
  onStopped: (message: string) => void;
}

/** A moment after the last change, the texts typed since are checked; the one still being typed in waits longer. */
const SOON = 2500;
const LATER = 8000;
/** After a request fails for a passing reason, none is sent for this long. */
const BACK_OFF = 60_000;

/** Where the field with the cursor writes to, as a text's place in the chart. */
const typingIn = () => document.activeElement?.getAttribute?.('data-spot') ?? undefined;

/**
 * Checks the notation of text typed by hand ("H1 receptor" → "H₁ receptor")
 * with a small request, a moment after typing stops. Each text is looked at
 * once where it stands: one put back by hand is left alone. The texts a chart
 * holds when it is opened or made by the AI are taken as they are.
 */
export function useFormatCheck(opts: Options): { baseline: (chart: Chart) => void } {
  const latest = useRef(opts);
  latest.current = opts;
  const seen = useRef<Set<string> | null>(null);
  if (!seen.current) seen.current = new Set(chartSpots(opts.chart).map(spotKey));
  /** What the API said of each text it was asked about: its corrected form, or null when it is right. */
  const known = useRef(new Map<string, string | null>());
  const queue = useRef<Promise<void>>(Promise.resolve());
  const notBefore = useRef(0);
  const stopped = useRef(false);

  const pass = useCallback(async (withTyped: boolean) => {
    const o = latest.current;
    if (!o.enabled || o.paused || !o.apiKey || stopped.current || Date.now() < notBefore.current) return;
    const ask = [...new Set(spotsToCheck(o.chart, seen.current!, withTyped ? undefined : typingIn()).map((s) => s.text))].filter((t) => !known.current.has(t));
    try {
      if (ask.length) {
        const { checkFormatting, MAX_FORMAT_TEXTS } = await import('../ai/client');
        const asked = ask.slice(0, MAX_FORMAT_TEXTS);
        const res = await checkFormatting(asked, { apiKey: o.apiKey });
        for (const t of asked) known.current.set(t, null);
        for (const f of res.fixes) known.current.set(f.from, f.to);
      }
    } catch (e) {
      const code = (e as { code?: AIErrorCode }).code;
      if (code === 'key' || code === 'credit') {
        stopped.current = true;
        latest.current.onStopped((e as Error).message);
      } else notBefore.current = Date.now() + BACK_OFF;
      return;
    }
    // The chart may have changed while the answer came: fix the texts that are still as they were asked about.
    const now = latest.current;
    if (now.paused || !now.enabled) return;
    const answered = spotsToCheck(now.chart, seen.current!, withTyped ? undefined : typingIn()).filter((s) => known.current.has(s.text));
    const fixes: SpotFix[] = [];
    for (const s of answered) {
      seen.current!.add(spotKey(s));
      const to = known.current.get(s.text);
      if (to) {
        fixes.push({ where: s.where, from: s.text, to });
        seen.current!.add(spotKey({ where: s.where, text: to }));
      }
    }
    const { changed } = applyFormatFixes(now.chart, fixes);
    if (!changed.length) return;
    // The field with the cursor may be one of them: its cursor stays by the same characters.
    const field = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
    const mine = field && 'setSelectionRange' in field ? fixes.find((f) => f.where === field.getAttribute('data-spot') && f.from === field.value) : undefined;
    const caret = mine && field ? [field.selectionStart ?? 0, field.selectionEnd ?? 0] : undefined;
    flushSync(() => now.apply((c) => applyFormatFixes(c, fixes).chart));
    if (mine && field && caret && document.activeElement === field && field.value === mine.to) {
      field.setSelectionRange(caretAfterFix(mine.from, mine.to, caret[0]), caretAfterFix(mine.from, mine.to, caret[1]));
    }
    const back = fixes.map((f) => ({ where: f.where, from: f.to, to: f.from }));
    now.onFixed({ changed, undo: () => latest.current.apply((c) => applyFormatFixes(c, back).chart) });
  }, []);

  const { chart, enabled, paused, apiKey } = opts;
  useEffect(() => {
    if (!enabled || paused || !apiKey) return;
    const run = (withTyped: boolean) => () => {
      queue.current = queue.current.then(() => pass(withTyped)).catch(() => {});
    };
    const soon = setTimeout(run(false), SOON);
    const later = setTimeout(run(true), LATER);
    return () => {
      clearTimeout(soon);
      clearTimeout(later);
    };
  }, [chart, enabled, paused, apiKey, pass]);

  // A new key may work where the last one was refused.
  useEffect(() => {
    stopped.current = false;
    notBefore.current = 0;
  }, [apiKey]);

  /**
   * Takes a chart's texts as they are: they are not sent for checking. The
   * texts taken before stay taken, so that a chart brought back by Undo is
   * left as it was too.
   */
  const baseline = useCallback((c: Chart) => {
    for (const s of chartSpots(c)) seen.current!.add(spotKey(s));
  }, []);
  return { baseline };
}
