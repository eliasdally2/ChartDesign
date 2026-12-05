/**
 * Chart data model.
 *
 * A chart is a stack of rows. Each row holds one or more boxes (left to right).
 * An arrow joins a higher box to a lower one and points down, or up when
 * marked so. Between neighbouring rows it runs straight between them; when it
 * skips rows it is drawn around the outside of the chart (pointing up, that is
 * a feedback loop). A "label box" points at an arrow's label from the side.
 * Where several arrows into one box run together, that joined line can have a
 * label of its own. Placement is never stored: the layout engine derives every
 * coordinate from this model.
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
  /**
   * Label of the joined line: the stretch where two or more arrows pointing at
   * this box run together. Kept only while arrows really join there.
   */
  join?: JoinLabel;
}

export interface JoinLabel {
  label: string;
  /** Type of the joined stretch; a green or red one also colours it. */
  kind: ArrowKind;
}

export interface Row {
  id: string;
  boxes: Box[];
}

export interface Arrow {
  id: string;
  /** The higher of the two boxes (where a downward arrow starts). */
  from: string;
  /** The lower of the two boxes (where a downward arrow ends). */
  to: string;
  kind: ArrowKind;
  label: string;
  /** The arrow points up, from `to` to `from`. */
  up?: boolean;
}

/** A box beside an arrow's label, with a short arrow pointing at the label. */
export interface SideBox extends Box {
  /** The arrow whose label it points at. */
  arrowId: string;
  /** Type (colour) of its short arrow. */
  kind: ArrowKind;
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

/** The chart as plain lines (the Natural language tab), with what was set by hand. */
export interface NaturalText {
  text: string;
  /** Rows set by hand, by box (lower-case text), counted from 0. */
  rows?: Record<string, number>;
  /** Directions set by hand, by connection ("tail → head", lower-case). */
  dirs?: Record<string, 'down' | 'up'>;
  /** What the lines described when the chart was last built from them. */
  sig: string;
}

export interface Chart {
  version: 1;
  name: string;
  rows: Row[];
  arrows: Arrow[];
  settings: ChartSettings;
  /** Texts the user keeps ready to pick for boxes and labels, one per line. */
  textList?: string;
  /** Boxes pointing at arrow labels (at most one per arrow). */
  sideBoxes?: SideBox[];
  /** The lines of the Natural language tab, once used. */
  nl?: NaturalText;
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
