import { mermaidFromMarkdown } from '../export/markdown';

/** What is on the clipboard, as far as ChartDesign can use it. */
export type ClipContent =
  | { kind: 'picture'; blob: Blob }
  | { kind: 'mermaid'; code: string }
  | { kind: 'notes'; text: string }
  | { kind: 'empty' }
  | { kind: 'unusable' }
  | { kind: 'blocked' };

export type ClipboardItemLike = { types: readonly string[]; getType: (type: string) => Promise<Blob> };

/** The part of navigator.clipboard that is used; either method may be missing. */
export type ClipSource = { read?: () => Promise<ClipboardItemLike[]>; readText?: () => Promise<string> };

/** Mermaid code: after blank lines, %% lines and front matter, a flowchart or graph header (keyword in lower case). */
function isMermaidCode(text: string): boolean {
  const lines = text.split(/\r?\n/);
  let i = 0;
  const skipBlank = () => {
    while (i < lines.length && (!lines[i].trim() || lines[i].trim().startsWith('%%'))) i++;
  };
  skipBlank();
  if (lines[i]?.trim() === '---') {
    i++;
    while (i < lines.length && lines[i].trim() !== '---') i++;
    i++;
    skipBlank();
  }
  return i < lines.length && /^(flowchart|graph)(\s+(TB|TD|BT|RL|LR))?\s*(;.*)?$/.test(lines[i].trim());
}

/** The flowchart in the text: the text itself, or the Mermaid block (or ChartDesign source tag) of a Markdown file. */
export function clipMermaid(text: string): string | null {
  if (isMermaidCode(text)) return text;
  let found: string | null = null;
  try {
    found = mermaidFromMarkdown(text);
  } catch {
    // A source tag that is cut off: it is notes.
  }
  return found !== null && isMermaidCode(found) ? found : null;
}

function classify(text: string): ClipContent {
  const trimmed = text.trim();
  if (!trimmed) return { kind: 'empty' };
  // An address alone (a copied photo's link) is nothing to chart.
  if (/^[a-z][a-z0-9+.-]*:\/\/\S*$/i.test(trimmed)) return { kind: 'unusable' };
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
  // Only the reading is guarded; a refused or failed read is blocked, but classifying the text is not the clipboard's fault.
  let text: string;
  try {
    const got = await started;
    if (typeof got === 'string') text = got;
    else {
      for (const it of got) {
        const type = it.types.find((t) => t.startsWith('image/'));
        if (type) return { kind: 'picture', blob: await it.getType(type) };
      }
      const plain = got.find((it) => it.types.includes('text/plain'));
      if (!plain) return got.length ? { kind: 'unusable' } : { kind: 'empty' };
      text = await (await plain.getType('text/plain')).text();
    }
  } catch {
    return { kind: 'blocked' };
  }
  return classify(text);
}
