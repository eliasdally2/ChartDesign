/**
 * Downloads. Every format is drawn from the same scene as the live preview.
 * SVG, PNG and Markdown carry the glyphs they use inside the file, so text
 * looks and wraps the same in any app. The PDF embeds the font and keeps
 * text as real, searchable text.
 */
import type { Layout } from '../layout/layout';
import { FONT_FAMILY, FONT_STACK } from '../layout/text';
import type { Chart } from '../model/types';
import { toMermaid } from '../mermaid/mermaid';
import { capability, inPage } from '../page';
import { buildScene, sceneToSvg } from '../render/scene';
import { buildMarkdown, type MarkdownMode } from './markdown';
import { saveInPage, type Downloads } from './pageSave';
import { subsetTtf } from './subsetFont';

type Variant = 'Regular' | 'Bold' | 'Italic' | 'BoldItalic';

const VARIANT_STYLE: Record<Variant, { weight: number; style: string; pdf: string }> = {
  Regular: { weight: 400, style: 'normal', pdf: 'normal' },
  Bold: { weight: 700, style: 'normal', pdf: 'bold' },
  Italic: { weight: 400, style: 'italic', pdf: 'italic' },
  BoldItalic: { weight: 700, style: 'italic', pdf: 'bolditalic' },
};

const fontUrl = (variant: Variant) =>
  new URL(`${import.meta.env.BASE_URL}fonts/LiberationSans-${variant}.ttf`, document.baseURI).href;

const fontCache = new Map<Variant, Promise<Uint8Array>>();

function fontBytes(variant: Variant): Promise<Uint8Array> {
  let p = fontCache.get(variant);
  if (!p) {
    p = fetch(fontUrl(variant)).then(async (res) => {
      if (!res.ok) throw new Error(`Could not load the font (${res.status})`);
      return new Uint8Array(await res.arrayBuffer());
    });
    p.catch(() => fontCache.delete(variant));
    fontCache.set(variant, p);
  }
  return p;
}

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const variantOf = (bold: boolean, italic: boolean): Variant =>
  bold && italic ? 'BoldItalic' : bold ? 'Bold' : italic ? 'Italic' : 'Regular';

/** The text drawn in each font style. */
export function textByVariant(layout: Layout): Map<Variant, string> {
  const used = new Map<Variant, string>();
  const add = (v: Variant, t: string) => used.set(v, (used.get(v) ?? '') + t);
  for (const a of [...layout.arrows, ...layout.joins]) if (a.label?.lines.length) add('Regular', a.label.lines.join(''));
  for (const it of layout.legend?.items ?? []) add('Regular', it.name);
  for (const b of layout.boxes) {
    const t = b.lines.join('');
    if (t) add(variantOf(b.style.bold, b.style.italic), t);
  }
  // The flow charts beside arrows are drawn too.
  for (const sc of layout.sideCharts) for (const [v, t] of textByVariant(sc.layout)) add(v, t);
  return used;
}

function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/**
 * Builds @font-face rules carrying only the glyphs this chart uses (a few KB),
 * under a family name unique to this text, so a chart pasted into a page can
 * never clash with the page's own fonts or with another chart.
 */
async function embeddedFonts(layout: Layout): Promise<{ css: string; family: string }> {
  const used = textByVariant(layout);
  const family = `ChartDesign-${hash([...used].map(([v, t]) => v + t).join('|'))}`;
  const rules = await Promise.all(
    [...used].map(async ([v, text]) => {
      const sub = subsetTtf(await fontBytes(v), text, { family, style: v });
      const { weight, style } = VARIANT_STYLE[v];
      return `@font-face{font-family:'${family}';font-style:${style};font-weight:${weight};src:url(data:font/ttf;base64,${toBase64(sub)}) format('truetype');}`;
    }),
  );
  return { css: rules.join(''), family: `'${family}', ${FONT_STACK}` };
}

export interface ExportOptions {
  transparent?: boolean;
}

export async function svgWithFonts(layout: Layout, chart: Chart, opts: ExportOptions = {}): Promise<string> {
  const { css, family } = await embeddedFonts(layout);
  return sceneToSvg(buildScene(layout, family), {
    css,
    title: chart.name,
    background: opts.transparent ? null : '#ffffff',
  });
}

export async function exportSvg(layout: Layout, chart: Chart, opts: ExportOptions = {}): Promise<Blob> {
  const svg = await svgWithFonts(layout, chart, opts);
  return new Blob([svg], { type: 'image/svg+xml' });
}

/** Safari (iPad included) refuses canvases larger than this many pixels. */
const MAX_CANVAS_AREA = 16_000_000;
const MAX_CANVAS_SIDE = 16_000;

export async function exportPng(layout: Layout, chart: Chart, opts: ExportOptions & { scale?: number } = {}): Promise<Blob> {
  const scale = Math.min(
    opts.scale ?? 3,
    Math.sqrt(MAX_CANVAS_AREA / (layout.width * layout.height)),
    MAX_CANVAS_SIDE / Math.max(layout.width, layout.height),
  );
  const svg = await svgWithFonts(layout, chart, opts);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'sync';
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(layout.width * scale);
    canvas.height = Math.ceil(layout.height * scale);
    const ctx = canvas.getContext('2d')!;
    if (!opts.transparent) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    // Safari can draw an SVG image before its embedded fonts are ready; a
    // second draw a moment later uses them.
    await new Promise((r) => setTimeout(r, 120));
    if (!opts.transparent) ctx.fillRect(0, 0, canvas.width, canvas.height);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportPdf(layout: Layout, chart: Chart): Promise<Blob> {
  const [{ jsPDF }] = await Promise.all([import('jspdf'), import('svg2pdf.js')]);
  const PT = 0.75; // 1 CSS px = 0.75 pt
  const w = layout.width * PT;
  const h = layout.height * PT;
  const doc = new jsPDF({ unit: 'pt', format: [w, h], orientation: w > h ? 'landscape' : 'portrait', compress: true });
  for (const v of textByVariant(layout).keys()) {
    const file = `LiberationSans-${v}.ttf`;
    doc.addFileToVFS(file, toBase64(await fontBytes(v)));
    doc.addFont(file, FONT_FAMILY, VARIANT_STYLE[v].pdf);
  }
  doc.setProperties({ title: chart.name, creator: 'ChartDesign' });
  const svg = sceneToSvg(buildScene(layout), { background: '#ffffff' });
  const el = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement as unknown as Element;
  // svg2pdf needs the element in the document to resolve styles.
  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden';
  holder.appendChild(el);
  document.body.appendChild(holder);
  try {
    await doc.svg(el, { x: 0, y: 0, width: w, height: h });
  } finally {
    holder.remove();
  }
  return doc.output('blob');
}

export async function exportMarkdown(layout: Layout, chart: Chart, mode: MarkdownMode): Promise<Blob> {
  const mermaid = toMermaid(chart);
  const svg = mode === 'mermaid' ? undefined : await svgWithFonts(layout, chart);
  const md = buildMarkdown({ name: chart.name, mermaid, svg, mode });
  return new Blob([md], { type: 'text/markdown' });
}

export function exportMermaid(chart: Chart): Blob {
  return new Blob([toMermaid(chart)], { type: 'text/plain' });
}

export function fileBaseName(chart: Chart): string {
  const base = chart.name
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '-');
  return base || 'flowchart';
}

export async function downloadBlob(blob: Blob, filename: string): Promise<void> {
  if (inPage()) return saveInPage(await capability<Downloads>('downloads'), blob, filename);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Safari on iPad asks before downloading and reads the file only after the
  // answer, so the link has to stay valid for a while.
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
}
