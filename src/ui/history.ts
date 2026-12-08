import { useCallback, useReducer, useState } from 'react';
import type { Chart } from '../model/types';

export interface HistoryState {
  past: Chart[];
  present: Chart;
  future: Chart[];
  lastKey?: string;
  lastTime: number;
}

export type HistoryAction =
  | { type: 'apply'; fn: (c: Chart) => Chart; key?: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'reset'; chart: Chart; fresh?: boolean };

const LIMIT = 200;
const COALESCE_MS = 1200;

/** Puts the last touches on a changed chart; `finished` is false while a field is being typed in. */
export type Finish = (chart: Chart, finished: boolean, before?: Chart) => Chart;

/**
 * The history's steps. Every change goes through `finish`: a change with a
 * key (typing into a field) as unfinished, any other as finished.
 */
export const historyReducer = (finish: Finish) => (s: HistoryState, a: HistoryAction): HistoryState => {
  switch (a.type) {
    case 'apply': {
      const next = finish(a.fn(s.present), !a.key, s.present);
      if (next === s.present) return s;
      const now = Date.now();
      // Typing into the same field within a moment is one undo step.
      if (a.key && a.key === s.lastKey && now - s.lastTime < COALESCE_MS) {
        return { ...s, present: next, future: [], lastTime: now };
      }
      return { past: [...s.past, s.present].slice(-LIMIT), present: next, future: [], lastKey: a.key, lastTime: now };
    }
    case 'undo': {
      if (!s.past.length) return s;
      return {
        past: s.past.slice(0, -1),
        present: s.past[s.past.length - 1],
        future: [s.present, ...s.future],
        lastTime: 0,
      };
    }
    case 'redo': {
      if (!s.future.length) return s;
      return { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1), lastTime: 0 };
    }
    case 'reset':
      // A first chart has nothing before it to go back to.
      return { past: a.fresh ? [] : [...s.past, s.present].slice(-LIMIT), present: finish(a.chart, true), future: [], lastTime: 0 };
  }
};

const asIs: Finish = (c) => c;

export type Apply = (fn: (c: Chart) => Chart, key?: string) => void;

export function useChartHistory(initial: () => Chart, finish: Finish = asIs) {
  const [reducer] = useState(() => historyReducer(finish));
  const [state, dispatch] = useReducer(reducer, undefined, (): HistoryState => ({
    past: [],
    present: finish(initial(), true),
    future: [],
    lastTime: 0,
  }));
  const apply: Apply = useCallback((fn, key) => dispatch({ type: 'apply', fn, key }), []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  /** Puts a chart in place; Undo brings the one before back, unless `fresh` (the first chart, nothing before it). */
  const reset = useCallback((chart: Chart, fresh = false) => dispatch({ type: 'reset', chart, fresh }), []);
  return {
    chart: state.present,
    apply,
    undo,
    redo,
    reset,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}
