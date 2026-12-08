import { useCallback, useRef, useState } from 'react';
import { applyChanges } from '../ai/change';
import type { AIErrorCode, ExtractResult, Progress } from '../ai/client';
import { applyPrepared, prepareSource } from '../ai/prepare';
import { capitalizeChart, type CaseStyle } from '../model/capitals';
import { describeMarks, diffMarks, type Marks } from '../model/marks';
import { termList } from '../model/terms';
import type { Chart } from '../model/types';
import type { Apply } from './history';

/** What is asked: the chart made again from the notes, or a change in a sentence. */
export type AskWhat = 'notes' | 'change';

export type AskRun =
  | { state: 'idle' }
  | {
      state: 'running';
      what: AskWhat;
      /** For notes: whether the notes are read, or (with none) the list itself. */
      from: 'notes' | 'list';
      started: number;
      progress: Progress;
      ctrl: AbortController;
    }
  | {
      state: 'done';
      what: AskWhat;
      from: 'notes' | 'list';
      started: number;
      seconds: number;
      /** The chart the answer was made on, and the chart it made (the same chart when nothing changed). */
      before: Chart;
      after: Chart;
      marks: Marks;
      /** "Added 2 boxes and 3 arrows", or "No change". */
      describe: string;
      /** For notes: what the AI understood, put right and noted. */
      result?: ExtractResult;
      /** For a change: the AI's own summary, and the changes that could not be made. */
      summary?: string;
      skipped?: string[];
      inputTokens: number;
      outputTokens: number;
    }
  | { state: 'failed'; what: AskWhat; message: string; code: AIErrorCode; text: string };

export interface Ask {
  run: AskRun;
  /** The chart made again from the chart and its notes (or, with no notes, from its list). */
  askNotes: () => void;
  /** A change to the chart, said in a sentence. */
  askChange: (text: string) => void;
  stop: () => void;
  /** The answer is kept: the bar and its marks go. */
  keep: () => void;
  /** The bar goes, after a failure or an Undo. */
  dismiss: () => void;
}

interface Options {
  chart: Chart;
  apply: Apply;
  apiKey: string;
  /** The capital letters an answer is finished in, as the history finishes a change. */
  style: CaseStyle;
  onNoKey: () => void;
  /** A request starts: the list should show, with nothing selected. */
  onStart?: () => void;
  /** The chart an answer made. */
  onMade?: (chart: Chart) => void;
}

/** The marks to show: those of the last answer, while the chart is still the one it made. */
export function shownMarks(run: AskRun, chart: Chart): Marks | undefined {
  return run.state === 'done' && run.after === chart && run.after !== run.before ? run.marks : undefined;
}

/**
 * The Ask AI box's requests. One at a time; each answer is finished as the
 * history finishes a change (one Undo takes it back), and the chart before and
 * after it are kept, to mark what it changed.
 */
export function useAsk(opts: Options): Ask {
  const [run, setRun] = useState<AskRun>({ state: 'idle' });
  const latest = useRef(opts);
  latest.current = opts;
  const running = useRef<AbortController | null>(null);

  const go = useCallback(async (what: AskWhat, text: string) => {
    if (running.current) return;
    const o = latest.current;
    const src = what === 'notes' ? prepareSource(o.chart) : null;
    if (what === 'notes' ? !src : !text.trim() || o.chart.rows.every((r) => r.boxes.every((b) => !b.text.trim()))) return;
    if (!o.apiKey) return o.onNoKey();
    const ctrl = new AbortController();
    running.current = ctrl;
    const started = Date.now();
    const from = src?.from ?? 'notes';
    setRun({ state: 'running', what, from, started, progress: { phase: 'thinking', connections: 0 }, ctrl });
    o.onStart?.();
    try {
      const client = await import('../ai/client');
      const onProgress = (progress: Progress) => setRun((r) => (r.state === 'running' && r.ctrl === ctrl ? { ...r, progress } : r));
      let made: (before: Chart) => { chart: Chart; extra: Partial<Extract<AskRun, { state: 'done' }>> };
      let tokens: { inputTokens: number; outputTokens: number };
      if (what === 'notes') {
        const result = await client.extractChart(src!.text, {
          apiKey: o.apiKey,
          signal: ctrl.signal,
          // The chart's own terms and lines: the answer reuses the terms and keeps what the chart shows.
          terms: termList(o.chart).map(({ text: t, meaning, other }) => ({ text: t, meaning, other })),
          current: src!.current,
          onProgress,
        });
        tokens = result;
        made = (before) => ({ chart: applyPrepared(before, result), extra: { result } });
      } else {
        onProgress({ phase: 'writing', connections: 0 });
        const answer = await client.changeChart(o.chart, text, { apiKey: o.apiKey, signal: ctrl.signal });
        tokens = answer;
        made = (before) => {
          const res = applyChanges(before, answer.changes);
          return { chart: res.chart, extra: { summary: answer.summary, skipped: res.skipped } };
        };
      }
      // Stopped meanwhile (another chart was started or opened): the answer is for a chart that is gone.
      if (ctrl.signal.aborted) return setRun({ state: 'idle' });
      const before = latest.current.chart;
      const out = made(before);
      // Finished as the history finishes a change, so the chart shown is this very chart and its Undo stays offered.
      const after = out.chart === before ? before : capitalizeChart(out.chart, true, undefined, latest.current.style);
      if (after !== before) latest.current.apply(() => after);
      latest.current.onMade?.(after);
      setRun({
        state: 'done',
        what,
        from,
        started,
        seconds: (Date.now() - started) / 1000,
        before,
        after,
        marks: diffMarks(before, after),
        describe: describeMarks(before, after),
        inputTokens: tokens.inputTokens,
        outputTokens: tokens.outputTokens,
        ...out.extra,
      });
    } catch (e) {
      const err = e as Error & { code?: AIErrorCode };
      const code: AIErrorCode = err.code ?? 'other';
      setRun(code === 'aborted' ? { state: 'idle' } : { state: 'failed', what, message: err.message || String(e), code, text });
    } finally {
      running.current = null;
    }
  }, []);

  const askNotes = useCallback(() => void go('notes', ''), [go]);
  const askChange = useCallback((text: string) => void go('change', text), [go]);
  const stop = useCallback(() => running.current?.abort(), []);
  const dismiss = useCallback(() => setRun((r) => (r.state === 'running' ? r : { state: 'idle' })), []);
  return { run, askNotes, askChange, stop, keep: dismiss, dismiss };
}
