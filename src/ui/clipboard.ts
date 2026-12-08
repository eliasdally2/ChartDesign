import { mermaidFromMarkdown } from '../export/markdown';
import { hasFlowchartHeader } from '../mermaid/mermaid';

/** What is on the clipboard, as far as ChartDesign can use it. */
export type ClipContent =
  | { kind: 'picture'; blob: Blob }
  | { kind: 'mermaid'; code: string }
  | { kind: 'notes'; text: string }
  | { kind: 'empty' }
  | { kind: 'blocked' };

export type ClipboardItemLike = { types: readonly string[]; getType: (type: string) => Promise<Blob> };

/** The part of navigator.clipboard that is used; either method may be missing. */
export type ClipSource = { read?: () => Promise<ClipboardItemLike[]>; readText?: () => Promise<string> };

/** The flowchart in the text: the text itself, or the Mermaid block (or ChartDesign source tag) of a Markdown file. */
export function clipMermaid(text: string): string | null {
  if (hasFlowchartHeader(text)) return text;
  const found = mermaidFromMarkdown(text);
  return found !== null && hasFlowchartHeader(found) ? found : null;
}

function classify(text: string): ClipContent {
  const trimmed = text.trim();
  if (!trimmed) return { kind: 'empty' };
  const code = clipMermaid(text);
  return code !== null ? { kind: 'mermaid', code } : { kind: 'notes', text: trimmed };
}

/**
 * Says what is on the clipboard. The read is started first thing, before any
 * await: iPad Safari only allows it inside the user's tap.
 */
export function readClipboard(clip: ClipSource | undefined): Promise<ClipContent> {
  let started: Promise<ClipboardItemLike[] | string>;
  try {
    if (clip?.read) started = clip.read();
    else if (clip?.readText) started = clip.readText();
    else return Promise.resolve({ kind: 'blocked' });
  } catch {
    return Promise.resolve({ kind: 'blocked' });
  }
  return finish(started);
}

async function finish(started: Promise<ClipboardItemLike[] | string>): Promise<ClipContent> {
  try {
    const got = await started;
    if (typeof got === 'string') return classify(got);
    for (const it of got) {
      const type = it.types.find((t) => t.startsWith('image/'));
      if (type) return { kind: 'picture', blob: await it.getType(type) };
    }
    for (const it of got) {
      if (it.types.includes('text/plain')) return classify(await (await it.getType('text/plain')).text());
    }
    return { kind: 'empty' };
  } catch {
    return { kind: 'blocked' };
  }
}
