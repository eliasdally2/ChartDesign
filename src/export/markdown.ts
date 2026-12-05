/** Markdown export and import. Pure string work: no DOM needed. */

export type MarkdownMode = 'image' | 'inline-svg' | 'mermaid';

const SOURCE_TAG = 'chartdesign-source:v1:';

export function utf8ToBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToUtf8(b64: string): string {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * Builds the .md file.
 *  - image:      the exact drawing as an embedded SVG image (works in most apps)
 *  - inline-svg: the exact drawing as SVG markup (for apps that allow HTML)
 *  - mermaid:    a ```mermaid block only; the reading app draws it with its own layout
 * The first two keep the Mermaid source in a hidden comment so the file can be
 * reopened and edited here.
 */
export function buildMarkdown(opts: { name: string; mermaid: string; svg?: string; mode: MarkdownMode }): string {
  const { name, mermaid, svg, mode } = opts;
  if (mode === 'mermaid') return '```mermaid\n' + mermaid.trimEnd() + '\n```\n';
  if (!svg) throw new Error('An SVG drawing is needed for this Markdown mode.');
  const header =
    `<!-- ChartDesign flowchart. To change it, open this .md file in ChartDesign; the source is kept below. -->\n` +
    `<!-- ${SOURCE_TAG}${utf8ToBase64(mermaid)} -->\n\n`;
  if (mode === 'inline-svg') {
    // Blank lines would end the HTML block in Markdown, so strip them.
    const markup = svg.replace(/\n\s*\n/g, '\n').trim();
    return `${header}<div align="center">\n${markup}\n</div>\n`;
  }
  const alt = name.replace(/[[\]\n]/g, ' ').trim() || 'Flowchart';
  return `${header}![${alt}](data:image/svg+xml;base64,${utf8ToBase64(svg)})\n`;
}

/** Finds the chart's Mermaid source in a Markdown file (ours or any ```mermaid block). */
export function mermaidFromMarkdown(md: string): string | null {
  const tag = new RegExp(`${SOURCE_TAG}([A-Za-z0-9+/=]+)`).exec(md);
  if (tag) return base64ToUtf8(tag[1]);
  const block = /```mermaid[^\n]*\n([\s\S]*?)```/.exec(md);
  return block ? block[1] : null;
}
