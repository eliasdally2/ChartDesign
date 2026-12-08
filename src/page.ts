/**
 * The app as a page inside Claude (built with `vite build --mode page`). Such a
 * page may not reach OpenAI or start a download by itself: there the AI runs on
 * the viewer's own Claude account, and files are saved through Claude's prompt.
 */
export function inPage(): boolean {
  return import.meta.env.MODE === 'page';
}

/** Stands in for the OpenAI key in the page, where Claude needs none: the app's "has a key" checks pass. */
export const PAGE_KEY = 'claude';

interface Host {
  use?: (name: string) => Promise<unknown>;
}

/** One of the Claude page's capabilities, or null where there is none to use. */
export async function capability<T>(name: string): Promise<T | null> {
  const host = (globalThis as { claude?: Host }).claude;
  if (typeof host?.use !== 'function') return null;
  try {
    return ((await host.use(name)) ?? null) as T | null;
  } catch {
    return null;
  }
}
