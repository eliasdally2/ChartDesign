/**
 * Mermaid is the chart's file format.
 *
 * toMermaid() writes a standard `flowchart TD` that any Mermaid renderer can
 * draw, plus `%% cd:` comment lines (ignored by Mermaid) that keep the exact
 * rows, label boxes and settings so the chart reopens here exactly as it was.
 * An upward arrow is written the way it points (`lower --> upper`). A label
 * box is an ordinary node tied to its arrow's box by an invisible `~~~` link,
 * written after every real arrow so `linkStyle` numbers stay right. A hidden
 * arrow is an invisible link too, in its own place among the arrows, and
 * `%% cd:arrow` keeps what a link cannot say (an arrow's own colour, hidden,
 * and for a box beside another the side it sits on). `%% cd:beside` keeps the
 * flow charts beside arrows, which plain Mermaid does not draw.
 * `%% cd:joined` lists the boxes whose arrows in run together into one line,
 * and `%% cd:apart` the gap between arrows kept apart into a box.
 *
 * fromMermaid() reads that back, and also reads ordinary hand-written
 * flowcharts: nodes, arrows, labels, shapes, `style`, `classDef`/`class`.
 * An arrow pointing back up becomes an upward arrow (a feedback loop when it
 * skips rows).
 */
import { arrowKey, normalize } from '../model/graph';
import { currentLines, readNaturalText } from '../model/nl';
import { readKeepCase } from '../model/capitals';
import { readTerms } from '../model/terms';
import {
  APART_GAP,
  ARROW_COLORS,
  arrowColor,
  cleanColor,
  cleanLine,
  DEFAULT_SETTINGS,
  LINE_WIDTH,
  type Arrow,
  type ArrowKind,
  type Box,
  type BoxStyle,
  type Chart,
  type ChartSettings,
  type LineStyle,
  type NaturalText,
  type Row,
  type SideBox,
  type SideChart,
  type SideLink,
  type TermInfo,
} from '../model/types';

export const SYMBOL: Record<Exclude<ArrowKind, 'default'>, string> = { positive: '⊕', negative: '⊖' };

/* ---------- writing ---------- */

export function escapeMermaidText(s: string): string {
  return s
    .replace(/#/g, '#35;')
    // Only an & that would read as an entity (&amp;, &#946;); a plain "A & B" stays readable.
    .replace(/&(?=#?\w+;)/g, '#38;')
    .replace(/"/g, '#quot;')
    .replace(/</g, '#60;')
    .replace(/>/g, '#62;')
    .replace(/\|/g, '#124;')
    .replace(/\r?\n/g, '<br>');
}

function styleProps(s: Partial<BoxStyle>): string[] {
  const p: string[] = [];
  if (s.fill !== undefined) p.push(`fill:${s.fill}`);
  if (s.stroke !== undefined) p.push(`stroke:${s.stroke}`);
  if (s.strokeWidth !== undefined) p.push(`stroke-width:${s.strokeWidth}px`);
  if (s.textColor !== undefined) p.push(`color:${s.textColor}`);
  if (s.fontSize !== undefined) p.push(`font-size:${s.fontSize}px`);
  if (s.bold !== undefined) p.push(`font-weight:${s.bold ? 'bold' : 'normal'}`);
  if (s.italic !== undefined) p.push(`font-style:${s.italic ? 'italic' : 'normal'}`);
  return p;
}

const catClass = (id: string) => `cat_${id.replace(/[^\w-]/g, '_')}`;

export function arrowLabelText(a: Arrow): string {
  const label = a.label.trim();
  if (a.kind === 'default') return label;
  return label ? `${SYMBOL[a.kind]} ${label}` : SYMBOL[a.kind];
}

export function toMermaid(chart: Chart): string {
  const c = normalize(chart);
  const out: string[] = [];
  out.push('%%{init: {"flowchart": {"curve": "step"}}}%%');
  out.push('flowchart TD');
  out.push('%% Made with ChartDesign. The "%% cd:" lines keep the exact rows and settings; Mermaid ignores them.');
  const meta = {
    name: c.name,
    shape: c.settings.boxStyle.shape,
    settings: { ...c.settings, boxStyle: undefined },
    texts: c.textList?.trim() ? c.textList : undefined,
    notes: c.notes?.trim() ? c.notes : undefined,
    keep: c.keepCase?.length ? c.keepCase : undefined,
  };
  out.push(`%% cd:chart ${JSON.stringify(meta)}`);
  out.push(`%% cd:rows ${JSON.stringify(c.rows.map((r) => r.boxes.map((b) => b.id)))}`);
  const arrowById = new Map(c.arrows.map((a) => [a.id, a]));
  const sides = (c.sideBoxes ?? []).filter((s) => arrowById.has(s.arrowId));
  if (sides.length) {
    // Label box id -> its arrow (higher box, lower box), the type of its short
    // arrow, in a chain the label box it points at and its column, and 1 when
    // the arrow points up.
    const side = Object.fromEntries(
      sides.map((s) => {
        const a = arrowById.get(s.arrowId)!;
        const v: (string | number | null)[] = [a.from, a.to, s.kind];
        if (s.target || s.level !== undefined || a.up) v.push(s.target ?? null);
        if (s.level !== undefined || a.up) v.push(s.level ?? null);
        // Two boxes can have an arrow each way: 1 marks the upward one.
        if (a.up) v.push(1);
        return [s.id, v];
      }),
    );
    out.push(`%% cd:side ${JSON.stringify(side)}`);
  }
  const joined = c.rows.flatMap((r) => r.boxes).filter((b) => b.join);
  if (joined.length) {
    // Box id -> label and type of the line where arrows join into it.
    out.push(`%% cd:join ${JSON.stringify(Object.fromEntries(joined.map((b) => [b.id, [b.join!.label, b.join!.kind]])))}`);
  }
  const joinedIds = c.rows.flatMap((r) => r.boxes).filter((b) => b.joined).map((b) => b.id);
  // Boxes whose arrows in run together into one line: apart is the rule.
  if (joinedIds.length) out.push(`%% cd:joined ${JSON.stringify(joinedIds)}`);
  const apart = c.rows.flatMap((r) => r.boxes).filter((b) => b.apart !== undefined);
  if (apart.length) {
    // Box id -> gap in pixels between the arrows kept apart into it.
    out.push(`%% cd:apart ${JSON.stringify(Object.fromEntries(apart.map((b) => [b.id, b.apart])))}`);
  }
  if (c.nl?.text.trim()) {
    // The Lines tab's lines, rows and directions set by hand, as they follow the chart.
    out.push(`%% cd:nl ${JSON.stringify(currentLines(c))}`);
  }
  const allBoxes: Box[] = [...c.rows.flatMap((r) => r.boxes), ...sides];
  const cats = c.categories ?? [];
  const members = (id: string) => allBoxes.filter((b) => b.category === id).map((b) => b.id);
  if (cats.length) {
    // Categories: id, name, colour and their boxes.
    out.push(`%% cd:cat ${JSON.stringify(cats.map((k) => [k.id, k.name, k.color, members(k.id)]))}`);
  }
  if (c.terms && Object.keys(c.terms).length) {
    // What terms stand for, and their other names.
    out.push(`%% cd:terms ${JSON.stringify(c.terms)}`);
  }
  // By the arrow's place among the links: its own colour, 1 when hidden, and
  // for a sideways arrow the side its second box sits on (`back`: the link
  // is written from that box to its host). A hidden arrow is an invisible
  // link, which says nothing more, so its type, label and line are kept here
  // for the day it is drawn again.
  const extra: Record<string, { color?: string; hidden?: 1; side?: 'left' | 'right'; back?: 1; kind?: ArrowKind; label?: string; line?: LineStyle }> = {};
  c.arrows.forEach((a, i) => {
    if (!a.color && !a.hidden && !a.side) return;
    const line = a.hidden ? cleanLine(a.line) : undefined;
    extra[i] = {
      ...(a.color ? { color: a.color } : {}),
      ...(a.hidden ? { hidden: 1 as const, ...(a.kind !== 'default' ? { kind: a.kind } : {}), ...(a.label ? { label: a.label } : {}), ...(line ? { line } : {}) } : {}),
      ...(a.side ? { side: a.side, ...(a.up ? { back: 1 as const } : {}) } : {}),
    };
  });
  if (Object.keys(extra).length) out.push(`%% cd:arrow ${JSON.stringify(extra)}`);
  // By the arrow's place among the links: the flow chart beside it, as it is,
  // but with a link into an arrow naming that arrow by its place.
  const beside: Record<string, unknown> = {};
  c.arrows.forEach((a, i) => {
    if (!a.sideChart) return;
    const { links, ...rest } = a.sideChart;
    const place = (l: SideLink) => (l.toArrow ? c.arrows.findIndex((x) => x.id === l.to) : l.to);
    beside[i] = { ...rest, ...(links?.length ? { links: links.map((l) => ({ ...l, to: place(l) })) } : {}) };
  });
  if (Object.keys(beside).length) out.push(`%% cd:beside ${JSON.stringify(beside)}`);

  const shapeOf = (b: Box) => (b.style.shape ?? c.settings.boxStyle.shape) === 'rounded';
  for (const b of allBoxes) {
    const text = escapeMermaidText(b.text);
    out.push(shapeOf(b) ? `    ${b.id}("${text}")` : `    ${b.id}["${text}"]`);
  }
  c.arrows.forEach((a) => {
    const label = arrowLabelText(a);
    // Written the way the arrow points: dashed and dotted lines as Mermaid's
    // dotted link, thick ones as its thick link.
    const [tail, tip] = a.up ? [a.to, a.from] : [a.from, a.to];
    if (a.hidden) {
      out.push(`    ${tail} ~~~ ${tip}`);
      return;
    }
    const link = a.line?.dash ? '-.->' : (a.line?.width ?? LINE_WIDTH) > 2 ? '==>' : '-->';
    out.push(label ? `    ${tail} ${link}|"${escapeMermaidText(label)}"| ${tip}` : `    ${tail} ${link} ${tip}`);
  });
  for (const s of sides) out.push(`    ${s.target ?? arrowById.get(s.arrowId)!.from} ~~~ ${s.id}`);

  out.push(`    classDef default ${styleProps(c.settings.boxStyle).join(',')}`);
  for (const b of allBoxes) {
    const { shape: _shape, ...rest } = b.style;
    const props = styleProps(rest);
    if (props.length) out.push(`    style ${b.id} ${props.join(',')}`);
  }
  // Each category's colour as a class, so plain Mermaid colours the boxes too.
  for (const k of cats) {
    out.push(`    classDef ${catClass(k.id)} fill:${k.color}`);
    if (members(k.id).length) out.push(`    class ${members(k.id).join(',')} ${catClass(k.id)}`);
  }
  c.arrows.forEach((a, i) => {
    if (a.hidden) return;
    const color = arrowColor(a);
    const dash = a.line?.dash === 'dashed' ? ',stroke-dasharray:6 4' : a.line?.dash === 'dotted' ? ',stroke-dasharray:1 4' : '';
    out.push(`    linkStyle ${i} stroke:${color},color:${color},stroke-width:${a.line?.width ?? LINE_WIDTH}px${dash}`);
  });
  return out.join('\n') + '\n';
}

/* ---------- reading ---------- */

/** A `%% cd:` line ChartDesign reads: its kind, then its JSON. */
export const CD_LINE = /^\s*%%\s*cd:(chart|rows|side|join|joined|apart|nl|cat|terms|arrow|beside)\s+(.*)$/;
/** The warning for a `%% cd:` line whose JSON could not be read. */
export const UNREAD_SETTINGS = 'Some ChartDesign settings in the file could not be read and were skipped.';

export interface ImportResult {
  chart: Chart;
  warnings: string[];
}

const NAMED_ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', nbsp: ' ', apos: "'" };

/**
 * Decodes Mermaid's `#35;`/`#quot;` codes, HTML entities and `<br>`, all in a
 * single pass so decoded text is never decoded again.
 */
export function unescapeMermaidText(s: string): string {
  return s.replace(/<br\s*\/?>|&?#(\d+);|&#x([0-9a-f]+);|[#&]([a-z]+);/gi, (m, dec, hex, name) => {
    if (dec !== undefined || hex !== undefined) {
      const cp = dec !== undefined ? Number(dec) : parseInt(hex, 16);
      return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    if (name !== undefined) return NAMED_ENTITIES[name.toLowerCase()] ?? m;
    return '\n';
  });
}

/** Cuts a `%%` comment off a line, but not `%%` inside "quoted text". */
/**
 * The code's first statement says it is a flowchart (`flowchart TD`, `graph TD`).
 * Code typed in the code window changes the chart only then: other text would
 * read as boxes of its own.
 */
export function hasFlowchartHeader(text: string): boolean {
  for (const raw of text.split('\n')) {
    const line = stripComment(raw).trim();
    if (line) return /^(flowchart|graph)\b/i.test(line);
  }
  return false;
}

function stripComment(line: string): string {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === '%' && line[i + 1] === '%') return line.slice(0, i);
  }
  return line;
}

interface RawNode {
  id: string;
  text?: string;
  shape?: 'rect' | 'rounded';
  classes: string[];
  style: Partial<BoxStyle>;
  order: number;
}

interface RawEdge {
  from: string;
  to: string;
  label: string;
  /** Position among all arrows in the source (what linkStyle counts). */
  index: number;
  /** Written as a dotted (`-.->`) or thick (`==>`) link. */
  dotted?: boolean;
  thick?: boolean;
  /** An invisible link that ChartDesign wrote for a hidden arrow. */
  hidden?: boolean;
}

/** Splits on commas that are not inside parentheses (so rgb(1,2,3) survives). */
function splitProps(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.map((p) => p.trim()).filter(Boolean);
}

function parseStyleProps(s: string): Partial<BoxStyle> {
  const style: Partial<BoxStyle> = {};
  for (const prop of splitProps(s.replace(/;\s*$/, ''))) {
    const i = prop.indexOf(':');
    if (i < 0) continue;
    const key = prop.slice(0, i).trim().toLowerCase();
    const val = prop.slice(i + 1).trim();
    const num = parseFloat(val);
    switch (key) {
      case 'fill':
        style.fill = val;
        break;
      case 'stroke':
        style.stroke = val;
        break;
      case 'stroke-width':
        if (Number.isFinite(num)) style.strokeWidth = num;
        break;
      case 'color':
        style.textColor = val;
        break;
      case 'font-size':
        if (Number.isFinite(num)) style.fontSize = num;
        break;
      case 'font-weight':
        style.bold = val === 'bold' || val === 'bolder' || num >= 600;
        break;
      case 'font-style':
        style.italic = val === 'italic' || val === 'oblique';
        break;
    }
  }
  return style;
}

const isStr = (x: unknown): x is string => typeof x === 'string';
const asKind = (k: unknown): ArrowKind => (k === 'positive' || k === 'negative' ? k : 'default');

/** A box's own look as saved, with only what it can hold. */
function readStyle(v: unknown): Partial<BoxStyle> {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const out: Partial<BoxStyle> = {};
  if (typeof o.fontSize === 'number' && o.fontSize > 0) out.fontSize = o.fontSize;
  if (typeof o.strokeWidth === 'number' && o.strokeWidth >= 0) out.strokeWidth = o.strokeWidth;
  if (typeof o.bold === 'boolean') out.bold = o.bold;
  if (typeof o.italic === 'boolean') out.italic = o.italic;
  for (const k of ['textColor', 'fill', 'stroke'] as const) {
    const c = cleanColor(o[k]);
    if (c) out[k] = c;
  }
  if (o.shape === 'rect' || o.shape === 'rounded') out.shape = o.shape;
  return out;
}

/** A gap between arrows kept apart, as saved: a number within APART_GAP, or undefined. */
function readApart(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  return Math.min(APART_GAP.max, Math.max(APART_GAP.min, Math.round(v)));
}

/** A flow chart beside an arrow, as `%% cd:beside` saved it; undefined when it cannot be read. */
function readSideChart(v: unknown, arrowAt: (place: number) => string | undefined): SideChart | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  if (!Array.isArray(o.rows) || !Array.isArray(o.arrows)) return undefined;
  const box = (x: unknown): Box | undefined => {
    const b = x as Record<string, unknown> | null;
    if (!b || !isStr(b.id) || !isStr(b.text)) return undefined;
    const j = b.join as Record<string, unknown> | null | undefined;
    const join = j && typeof j === 'object' && isStr(j.label) ? { label: j.label, kind: asKind(j.kind) } : undefined;
    const apart = readApart(b.apart);
    return {
      id: b.id,
      text: b.text,
      style: readStyle(b.style),
      ...(isStr(b.category) ? { category: b.category } : {}),
      ...(join ? { join } : {}),
      ...(b.joined === true ? { joined: true as const } : {}),
      ...(apart !== undefined ? { apart } : {}),
    };
  };
  const rows: Row[] = [];
  for (const x of o.rows) {
    const r = x as Record<string, unknown> | null;
    if (!r || !isStr(r.id) || !Array.isArray(r.boxes)) return undefined;
    rows.push({ id: r.id, boxes: r.boxes.map(box).filter((b): b is Box => !!b) });
  }
  const arrows: Arrow[] = [];
  for (const x of o.arrows) {
    const a = x as Record<string, unknown> | null;
    if (!a || !isStr(a.id) || !isStr(a.from) || !isStr(a.to)) continue;
    const line = cleanLine(a.line as LineStyle | undefined);
    const color = cleanColor(a.color);
    arrows.push({
      id: a.id,
      from: a.from,
      to: a.to,
      kind: asKind(a.kind),
      label: isStr(a.label) ? a.label : '',
      ...(a.up === true ? { up: true as const } : {}),
      ...(line ? { line } : {}),
      ...(color ? { color } : {}),
      ...(a.hidden === true ? { hidden: true as const } : {}),
      ...(a.side === 'left' || a.side === 'right' ? { side: a.side } : {}),
    });
  }
  const sideBoxes: SideBox[] = [];
  for (const x of Array.isArray(o.sideBoxes) ? o.sideBoxes : []) {
    const b = box(x);
    const s = x as Record<string, unknown>;
    if (!b || !isStr(s.arrowId)) continue;
    sideBoxes.push({ ...b, arrowId: s.arrowId, kind: asKind(s.kind), ...(isStr(s.target) ? { target: s.target } : {}), ...(typeof s.level === 'number' ? { level: s.level } : {}) });
  }
  const links: SideLink[] = [];
  for (const x of Array.isArray(o.links) ? o.links : []) {
    const l = x as Record<string, unknown> | null;
    if (!l || !isStr(l.id) || !isStr(l.from)) continue;
    const to = l.toArrow === true ? (typeof l.to === 'number' ? arrowAt(l.to) : undefined) : isStr(l.to) ? l.to : undefined;
    if (!to) continue;
    links.push({ id: l.id, from: l.from, to, ...(l.toArrow === true ? { toArrow: true as const } : {}), kind: asKind(l.kind) });
  }
  return { rows, arrows, ...(sideBoxes.length ? { sideBoxes } : {}), ...(links.length ? { links } : {}) };
}

/** Splits a line into statements on `;` that sit outside quotes and brackets. */
function splitStatements(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote = false;
  let depth = 0;
  for (const ch of line) {
    if (ch === '"') quote = !quote;
    else if (!quote && '([{'.includes(ch)) depth++;
    else if (!quote && ')]}'.includes(ch)) depth = Math.max(0, depth - 1);
    if (ch === ';' && !quote && depth === 0) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

const SHAPES: [string, string, 'rect' | 'rounded'][] = [
  ['(((', ')))', 'rounded'],
  ['((', '))', 'rounded'],
  ['([', '])', 'rounded'],
  ['[[', ']]', 'rect'],
  ['[(', ')]', 'rect'],
  ['[/', '/]', 'rect'],
  ['[/', '\\]', 'rect'],
  ['[\\', '\\]', 'rect'],
  ['[\\', '/]', 'rect'],
  ['{{', '}}', 'rect'],
  ['[', ']', 'rect'],
  ['(', ')', 'rounded'],
  ['{', '}', 'rect'],
  ['>', ']', 'rect'],
];

class Cursor {
  constructor(
    public s: string,
    public i = 0,
  ) {}
  ws() {
    while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++;
  }
  done() {
    this.ws();
    return this.i >= this.s.length;
  }
  startsWith(t: string) {
    return this.s.startsWith(t, this.i);
  }
}

function parseNode(cur: Cursor): { id: string; text?: string; shape?: 'rect' | 'rounded'; cls?: string } | null {
  cur.ws();
  const m = /^[A-Za-z0-9_À-￿][\wÀ-￿.\-]*/.exec(cur.s.slice(cur.i));
  if (!m) return null;
  let id = m[0];
  // An id can't swallow the start of an arrow ("A--B", "A-->B").
  const arrowAt = id.search(/--|==|-\./);
  if (arrowAt > 0) id = id.slice(0, arrowAt);
  cur.i += id.length;
  let text: string | undefined;
  let shape: 'rect' | 'rounded' | undefined;
  for (const [open, close, sh] of SHAPES) {
    if (!cur.startsWith(open)) continue;
    const start = cur.i + open.length;
    let end: number;
    if (cur.s[start] === '"') {
      const q = cur.s.indexOf('"', start + 1);
      if (q < 0) return null;
      if (!cur.s.startsWith(close, q + 1)) continue;
      text = cur.s.slice(start + 1, q);
      end = q + 1 + close.length;
    } else {
      const c = cur.s.indexOf(close, start);
      if (c < 0) continue;
      text = cur.s.slice(start, c);
      end = c + close.length;
    }
    shape = sh;
    cur.i = end;
    break;
  }
  let cls: string | undefined;
  if (cur.startsWith(':::')) {
    const cm = /^:::([\w-]+)/.exec(cur.s.slice(cur.i));
    if (cm) {
      cls = cm[1];
      cur.i += cm[0].length;
    }
  }
  return { id, text: text === undefined ? undefined : unescapeMermaidText(text.trim()), shape, cls };
}

const LINK_RE = /^(<?)(-{2,}>|-{3,}|={2,}>|={3,}|-\.+->|-\.+-|--[xo]|==[xo]|~~~)/;
const TEXT_LINK_RE = /^(--|==|-\.)\s*([^>\-=].*?)\s*(-{2,}>|-{3,}|={2,}>|={3,}|\.+->|\.+-)/;

interface Link {
  label: string;
  invisible?: boolean;
  dotted?: boolean;
  thick?: boolean;
}

const linkKind = (token: string) => ({ dotted: token.startsWith('-.') || token.startsWith('.'), thick: token.startsWith('=') });

function parseLink(cur: Cursor): Link | null {
  cur.ws();
  const rest = cur.s.slice(cur.i);
  const edgeId = /^[\w-]+@(?=[-=.~<])/.exec(rest);
  const body = edgeId ? rest.slice(edgeId[0].length) : rest;
  const skip = edgeId ? edgeId[0].length : 0;
  let m = LINK_RE.exec(body);
  if (m) {
    cur.i += skip + m[0].length;
    cur.ws();
    let label = '';
    if (cur.startsWith('|')) {
      const end = cur.s.indexOf('|', cur.i + 1);
      if (end > 0) {
        label = cur.s.slice(cur.i + 1, end).trim();
        cur.i = end + 1;
      }
    }
    return { label: unescapeMermaidText(label.replace(/^"(.*)"$/s, '$1')), invisible: m[2] === '~~~', ...linkKind(m[2]) };
  }
  m = TEXT_LINK_RE.exec(body);
  if (m) {
    cur.i += skip + m[0].length;
    return { label: unescapeMermaidText(m[2].trim().replace(/^"(.*)"$/s, '$1')), ...linkKind(m[1]) };
  }
  return null;
}

function colourKind(color: string | undefined): ArrowKind | undefined {
  if (!color) return undefined;
  const c = color.trim().toLowerCase();
  if (c === ARROW_COLORS.positive || c === 'green' || c === '#0f0' || c === '#00ff00' || c === '#008000') return 'positive';
  if (c === ARROW_COLORS.negative || c === 'red' || c === '#f00' || c === '#ff0000') return 'negative';
  return undefined;
}

export function fromMermaid(src: string): ImportResult {
  const warnings: string[] = [];
  let text = src.replace(/\r\n?/g, '\n');
  // YAML front matter.
  text = text.replace(/^\s*---\n[\s\S]*?\n---\n/, '');

  let meta: { name?: string; shape?: BoxStyle['shape']; settings?: Partial<ChartSettings>; texts?: string; notes?: string; keep?: unknown } = {};
  let metaRows: string[][] | undefined;
  let metaSide: Record<string, [string, string, ArrowKind?, (string | null)?, (number | null)?, number?]> = {};
  let metaJoin: Record<string, [string, ArrowKind?]> = {};
  let metaApart: Record<string, unknown> = {};
  let metaJoined: unknown[] = [];
  let metaNL: NaturalText | undefined;
  let metaCat: [string, string, string, string[]][] = [];
  let metaTerms: Record<string, TermInfo> | undefined;
  let metaArrow: Record<string, { color?: unknown; hidden?: unknown; side?: unknown; back?: unknown; kind?: unknown; label?: unknown; line?: unknown }> = {};
  let metaBeside: Record<string, unknown> = {};
  for (const line of text.split('\n')) {
    const m = CD_LINE.exec(line);
    if (!m) continue;
    try {
      if (m[1] === 'chart') meta = JSON.parse(m[2]);
      else if (m[1] === 'rows') metaRows = JSON.parse(m[2]);
      else if (m[1] === 'join') metaJoin = JSON.parse(m[2]) ?? {};
      else if (m[1] === 'apart') metaApart = (JSON.parse(m[2]) as typeof metaApart) ?? {};
      else if (m[1] === 'joined') metaJoined = Array.isArray(JSON.parse(m[2])) ? JSON.parse(m[2]) : [];
      else if (m[1] === 'nl') metaNL = readNaturalText(JSON.parse(m[2]));
      else if (m[1] === 'terms') metaTerms = readTerms(JSON.parse(m[2]));
      else if (m[1] === 'arrow') metaArrow = (JSON.parse(m[2]) as typeof metaArrow) ?? {};
      else if (m[1] === 'beside') metaBeside = (JSON.parse(m[2]) as typeof metaBeside) ?? {};
      else if (m[1] === 'cat') {
        const v: unknown = JSON.parse(m[2]);
        metaCat = (Array.isArray(v) ? v : []).filter(
          (k): k is [string, string, string, string[]] =>
            Array.isArray(k) && typeof k[0] === 'string' && typeof k[1] === 'string' && typeof k[2] === 'string' && Array.isArray(k[3]),
        );
      }
      else metaSide = JSON.parse(m[2]) ?? {};
    } catch {
      warnings.push(UNREAD_SETTINGS);
    }
  }

  const nodes = new Map<string, RawNode>();
  const edges: RawEdge[] = [];
  /** Every link counts for `linkStyle`, invisible ones too. */
  let linkCount = 0;
  const classDefs = new Map<string, Partial<BoxStyle>>();
  const linkColors = new Map<number | 'default', string>();
  /** Dashes and thickness set by `linkStyle` (null dash: set solid). */
  const linkLines = new Map<number | 'default', { dash?: LineStyle['dash'] | null; width?: number }>();
  let sawHeader = false;
  let warnedSubgraph = false;

  const touch = (id: string): RawNode => {
    let n = nodes.get(id);
    if (!n) {
      n = { id, classes: [], style: {}, order: nodes.size };
      nodes.set(id, n);
    }
    return n;
  };

  for (const rawLine of text.split('\n')) {
    const line = stripComment(rawLine).trim();
    if (!line) continue;
    for (const stmt of splitStatements(line)) {
      if (!sawHeader) {
        const h = /^(flowchart|graph)\b\s*(\w+)?/i.exec(stmt);
        if (h) {
          sawHeader = true;
          const dir = (h[2] ?? 'TD').toUpperCase();
          if (dir !== 'TD' && dir !== 'TB') warnings.push(`The chart was written left-to-right (${dir}); it is shown top-down here.`);
          continue;
        }
        if (/^(sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|journey|mindmap|timeline)/.test(stmt)) {
          throw new Error('Only Mermaid flowcharts ("flowchart TD" or "graph TD") can be opened.');
        }
      }
      let m: RegExpExecArray | null;
      if (/^(subgraph\b|end$|direction\s)/.test(stmt)) {
        if (!warnedSubgraph && stmt.startsWith('subgraph')) {
          warnings.push('Subgraphs are not supported; their boxes were kept without the grouping.');
          warnedSubgraph = true;
        }
        continue;
      }
      if ((m = /^classDef\s+([\w-]+(?:\s*,\s*[\w-]+)*)\s+(.*)$/.exec(stmt))) {
        const props = parseStyleProps(m[2]);
        for (const name of m[1].split(',')) classDefs.set(name.trim(), props);
        continue;
      }
      if ((m = /^class\s+([^\s]+(?:\s*,\s*[^\s]+)*)\s+([\w-]+)$/.exec(stmt))) {
        for (const id of m[1].split(',')) touch(id.trim()).classes.push(m[2]);
        continue;
      }
      if ((m = /^style\s+([^\s]+)\s+(.*)$/.exec(stmt))) {
        const n = touch(m[1]);
        n.style = { ...n.style, ...parseStyleProps(m[2]) };
        continue;
      }
      if ((m = /^linkStyle\s+([\d,\s]+|default)\s+(.*)$/.exec(stmt))) {
        const stroke = /(?:^|,)\s*stroke\s*:\s*([^,;]+)/.exec(m[2])?.[1];
        const keys: (number | 'default')[] = m[1].trim() === 'default' ? ['default'] : m[1].split(',').map((n) => Number(n.trim()));
        if (stroke) for (const k of keys) linkColors.set(k, stroke);
        const width = parseFloat(/(?:^|,)\s*stroke-width\s*:\s*([^,;]+)/.exec(m[2])?.[1] ?? '');
        const dashes = /(?:^|,)\s*stroke-dasharray\s*:\s*([^,;]+)/.exec(m[2])?.[1].trim();
        if (Number.isFinite(width) || dashes) {
          const first = dashes ? parseFloat(dashes) : NaN;
          const dash = dashes === undefined ? undefined : !first || dashes === 'none' ? null : first <= 2 ? 'dotted' : 'dashed';
          for (const k of keys) linkLines.set(k, { ...(dash !== undefined ? { dash } : {}), ...(Number.isFinite(width) ? { width } : {}) });
        }
        continue;
      }
      if (/^(click|accTitle|accDescr|title)\b/.test(stmt)) continue;

      // node / edge chain
      const cur = new Cursor(stmt);
      const readGroup = (): string[] | null => {
        const ids: string[] = [];
        for (;;) {
          const n = parseNode(cur);
          if (!n) return ids.length ? ids : null;
          const node = touch(n.id);
          if (n.text !== undefined) node.text = n.text;
          if (n.shape) node.shape = n.shape;
          if (n.cls) node.classes.push(n.cls);
          ids.push(n.id);
          cur.ws();
          if (cur.startsWith('&')) {
            cur.i++;
            continue;
          }
          return ids;
        }
      };
      let left = readGroup();
      if (!left) {
        warnings.push(`Skipped a line that could not be read: "${stmt.slice(0, 60)}"`);
        continue;
      }
      while (!cur.done()) {
        const link = parseLink(cur);
        if (!link) {
          warnings.push(`Skipped part of a line that could not be read: "${stmt.slice(cur.i, cur.i + 60)}"`);
          break;
        }
        const right = readGroup();
        if (!right) {
          warnings.push(`An arrow with no box at its end was skipped: "${stmt.slice(0, 60)}"`);
          break;
        }
        for (const f of left) {
          for (const t of right) {
            const index = linkCount++;
            // An invisible link is only spacing, unless ChartDesign wrote it for a hidden arrow.
            const hidden = !!link.invisible && !!metaArrow[index]?.hidden;
            if (!link.invisible || hidden) {
              edges.push({ from: f, to: t, label: link.label, index, dotted: link.dotted, thick: link.thick, ...(hidden ? { hidden } : {}) });
            }
          }
        }
        left = right;
      }
    }
  }

  if (!sawHeader && nodes.size === 0) throw new Error('No Mermaid flowchart was found.');

  // Label boxes saved by ChartDesign sit beside an arrow, not in a row.
  const sideNodes = new Map<string, RawNode>();
  for (const id of Object.keys(metaSide)) {
    const n = nodes.get(id);
    if (!n || !Array.isArray(metaSide[id])) continue;
    sideNodes.set(id, n);
    nodes.delete(id);
  }
  for (let i = edges.length - 1; i >= 0; i--) {
    if (sideNodes.has(edges[i].from) || sideNodes.has(edges[i].to)) edges.splice(i, 1);
  }
  if (nodes.size === 0) throw new Error('The flowchart has no boxes.');

  /* rows */
  const rowOf = layerNodes(nodes, edges, metaRows);
  const rowCount = Math.max(...rowOf.values()) + 1;
  const rowsIds: string[][] = Array.from({ length: rowCount }, () => []);
  const metaOrder = new Map<string, number>();
  metaRows?.forEach((row) => row.forEach((id, i) => metaOrder.set(id, i)));
  [...nodes.values()]
    .sort((a, b) => (metaOrder.get(a.id) ?? 1e6 + a.order) - (metaOrder.get(b.id) ?? 1e6 + b.order))
    .forEach((n) => rowsIds[rowOf.get(n.id)!].push(n.id));

  /* styles */
  // Default corners: saved by ChartDesign, else whatever most boxes use.
  let shape = meta.shape;
  if (shape !== 'rect' && shape !== 'rounded') {
    let rect = 0;
    let rounded = 0;
    for (const n of nodes.values()) {
      if (n.shape === 'rect') rect++;
      else if (n.shape === 'rounded') rounded++;
    }
    shape = rect > rounded ? 'rect' : 'rounded';
  }
  const settings: ChartSettings = {
    ...structuredClone(DEFAULT_SETTINGS),
    ...(meta.settings ?? {}),
    boxStyle: { ...DEFAULT_SETTINGS.boxStyle, ...(classDefs.get('default') ?? {}), shape },
  };
  // A category's class only carries its colour, which the category gives anyway.
  const catClasses = new Set(metaCat.map((k) => catClass(k[0])));
  const categoryOf = new Map<string, string>();
  for (const [id, , , ids] of metaCat) for (const b of ids) if (typeof b === 'string' && !categoryOf.has(b)) categoryOf.set(b, id);
  const toBox = (n: RawNode): Box => {
    const style: Partial<BoxStyle> = {};
    for (const cls of n.classes) if (!catClasses.has(cls)) Object.assign(style, classDefs.get(cls) ?? {});
    Object.assign(style, n.style);
    if (n.shape && n.shape !== settings.boxStyle.shape) style.shape = n.shape;
    for (const k of Object.keys(style) as (keyof BoxStyle)[]) {
      if (style[k] === settings.boxStyle[k]) delete style[k];
    }
    const category = categoryOf.get(n.id);
    return { id: n.id, text: n.text ?? n.id, style, ...(category ? { category } : {}) };
  };
  const boxes = new Map<string, Box>();
  for (const n of nodes.values()) boxes.set(n.id, toBox(n));

  /* arrows */
  const arrows: Arrow[] = [];
  /** The arrow each link became, by its place among the links. */
  const arrowAt = new Map<number, Arrow>();
  let dropped = 0;
  const seen = new Set<string>();
  edges.forEach((e) => {
    const rTail = rowOf.get(e.from)!;
    const rTip = rowOf.get(e.to)!;
    // Down or up across any number of rows; within one row only where
    // ChartDesign saved which side the second box sits on.
    const saved = metaArrow[e.index];
    const side = rTip === rTail && (saved?.side === 'left' || saved?.side === 'right') ? saved.side : undefined;
    const up = side ? !!saved?.back : rTip < rTail;
    if (rTip === rTail && !side) {
      dropped++;
      return;
    }
    const [from, to] = up ? [e.to, e.from] : [e.from, e.to];
    const key = arrowKey({ from, to, up });
    if (seen.has(key)) return;
    seen.add(key);
    let label = e.label;
    let kind: ArrowKind = 'default';
    if (label.startsWith('⊕')) {
      kind = 'positive';
      label = label.slice(1).trim();
    } else if (label.startsWith('⊖')) {
      kind = 'negative';
      label = label.slice(1).trim();
    }
    // Its colour: as ChartDesign saved it, else the link's stroke. Without a
    // ⊕ or ⊖, a green or red stroke gives the type instead.
    const stroke = linkColors.get(e.index) ?? linkColors.get('default');
    let color = cleanColor(metaArrow[e.index]?.color);
    if (!color && !metaArrow[e.index]) {
      const byStroke = kind === 'default' ? colourKind(stroke) : undefined;
      if (byStroke) kind = byStroke;
      else color = cleanColor(stroke);
    }
    if (color === ARROW_COLORS[kind]) color = undefined;
    // The link's own look, then any linkStyle.
    const set = linkLines.get(e.index) ?? linkLines.get('default');
    const dash = set?.dash === undefined ? (e.dotted ? 'dashed' : undefined) : (set.dash ?? undefined);
    const width = set?.width ?? (e.thick ? 2.6 : undefined);
    let line = cleanLine({ dash, width });
    if (e.hidden) {
      // An invisible link says none of this: it is as ChartDesign saved it.
      if (saved?.kind === 'positive' || saved?.kind === 'negative') kind = saved.kind;
      if (typeof saved?.label === 'string') label = saved.label;
      if (saved?.line && typeof saved.line === 'object') line = cleanLine(saved.line as LineStyle);
      if (color === ARROW_COLORS[kind]) color = undefined;
    }
    arrows.push({
      id: `e${arrows.length + 1}`,
      from,
      to,
      kind,
      label,
      ...(up ? { up: true } : {}),
      ...(line ? { line } : {}),
      ...(color ? { color } : {}),
      ...(e.hidden ? { hidden: true as const } : {}),
      ...(side ? { side } : {}),
    });
    arrowAt.set(e.index, arrows.at(-1)!);
  });
  // Flow charts beside arrows.
  let lostBeside = 0;
  for (const [place, v] of Object.entries(metaBeside)) {
    const a = arrowAt.get(Number(place));
    const sc = a ? readSideChart(v, (n) => arrowAt.get(n)?.id) : undefined;
    if (!a || !sc) {
      lostBeside++;
      continue;
    }
    arrows[arrows.indexOf(a)] = { ...a, sideChart: sc };
  }
  if (lostBeside) {
    warnings.push(`${lostBeside} flow chart${lostBeside > 1 ? 's' : ''} beside an arrow could not be read and ${lostBeside > 1 ? 'were' : 'was'} left out.`);
  }
  if (dropped) {
    warnings.push(
      `${dropped} arrow${dropped > 1 ? 's' : ''} could not be kept: an arrow must join boxes in different rows.`,
    );
  }

  /* label boxes */
  const sideBoxes: SideBox[] = [];
  let lostSides = 0;
  for (const [id, n] of sideNodes) {
    const [from, to, kind, target, level, up] = metaSide[id];
    const pair = arrows.filter((a) => a.from === from && a.to === to);
    const arrow = pair.find((a) => !!a.up === !!up) ?? pair[0];
    if (!arrow) {
      lostSides++;
      continue;
    }
    const k: ArrowKind = kind === 'positive' || kind === 'negative' ? kind : 'default';
    sideBoxes.push({
      ...toBox(n),
      arrowId: arrow.id,
      kind: k,
      // Checked once all are read: a target that is not there points at the label.
      ...(typeof target === 'string' ? { target } : {}),
      ...(typeof level === 'number' ? { level } : {}),
    });
  }
  if (lostSides) {
    warnings.push(`${lostSides} label box${lostSides > 1 ? 'es' : ''} could not be kept: the arrow ${lostSides > 1 ? 'they point' : 'it points'} at is missing.`);
  }

  /* joined-line labels (dropped by normalize where the arrows no longer join) */
  for (const [id, j] of Object.entries(metaJoin)) {
    const b = boxes.get(id);
    if (!b || !Array.isArray(j) || typeof j[0] !== 'string') continue;
    boxes.set(id, { ...b, join: { label: j[0], kind: j[1] === 'positive' || j[1] === 'negative' ? j[1] : 'default' } });
  }
  /* arrows kept apart (dropped by normalize where fewer than two point at the box) */
  for (const [id, v] of Object.entries(metaApart)) {
    const b = boxes.get(id);
    const apart = readApart(v);
    if (b && apart !== undefined) boxes.set(id, { ...b, apart });
  }
  for (const id of metaJoined) {
    const b = typeof id === 'string' ? boxes.get(id) : undefined;
    if (b) boxes.set(id as string, { ...b, joined: true });
  }

  const chart: Chart = normalize({
    version: 1,
    name: meta.name ?? 'Imported flowchart',
    rows: rowsIds.map((ids, r) => ({ id: `r${r + 1}`, boxes: ids.map((id) => boxes.get(id)!) })),
    arrows,
    settings,
    ...(sideBoxes.length ? { sideBoxes } : {}),
    ...(typeof meta.texts === 'string' && meta.texts.trim() ? { textList: meta.texts } : {}),
    ...(typeof meta.notes === 'string' && meta.notes.trim() ? { notes: meta.notes } : {}),
    ...(readKeepCase(meta.keep) ? { keepCase: readKeepCase(meta.keep) } : {}),
    ...(metaNL ? { nl: metaNL } : {}),
    ...(metaCat.length ? { categories: metaCat.map(([id, name, color]) => ({ id, name, color })) } : {}),
    ...(metaTerms ? { terms: metaTerms } : {}),
  });
  return { chart, warnings };
}

/**
 * Assigns each node a row. Uses the saved rows when present; otherwise the
 * longest path from the top, with parentless boxes pulled down to sit right
 * above their first child. Arrows that loop back up are left out of the
 * layering (they become upward arrows).
 */
function layerNodes(
  nodes: Map<string, RawNode>,
  edges: RawEdge[],
  metaRows: string[][] | undefined,
): Map<string, number> {
  const rowOf = new Map<string, number>();
  metaRows?.forEach((row, r) =>
    row.forEach((id) => {
      if (nodes.has(id)) rowOf.set(id, r);
    }),
  );
  if (rowOf.size === nodes.size) {
    // Compact away rows that ended up empty.
    const used = [...new Set(rowOf.values())].sort((a, b) => a - b);
    const remap = new Map(used.map((r, i) => [r, i]));
    for (const [id, r] of rowOf) rowOf.set(id, remap.get(r)!);
    return rowOf;
  }

  // Remove cycles (arrows pointing back up), depth-first.
  const out = new Map<string, RawEdge[]>();
  for (const id of nodes.keys()) out.set(id, []);
  for (const e of edges) out.get(e.from)?.push(e);
  const state = new Map<string, 1 | 2>();
  const back = new Set<RawEdge>();
  const visit = (id: string) => {
    state.set(id, 1);
    for (const e of out.get(id)!) {
      const s = state.get(e.to);
      if (s === 1) back.add(e);
      else if (!s) visit(e.to);
    }
    state.set(id, 2);
  };
  for (const id of nodes.keys()) if (!state.has(id)) visit(id);

  const parents = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  for (const id of nodes.keys()) {
    parents.set(id, []);
    children.set(id, []);
  }
  for (const e of edges) {
    if (back.has(e)) continue;
    parents.get(e.to)!.push(e.from);
    children.get(e.from)!.push(e.to);
  }
  const layer = new Map<string, number>();
  const depth = (id: string): number => {
    const known = layer.get(id);
    if (known !== undefined) return known;
    const ps = parents.get(id)!;
    const d = ps.length ? Math.max(...ps.map(depth)) + 1 : 0;
    layer.set(id, d);
    return d;
  };
  for (const id of nodes.keys()) depth(id);
  // Pull parentless boxes down next to their children.
  for (const id of nodes.keys()) {
    if (parents.get(id)!.length === 0 && children.get(id)!.length > 0) {
      layer.set(id, Math.min(...children.get(id)!.map((c) => layer.get(c)!)) - 1);
    }
  }
  for (const id of nodes.keys()) if (!rowOf.has(id)) rowOf.set(id, layer.get(id)!);
  const used = [...new Set(rowOf.values())].sort((a, b) => a - b);
  const remap = new Map(used.map((r, i) => [r, i]));
  for (const [id, r] of rowOf) rowOf.set(id, remap.get(r)!);
  return rowOf;
}
