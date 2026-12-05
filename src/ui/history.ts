import { useCallback, useReducer } from 'react';
import type { Chart } from '../model/types';

interface State {
  past: Chart[];
  present: Chart;
  future: Chart[];
  lastKey?: string;
  lastTime: number;
}

type Action =
  | { type: 'apply'; fn: (c: Chart) => Chart; key?: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'reset'; chart: Chart };

const LIMIT = 200;
const COALESCE_MS = 1200;

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'apply': {
      const next = a.fn(s.present);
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
      return { past: [...s.past, s.present].slice(-LIMIT), present: a.chart, future: [], lastTime: 0 };
  }
}

export type Apply = (fn: (c: Chart) => Chart, key?: string) => void;

export function useChartHistory(initial: () => Chart) {
  const [state, dispatch] = useReducer(reducer, undefined, () => ({
    past: [],
    present: initial(),
    future: [],
    lastTime: 0,
  }));
  const apply: Apply = useCallback((fn, key) => dispatch({ type: 'apply', fn, key }), []);
  const undo = useCallback(() => dispatch({ type: 'undo' }), []);
  const redo = useCallback(() => dispatch({ type: 'redo' }), []);
  const reset = useCallback((chart: Chart) => dispatch({ type: 'reset', chart }), []);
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
