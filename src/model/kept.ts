/**
 * Texts the user deleted stay in the chart as terms (in the text list), so
 * they are still offered while typing, until a new chart is made or they are
 * deleted in Terms. Changing a text keeps nothing: only removals keep.
 */
import { boxKey } from './nl';
import { LIST_LINE, sameText } from './textList';
import type { Chart } from './types';

/** Every text the chart uses, in reading order: boxes row by row, then labels, then label boxes. */
export function chartTexts(chart: Chart): string[] {
  const out: string[] = [];
  for (const r of chart.rows) for (const b of r.boxes) out.push(b.text);
  for (const r of chart.rows) for (const b of r.boxes) if (b.join) out.push(b.join.label);
  for (const a of chart.arrows) if (!a.hidden) out.push(a.label);
  for (const s of chart.sideBoxes ?? []) out.push(s.text);
  return out.map(sameText).filter(Boolean);
}

/**
 * The chart with each of `texts` it does not have yet (as a box, label, label
 * box, text-list item or term with a meaning) added to its text list, one a line.
 */
export function keepAsTerms(chart: Chart, texts: string[]): Chart {
  const have = new Set([
    ...chartTexts(chart),
    ...(chart.textList ?? '').split(/\r?\n/).map((line) => LIST_LINE.exec(line)![2]),
    ...Object.keys(chart.terms ?? {}),
  ].map(boxKey));
  const add: string[] = [];
  for (const raw of texts) {
    const text = sameText(raw);
    const key = boxKey(text);
    if (!text || !key || have.has(key)) continue;
    have.add(key);
    add.push(text);
  }
  if (!add.length) return chart;
  const list = chart.textList ?? '';
  return { ...chart, textList: list && !list.endsWith('\n') ? `${list}\n${add.join('\n')}` : list + add.join('\n') };
}

/** `after`, a removal's result, keeping the texts of `before` it no longer has. */
export const keepRemoved = (before: Chart, after: Chart): Chart => keepAsTerms(after, chartTexts(before));
