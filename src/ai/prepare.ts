/**
 * Prepare: the AI reads the chart's notes (or, when there are none, the list
 * itself) and makes the whole chart again from the chart and the notes; boxes
 * may move. This file holds the two steps around the requests: what is sent,
 * and what the answer leaves in the chart.
 */
import { chartTexts, keepAsTerms } from '../model/kept';
import { chartToNL } from '../model/nl';
import { emptyChart } from '../model/ops';
import type { Chart } from '../model/types';
import { applyExtraction, isBlankChart, type ExtractedTerm, type Extraction } from './extraction';

export interface PrepareSource {
  /** Where the text comes from: the notes box, or the list written as lines. */
  from: 'notes' | 'list';
  text: string;
  /** With notes on a chart that has boxes: the chart as its lines, which the answer keeps and adds to. */
  current?: string;
}

/** The text Prepare reads, or null when the chart has neither notes nor a list. */
export function prepareSource(chart: Chart): PrepareSource | null {
  const notes = chart.notes?.trim();
  const empty = isBlankChart(chart) || chart.rows.every((r) => r.boxes.every((b) => !b.text.trim()));
  if (notes) return empty ? { from: 'notes', text: notes } : { from: 'notes', text: notes, current: chartToNL(chart).nl.text };
  if (empty) return null;
  return { from: 'list', text: chartToNL(chart).nl.text };
}

/**
 * The chart made again from the answer: its boxes and arrows are the
 * answer's, and a box with the same text as before keeps its look and
 * category. The terms stay (the typed list, the meanings, the texts kept as
 * typed), the answer's meanings filling in where the chart has none; so do
 * the notes, the settings, the categories, and a name the chart already has.
 */
export function applyPrepared(chart: Chart, answer: { extraction: Extraction; terms: ExtractedTerm[] }): Chart {
  const { nl: _nl, ...rest } = chart;
  const made = keepAsTerms(applyExtraction(rest, answer.extraction, 'replace', answer.terms).chart, chartTexts(chart));
  const named = !isBlankChart(chart) && chart.name.trim() && chart.name !== emptyChart().name;
  return named ? { ...made, name: chart.name } : made;
}
