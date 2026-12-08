import { useSyncExternalStore } from 'react';
import type { CaseStyle } from '../model/capitals';

/**
 * A text value kept in this browser's storage, shared by every component
 * that reads it and updated when another tab changes it.
 */
const listeners = new Map<string, Set<() => void>>();

function read(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

export function writeStored(key: string, value: string) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    memory.delete(key);
  } catch {
    /* storage full or unavailable: the value lasts until the page closes */
    memory.set(key, value);
  }
  listeners.get(key)?.forEach((l) => l());
}

/** Values that could not be stored (private browsing with storage off). */
const memory = new Map<string, string>();

/** One subscribe function per key, so React keeps its subscription between renders. */
const subscribers = new Map<string, (l: () => void) => () => void>();

function subscribeTo(key: string) {
  let sub = subscribers.get(key);
  if (!sub) {
    sub = (l: () => void) => {
      let set = listeners.get(key);
      if (!set) listeners.set(key, (set = new Set()));
      set.add(l);
      const onStorage = (e: StorageEvent) => e.key === key && l();
      window.addEventListener('storage', onStorage);
      return () => {
        set!.delete(l);
        window.removeEventListener('storage', onStorage);
      };
    };
    subscribers.set(key, sub);
  }
  return sub;
}

export function useStored(key: string): [string, (v: string) => void] {
  const value = useSyncExternalStore(subscribeTo(key), () => memory.get(key) ?? read(key));
  return [value, (v: string) => writeStored(key, v)];
}

/** The user's OpenAI API key, kept in this browser only. */
export const API_KEY_STORE = 'chartdesign.openai.key';
/** Keys saved by earlier versions (an Anthropic key), removed on first use. */
export const OLD_KEY_STORES = ['chartdesign.ai.key'];
/** The tab open on the left. */
export const TAB_STORE = 'chartdesign.tab';
/** "off" when notation typed by hand is not sent for a formatting check. */
export const FORMAT_CHECK_STORE = 'chartdesign.ai.format';
/** "off" when a chart without a name is not named by the AI. */
export const NAME_STORE = 'chartdesign.ai.name';
/** How chart texts are capitalized, for every chart: "sentence" for sentence case, nothing for Title Case. */
export const CASE_STORE = 'chartdesign.case';

/** The capital letters chosen for every chart on this device: Title Case unless sentence case was chosen. */
export function useCaseStyle(): [CaseStyle, (s: CaseStyle) => void] {
  const [v, set] = useStored(CASE_STORE);
  return [v === 'sentence' ? 'sentence' : 'title', (s) => set(s === 'sentence' ? 'sentence' : '')];
}
