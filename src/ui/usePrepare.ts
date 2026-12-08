import { useCallback, useRef, useState } from 'react';
import type { AIErrorCode, ExtractResult, Progress } from '../ai/client';
import { applyPrepared, prepareSource, type PrepareSource } from '../ai/prepare';
import { capitalizeChart } from '../model/capitals';
import { termList } from '../model/terms';
import type { Chart } from '../model/types';
import type { Apply } from './history';

export type PrepareRun =
  | { state: 'idle' }
  | { state: 'running'; from: PrepareSource['from']; started: number; progress: Progress; ctrl: AbortController }
  | { state: 'done'; from: PrepareSource['from']; started: number; seconds: number; result: ExtractResult; made: Chart }
  | { state: 'failed'; message: string; code: AIErrorCode };

export interface Prepare {
  run: PrepareRun;
  /** Sends the notes (or the list) and sets the chart up from the answer. */
  start: () => void;
  stop: () => void;
  /** Puts the result or the error away. */
  dismiss: () => void;
}

interface Options {
  chart: Chart;
  apply: Apply;
  apiKey: string;
  /** There is no key yet. */
  onNoKey: () => void;
  /** There are no notes and no list to read. */
  onNothing: () => void;
  onStart: () => void;
  /** The chart was set up from the answer. */
  onMade: (chart: Chart) => void;
}

/**
 * Prepare: the AI reads the chart's notes, or its list when there are none,
 * and makes the list, the chart's name and its terms from them. The answer is
 * drafted and then checked against the text before anything is used.
 */
export function usePrepare(opts: Options): Prepare {
  const [run, setRun] = useState<PrepareRun>({ state: 'idle' });
  const latest = useRef(opts);
  latest.current = opts;
  const running = useRef<AbortController | null>(null);

  const start = useCallback(async () => {
    if (running.current) return;
    const o = latest.current;
    const src = prepareSource(o.chart);
    if (!src) return o.onNothing();
    if (!o.apiKey) return o.onNoKey();
    const ctrl = new AbortController();
    running.current = ctrl;
    const started = Date.now();
    setRun({ state: 'running', from: src.from, started, progress: { phase: 'thinking', connections: 0 }, ctrl });
    o.onStart();
    try {
      const { extractChart } = await import('../ai/client');
      const result = await extractChart(src.text, {
        apiKey: o.apiKey,
        signal: ctrl.signal,
        // The chart's own terms and lines: the answer reuses the terms and keeps what the chart shows.
        terms: termList(o.chart).map(({ text, meaning, other }) => ({ text, meaning, other })),
        current: src.current,
        onProgress: (progress) => setRun((r) => (r.state === 'running' && r.ctrl === ctrl ? { ...r, progress } : r)),
      });
      // Stopped meanwhile (another chart was started or opened): the answer is for a chart that is gone.
      if (ctrl.signal.aborted) return setRun({ state: 'idle' });
      // Finished as the history finishes a change, so the chart shown is this very chart and its Undo stays offered.
      const made = capitalizeChart(applyPrepared(latest.current.chart, result), true);
      latest.current.apply(() => made);
      latest.current.onMade(made);
      setRun({ state: 'done', from: src.from, started, seconds: (Date.now() - started) / 1000, result, made });
    } catch (e) {
      const err = e as Error & { code?: AIErrorCode };
      const code: AIErrorCode = err.code ?? 'other';
      setRun(code === 'aborted' ? { state: 'idle' } : { state: 'failed', message: err.message || String(e), code });
    } finally {
      running.current = null;
    }
  }, []);

  const stop = useCallback(() => running.current?.abort(), []);
  const dismiss = useCallback(() => setRun((r) => (r.state === 'running' ? r : { state: 'idle' })), []);
  return { run, start, stop, dismiss };
}
