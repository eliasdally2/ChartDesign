import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { AIErrorCode } from '../ai/client';
import { isNamable, nameAnswer } from '../ai/naming';
import type { Chart } from '../model/types';
import type { Apply } from './history';

interface Options {
  chart: Chart;
  apply: Apply;
  apiKey: string;
  /** The user has naming switched on. */
  enabled: boolean;
  /** Not now: Prepare is making the chart (and names it), or the name is being typed. */
  paused: boolean;
}

/** A moment after the last change, a chart with this many boxes of its own is named. */
const SOON = 3000;
const BOXES = 2;
/** Before a download, the name is waited for this long at most. */
const WAIT = 6000;
/** After a request fails for a passing reason, none is sent for this long. */
const BACK_OFF = 60_000;

export interface AutoName {
  /** The name was just given: the name field shows it. */
  fresh: boolean;
  /**
   * Before a download: names a chart that has boxes but no name yet, and
   * waits (a few seconds at most) for a name already being asked for.
   */
  ready: () => Promise<void>;
  /** A new chart: it may be named again. */
  reset: () => void;
}

/**
 * Names a chart after what it shows, with a small request, once it has boxes
 * of its own and still has the name every new chart starts with. A chart is
 * named once: a name typed, cleared or undone is left alone.
 */
export function useAutoName(opts: Options): AutoName {
  const latest = useRef(opts);
  latest.current = opts;
  const done = useRef(false);
  /** Counts new charts, so that an answer for the chart before is not used. */
  const gen = useRef(0);
  const asking = useRef<Promise<void> | null>(null);
  const notBefore = useRef(0);
  const stopped = useRef(false);
  const [fresh, setFresh] = useState(false);
  /** Counts answers dropped for a chart that changed meanwhile, so the chart as it is is asked about. */
  const [again, setAgain] = useState(0);

  const ask = useCallback((min: number): Promise<void> | null => {
    const o = latest.current;
    if (asking.current) return asking.current;
    if (done.current || !o.enabled || !o.apiKey || stopped.current || Date.now() < notBefore.current || !isNamable(o.chart, min)) return null;
    const mine = gen.current;
    const p = (async () => {
      try {
        const { nameChart } = await import('../ai/client');
        const { name } = await nameChart(o.chart, { apiKey: o.apiKey });
        if (mine !== gen.current) return;
        // Named meanwhile by hand or by Prepare: left alone. Changed meanwhile (an undo, a new box): asked about again later.
        const now = latest.current;
        const next = nameAnswer(name, o.chart, now.chart);
        if (next === 'ask again') return setAgain((n) => n + 1);
        done.current = true;
        if (next !== 'use') return;
        // At once, so that a download waiting for the name is named with it.
        flushSync(() => now.apply((c) => (nameAnswer(name, now.chart, c) === 'use' ? { ...c, name } : c)));
        setFresh(true);
      } catch (e) {
        const code = (e as { code?: AIErrorCode }).code;
        if (code === 'key' || code === 'credit') stopped.current = true;
        else notBefore.current = Date.now() + BACK_OFF;
      } finally {
        asking.current = null;
      }
    })();
    asking.current = p;
    return p;
  }, []);

  const { chart, enabled, paused, apiKey } = opts;
  useEffect(() => {
    if (!enabled || paused || !apiKey || done.current || !isNamable(chart, BOXES)) return;
    const t = setTimeout(() => ask(BOXES), SOON);
    return () => clearTimeout(t);
  }, [chart, enabled, paused, apiKey, ask, again]);

  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => setFresh(false), 4000);
    return () => clearTimeout(t);
  }, [fresh]);

  // A new key may work where the last one was refused.
  useEffect(() => {
    stopped.current = false;
    notBefore.current = 0;
  }, [apiKey]);

  const ready = useCallback(async () => {
    // A request already out may be for the chart as it was: then the chart as it is now is asked about.
    const end = Date.now() + WAIT;
    for (let tries = 0; tries < 2 && !latest.current.paused; tries++) {
      const p = ask(1);
      const left = end - Date.now();
      if (!p || left <= 0) return;
      await Promise.race([p, new Promise((r) => setTimeout(r, left))]);
      if (asking.current === p) return;
    }
  }, [ask]);
  const reset = useCallback(() => {
    done.current = false;
    gen.current++;
  }, []);
  return { fresh, ready, reset };
}
