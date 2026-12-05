import type { Chart } from './types';

/** Same text, ignoring line breaks and runs of spaces. */
export const sameText = (t: string) => t.replace(/\s+/g, ' ').trim();

/**
 * The items of a chart's text list: one per line, blank lines skipped,
 * duplicates dropped, and a leading bullet or number ("- ", "• ", "1. ")
 * left out, so a list pasted from notes works as it is.
 */
export function parseTextList(raw: string | undefined): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const line of (raw ?? '').split(/\r?\n/)) {
    const t = sameText(line.replace(/^\s*(?:[-*+•▪◦‣·–—]|\d{1,3}[.)])\s+/, ''));
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

/** Every box text and arrow label already in the chart. */
export function usedTexts(chart: Chart): Set<string> {
  const used = new Set<string>();
  for (const row of chart.rows) {
    for (const b of row.boxes) {
      used.add(sameText(b.text));
      if (b.join?.label.trim()) used.add(sameText(b.join.label));
    }
  }
  for (const a of chart.arrows) if (a.label.trim()) used.add(sameText(a.label));
  for (const s of chart.sideBoxes ?? []) used.add(sameText(s.text));
  return used;
}
