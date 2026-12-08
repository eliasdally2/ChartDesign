import { useEffect, useMemo, useState } from 'react';
import { textsToAsk, type NotationAnswers } from '../model/checks';
import type { Chart } from '../model/types';

/**
 * What the AI said of each text it was asked about in this visit: its
 * notation corrected, or null when it is right. One for the whole page, so
 * the panel at Save and Check the writing share it, and no text is asked
 * about twice.
 */
const known = new Map<string, string | null>();
/** The texts the request out now is for: one request at a time, for the whole page. */
const asking = new Set<string>();
/** Every mounted hook, told when answers come. */
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

interface Options {
  chart: Chart;
  apiKey: string;
  /** The user has the notation check on. */
  enabled: boolean;
  /** The answers are wanted now: the panel or the check is open. */
  active: boolean;
  /** What Skip and Ignore stored. */
  ignored: ReadonlySet<string>;
}

/**
 * The notation answers for the chart's texts, asked for while `active`, one
 * batch at a time, and again whenever the chart gains texts without an answer
 * (after an Accept). Nothing is asked while typing: only when the answers are
 * wanted. An answer that comes after they stop being wanted is kept.
 */
export function useNotation(o: Options): { answers: NotationAnswers; pending: boolean; error: string | null; noKey: boolean } {
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const l = () => setVersion((v) => v + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  // Opened again, or with another key: a request that failed may work now.
  useEffect(() => {
    if (o.active) setError(null);
  }, [o.active, o.apiKey]);

  const { chart, apiKey, enabled, active, ignored } = o;
  const ready = active && enabled && !!apiKey.trim();
  // The texts still without an answer (some may be asked about already).
  const waiting = useMemo(() => (ready ? textsToAsk(chart, known, ignored).length : 0), [ready, chart, ignored, version]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!ready || error || asking.size) return;
    const batch = textsToAsk(chart, known, ignored)[0] ?? [];
    if (!batch.length) return;
    for (const t of batch) asking.add(t);
    void (async () => {
      try {
        const { checkFormatting } = await import('../ai/client');
        const res = await checkFormatting(batch, { apiKey });
        for (const t of batch) known.set(t, null);
        for (const f of res.fixes) known.set(f.from, f.to);
      } catch (e) {
        setError((e as Error).message || 'The notation check failed.');
      } finally {
        for (const t of batch) asking.delete(t);
        tell();
      }
    })();
  }, [ready, error, chart, ignored, apiKey, version]);

  const answers = useMemo<NotationAnswers>(() => new Map(known), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  return { answers, pending: ready && !error && waiting > 0, error, noKey: enabled && !apiKey.trim() };
}
