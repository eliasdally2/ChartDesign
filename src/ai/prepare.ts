/**
 * Prepare: the AI reads the chart's notes (or, when there are none, the list
 * itself) and sets the chart up from them: the list, the chart's name and its
 * terms. This file holds the two steps around the requests: what is sent, and
 * what the answer leaves in the chart.
 */
import { chartToNL } from '../model/nl';
import type { Chart } from '../model/types';
import { applyExtraction, isBlankChart, type ExtractedTerm, type Extraction } from './extraction';

export interface PrepareSource {
  /** Where the text comes from: the notes box, or the list written as lines. */
  from: 'notes' | 'list';
  text: string;
}

/** The text Prepare reads, or null when the chart has neither notes nor a list. */
export function prepareSource(chart: Chart): PrepareSource | null {
  const notes = chart.notes?.trim();
  if (notes) return { from: 'notes', text: notes };
  if (isBlankChart(chart) || chart.rows.every((r) => r.boxes.every((b) => !b.text.trim()))) return null;
  return { from: 'list', text: chartToNL(chart).nl.text };
}

/**
 * The chart set up from the answer: its list and name are the answer's, and
 * its terms are the answer's alone (the old terms and the typed list of terms
 * go). The notes, the settings and the categories stay.
 */
export function applyPrepared(chart: Chart, answer: { extraction: Extraction; terms: ExtractedTerm[] }): Chart {
  const { terms: _terms, textList: _list, nl: _nl, ...rest } = chart;
  return applyExtraction(rest, answer.extraction, 'replace', answer.terms).chart;
}
