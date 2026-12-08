/**
 * Saving a file in the page built for Claude: such a page may not start a
 * download itself, so the file goes to Claude's own save prompt, which saves
 * only kinds of file it knows.
 */

/** The page's `downloads` capability. */
export interface Downloads {
  save(req: { filename: string; data: Blob }): Promise<{ status: string }>;
}

/** Kinds of file Claude's save prompt takes. */
const SAVES = new Set(['md', 'svg', 'png', 'pdf', 'json', 'txt']);

/** The name to save under: a kind of file Claude does not take (Mermaid's .mmd) is saved as text. */
export function pageFileName(name: string): string {
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
  return SAVES.has(ext) ? name : `${name}.txt`;
}

/** Offers the file to save; the user may say no, which is no error. */
export async function saveInPage(downloads: Downloads | null, blob: Blob, filename: string): Promise<void> {
  if (!downloads) throw new Error('Saving files is not available in this view. Open the page in Claude in a browser to save.');
  try {
    await downloads.save({ filename: pageFileName(filename), data: blob });
  } catch (e) {
    const code = (e as { code?: string } | null)?.code;
    if (code === 'declined') return;
    if (code === 'host_unavailable') throw new Error('This app cannot save files. Open the page in Claude in a browser to save it.');
    if (code === 'rate_limited') throw new Error('A save is already waiting for an answer. Try again in a moment.');
    throw new Error('Saving files is not available in this view. Open the page in Claude in a browser to save.');
  }
}
