import { useCallback, useSyncExternalStore } from 'react';

/**
 * What the writing check was told to ignore. Kept on this device (not in the
 * chart), like words added to a dictionary.
 */
const KEY = 'chartdesign.writing.ignore';
const listeners = new Set<() => void>();
let cache: ReadonlySet<string> | null = null;

function read(): ReadonlySet<string> {
  if (cache) return cache;
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    cache = new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    cache = new Set();
  }
  return cache;
}

function write(next: ReadonlySet<string>) {
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify([...next]));
  } catch {
    /* storage full or off: kept for this visit only */
  }
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useWritingIgnore() {
  const ignored = useSyncExternalStore(subscribe, read, read);
  const ignore = useCallback((key: string) => write(new Set([...read(), key])), []);
  const clear = useCallback(() => write(new Set()), []);
  return { ignored, ignore, clear };
}
