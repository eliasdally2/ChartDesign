/**
 * Chart data model.
 *
 * A chart is a stack of rows. Each row holds one or more boxes (left to right).
 * Arrows only ever run from a box in row N to a box in row N + 1, so the
 * structure is always top-down. Placement is never stored: the layout engine
 * derives every coordinate from this model.
 */

export type ArrowKind = 'default' | 'positive' | 'negative';
export type BoxShape = 'rect' | 'rounded';

export interface BoxStyle {
  fontSize: number;
  bold: boolean;
  italic: boolean;
  textColor: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  shape: BoxShape;
}

export interface Box {
  id: string;
  text: string;
  /** Per-box overrides on top of the chart's default box style. */
  style: Partial<BoxStyle>;
}

export interface Row {
  id: string;
  boxes: Box[];
}

export interface Arrow {
  id: string;
  from: string;
  to: string;
  kind: ArrowKind;
  label: string;
}

export interface ChartSettings {
  /** Default look for every box; boxes may override parts of it. */
  boxStyle: BoxStyle;
  /** Font size of arrow labels. */
  labelFontSize: number;
  /** Text in a box wraps once it would be wider than this (px, text only). */
  maxTextWidth: number;
  /** Arrow labels wrap once they would be wider than this (px). */
  maxLabelWidth: number;
}

export interface Chart {
  version: 1;
  name: string;
  rows: Row[];
  arrows: Arrow[];
  settings: ChartSettings;
  /** Texts the user keeps ready to pick for boxes and labels, one per line. */
  textList?: string;
}

export const ARROW_COLORS: Record<ArrowKind, string> = {
  default: '#111111',
  positive: '#1a7f37',
  negative: '#d1242f',
};

export const ARROW_KIND_LABELS: Record<ArrowKind, string> = {
  default: 'Black',
  positive: '⊕ Green',
  negative: '⊖ Red',
};

export const DEFAULT_BOX_STYLE: BoxStyle = {
  fontSize: 14,
  bold: false,
  italic: false,
  textColor: '#111111',
  fill: '#ffffff',
  stroke: '#111111',
  strokeWidth: 1.5,
  shape: 'rounded',
};

export const DEFAULT_SETTINGS: ChartSettings = {
  boxStyle: DEFAULT_BOX_STYLE,
  labelFontSize: 12,
  maxTextWidth: 190,
  maxLabelWidth: 150,
};

export function resolveBoxStyle(box: Box, settings: ChartSettings): BoxStyle {
  return { ...settings.boxStyle, ...box.style };
}
