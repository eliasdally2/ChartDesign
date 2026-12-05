/** Text measuring and wrapping. The layout never touches the DOM directly. */

export interface FontSpec {
  size: number;
  bold: boolean;
  italic: boolean;
}

/** Returns the advance width in px of `text` set in `font`. */
export type Measure = (text: string, font: FontSpec) => number;

/** The one font family used everywhere (Arial-metric compatible). */
export const FONT_FAMILY = 'Liberation Sans';
export const FONT_STACK = "'Liberation Sans', Arial, Helvetica, sans-serif";
/** Liberation Sans vertical metrics, in em. */
export const FONT_ASCENT = 0.905;
export const FONT_DESCENT = 0.212;
export const LINE_HEIGHT = 1.25;

/** Canvas font string; falls back exactly like the drawing does (Arial has the same metrics). */
export function cssFont(font: FontSpec): string {
  return `${font.italic ? 'italic ' : ''}${font.bold ? 'bold ' : ''}${font.size}px ${FONT_STACK}`;
}

/** Measures with a canvas, caching results. Browser only. */
export function createCanvasMeasure(): Measure {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const cache = new Map<string, number>();
  return (text, font) => {
    const f = cssFont(font);
    const key = `${f}|${text}`;
    let w = cache.get(key);
    if (w === undefined) {
      ctx.font = f;
      w = ctx.measureText(text).width;
      cache.set(key, w);
    }
    return w;
  };
}

/** Rough measure for tests and non-browser use: average glyph width ≈ 0.55em. */
export const approxMeasure: Measure = (text, font) =>
  [...text].length * font.size * (font.bold ? 0.6 : 0.55);

/** Distance from the top of a line box to its baseline. */
export function baselineOffset(fontSize: number): number {
  const lh = fontSize * LINE_HEIGHT;
  return (lh - (FONT_ASCENT + FONT_DESCENT) * fontSize) / 2 + FONT_ASCENT * fontSize;
}

/**
 * Greedy word wrap. Hard line breaks in the text are kept. A single word
 * wider than `maxWidth` is broken between characters.
 */
export function wrapText(text: string, maxWidth: number, font: FontSpec, measure: Measure): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (!line || measure(candidate, font) <= maxWidth) {
        line = candidate;
      } else {
        out.push(line);
        line = word;
      }
      // Break a word that is too long on its own.
      while (measure(line, font) > maxWidth && [...line].length > 1) {
        const chars = [...line];
        let cut = chars.length - 1;
        while (cut > 1 && measure(chars.slice(0, cut).join(''), font) > maxWidth) cut--;
        out.push(chars.slice(0, cut).join(''));
        line = chars.slice(cut).join('');
      }
    }
    out.push(line);
  }
  // Drop trailing empty lines (a stray Enter at the end of the text).
  while (out.length > 1 && out[out.length - 1] === '') out.pop();
  return out;
}

export function linesWidth(lines: string[], font: FontSpec, measure: Measure): number {
  let w = 0;
  for (const l of lines) w = Math.max(w, measure(l, font));
  return w;
}

/**
 * The narrowest width that still wraps `text` into as few lines as `maxWidth`
 * allows. This evens out line lengths (no long first line with one word
 * dangling below), the way a word processor's autofit looks.
 */
export function balancedWidth(text: string, maxWidth: number, font: FontSpec, measure: Measure): number {
  const target = wrapText(text, maxWidth, font, measure).length;
  let words = 0;
  for (const w of text.split(/\s+/)) if (w) words = Math.max(words, measure(w, font));
  let lo = Math.min(words, maxWidth);
  let hi = maxWidth;
  if (wrapText(text, lo, font, measure).length <= target) hi = lo;
  for (let i = 0; i < 18 && hi - lo > 0.5; i++) {
    const mid = (lo + hi) / 2;
    if (wrapText(text, mid, font, measure).length <= target) hi = mid;
    else lo = mid;
  }
  return linesWidth(wrapText(text, hi, font, measure), font, measure);
}
