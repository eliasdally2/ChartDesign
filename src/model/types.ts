/**
 * Chart data model.
 *
 * A chart is a stack of rows. Each row holds one or more boxes (left to right).
 * An arrow joins a higher box to a lower one and points down, or up when
 * marked so. Between neighbouring rows it runs straight between them; when it
 * skips rows it is drawn around the outside of the chart (pointing up, that is
 * a feedback loop). A box can also sit beside another box of its row, joined
 * to it by a sideways arrow. A "label box" points at an arrow's label from the side.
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
  /**
   * Arrows pointing at this box run together into one line. Otherwise they
   * are apart: each meets the box on its own, `apart` pixels (or
   * APART_GAP.start) from the next, evenly either side of the middle. Both
   * are kept only while two or more arrows point at the box; a joined-line
   * label stays, unseen, while they are apart.
   */
  joined?: true;
  apart?: number;
  /** The category (main part of the chart) the box belongs to, by id: it takes the category's colour. */
  category?: string;
}

/** Gap in pixels between arrows kept apart into one box: the range offered, and where it starts. */
export const APART_GAP = { min: 8, max: 80, start: 24 } as const;

/** A main part of the chart, such as "Physiology": its boxes share a background colour. */
export interface Category {
  id: string;
  name: string;
  /** Background colour of its boxes. */
  color: string;
}

/** Light background colours for categories, in the order new categories take them. */
export const CATEGORY_COLORS: { name: string; color: string }[] = [
  { name: 'Blue', color: '#dbeafe' },
  { name: 'Green', color: '#dcfce7' },
  { name: 'Yellow', color: '#fef9c3' },
  { name: 'Orange', color: '#ffedd5' },
  { name: 'Red', color: '#fee2e2' },
  { name: 'Purple', color: '#ede9fe' },
  { name: 'Pink', color: '#fce7f3' },
  { name: 'Teal', color: '#ccfbf1' },
  { name: 'Grey', color: '#e5e7eb' },
];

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
  /** Dashes and thickness; a plain solid line when absent. */
  line?: LineStyle;
  /** Colour of the line, its end and its label; the type's own colour when absent. */
  color?: string;
  /** Keeps the lower box in place under the higher one, but nothing is drawn. */
  hidden?: true;
  /**
   * Both boxes are in one row: `to` sits on this side of `from`, next to it,
   * and the arrow runs sideways between them. `up` points it back at `from`.
   */
  side?: 'left' | 'right';
  /** A small flow chart of its own, drawn in a frame beside the arrow's label and pointing at it. */
  sideChart?: SideChart;
}

/**
 * A flow chart beside an arrow: its own boxes and arrows (ids of its own,
 * apart from the main chart's), and arrows from its boxes into boxes or
 * arrows of the main chart.
 */
export interface SideChart {
  rows: Row[];
  arrows: Arrow[];
  sideBoxes?: SideBox[];
  links?: SideLink[];
}

/** An arrow from a box of a flow chart beside an arrow into a box, or an arrow's line, of the main chart. */
export interface SideLink {
  id: string;
  /** Its own box the arrow starts at. */
  from: string;
  /** The main chart's box (or arrow, with `toArrow`) it points at. */
  to: string;
  toArrow?: true;
  kind: ArrowKind;
}

export type LineDash = 'dashed' | 'dotted';

export interface LineStyle {
  /** Dashed or dotted; solid when absent. */
  dash?: LineDash;
  /** Thickness in px; the normal thickness when absent. */
  width?: number;
}

/** The normal thickness of an arrow's line. */
export const LINE_WIDTH = 1.6;

export const LINE_WIDTHS: { width: number; label: string }[] = [
  { width: 1, label: 'Thin' },
  { width: LINE_WIDTH, label: 'Normal' },
  { width: 2.6, label: 'Thick' },
  { width: 3.6, label: 'Heavy' },
];

/** Ready-made arrow looks: a type plus a line style. */
export interface ArrowPreset {
  id: string;
  label: string;
  kind: ArrowKind;
  line: LineStyle;
}

export const ARROW_PRESETS: ArrowPreset[] = [
  { id: 'black', label: 'Black', kind: 'default', line: {} },
  { id: 'green', label: '⊕ Stimulates (green)', kind: 'positive', line: {} },
  { id: 'red', label: '⊖ Inhibits (red, flat end)', kind: 'negative', line: {} },
  { id: 'main', label: 'Main pathway (thick)', kind: 'default', line: { width: 2.6 } },
  { id: 'strong-pos', label: '⊕ Strong stimulation (thick)', kind: 'positive', line: { width: 2.6 } },
  { id: 'strong-neg', label: '⊖ Strong inhibition (thick)', kind: 'negative', line: { width: 2.6 } },
  { id: 'indirect', label: 'Indirect (dashed)', kind: 'default', line: { dash: 'dashed' } },
  { id: 'weak-pos', label: '⊕ Weak / indirect stimulation (dashed)', kind: 'positive', line: { dash: 'dashed' } },
  { id: 'weak-neg', label: '⊖ Weak / indirect inhibition (dashed)', kind: 'negative', line: { dash: 'dashed' } },
  { id: 'possible', label: 'Possible / proposed (dotted)', kind: 'default', line: { dash: 'dotted' } },
];

/** A line style with nothing default in it, or undefined when it is all default. */
export function cleanLine(line: LineStyle | undefined): LineStyle | undefined {
  if (!line) return undefined;
  const out: LineStyle = {};
  if (line.dash === 'dashed' || line.dash === 'dotted') out.dash = line.dash;
  if (typeof line.width === 'number' && Number.isFinite(line.width) && line.width > 0 && Math.abs(line.width - LINE_WIDTH) > 0.01) {
    out.width = Math.min(8, line.width);
  }
  return out.dash || out.width ? out : undefined;
}

export const sameLine = (p: LineStyle | undefined, q: LineStyle | undefined) =>
  (p?.dash ?? '') === (q?.dash ?? '') && Math.abs((p?.width ?? LINE_WIDTH) - (q?.width ?? LINE_WIDTH)) < 0.01;

/** The preset an arrow's look matches, if any. */
export function presetOf(kind: ArrowKind, line: LineStyle | undefined): ArrowPreset | undefined {
  return ARROW_PRESETS.find((p) => p.kind === kind && sameLine(p.line, line));
}

/**
 * A box beside an arrow's label, with a short arrow pointing at the label, or
 * at another such box of the same arrow (a chain growing outward from the label).
 */
export interface SideBox extends Box {
  /** The arrow whose label it points at. */
  arrowId: string;
  /** Type (colour) of its short arrow. */
  kind: ArrowKind;
  /** The label box (of the same arrow) it points at; absent: it points at the label. */
  target?: string;
  /**
   * Its column counted outward from the label, 1 being next to it. Absent: one
   * beyond what it points at. Never nearer than that.
   */
  level?: number;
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
  /** A new box pointing at a box already placed goes below it (the arrow points up), not above. */
  newBelow?: boolean;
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
  /** Boxes pointing at arrow labels, or at each other in chains from a label. */
  sideBoxes?: SideBox[];
  /** The lines of the Natural language tab, once used. */
  nl?: NaturalText;
  /** Main parts of the chart; each box is in at most one. */
  categories?: Category[];
  /** What terms stand for and their other names, by the term as written (matched ignoring capitals and spaces). */
  terms?: Record<string, TermInfo>;
  /** The user's notes on the chart's subject: the text Prepare reads to make the list and the terms. */
  notes?: string;
  /** Texts kept as typed, by `boxKey`: the app does not capitalize them. */
  keepCase?: string[];
}

/** What a term stands for, and other names for the same thing. */
export interface TermInfo {
  meaning?: string;
  other?: string[];
}

export const ARROW_COLORS: Record<ArrowKind, string> = {
  default: '#111111',
  positive: '#1a7f37',
  negative: '#d1242f',
};

/** Colours an arrow can be given, whatever its type. */
export const ARROW_PALETTE: { name: string; color: string }[] = [
  { name: 'Black', color: '#111111' },
  { name: 'Green', color: '#1a7f37' },
  { name: 'Red', color: '#d1242f' },
  { name: 'Blue', color: '#1f6feb' },
  { name: 'Orange', color: '#bc4c00' },
  { name: 'Purple', color: '#8250df' },
  { name: 'Grey', color: '#6e7781' },
];

/** The colour an arrow is drawn in: its own, or its type's. */
export const arrowColor = (a: Pick<Arrow, 'kind' | 'color'>): string => a.color ?? ARROW_COLORS[a.kind];

/** A colour as `#rrggbb` in lower case, or undefined when it is not one. */
export function cleanColor(c: unknown): string | undefined {
  if (typeof c !== 'string') return undefined;
  const v = c.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return undefined;
}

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

/** A box's look: the chart's default, its own changes, then its category's colour. */
export function resolveBoxStyle(box: Box, settings: ChartSettings, categories?: Category[]): BoxStyle {
  const style = { ...settings.boxStyle, ...box.style };
  const cat = box.category ? categories?.find((c) => c.id === box.category) : undefined;
  return cat ? { ...style, fill: cat.color } : style;
}
