/**
 * What the model returns for a paragraph: the key words to show as boxes, and
 * the cause → effect connections between them, each with a type and an
 * optional arrow label. This file holds the answer's shape (the JSON schema
 * sent with the request), the checks run on every answer, and the step from
 * an answer to chart lines (the Natural language lines), which then build or
 * extend the chart.
 */
import { boxKey, buildFromNL, chartToNL, nlBoxLine, nlInSync, nlLine, withNewBelow, type NLSettings } from '../model/nl';
import { emptyChart } from '../model/ops';
import type { ArrowKind, Chart } from '../model/types';

export type LinkType = 'plain' | 'stimulates' | 'inhibits';

export interface ExtractedBox {
  id: string;
  text: string;
}

export interface ExtractedLink {
  /** Id of the box that acts. */
  cause: string;
  /** Id of the box that changes. */
  effect: string;
  type: LinkType;
  /** Arrow label, or empty. */
  label: string;
}

export interface Extraction {
  title: string;
  boxes: ExtractedBox[];
  connections: ExtractedLink[];
}

/** The answer's shape, for structured output: the API returns JSON that matches it. */
export const EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'A short title for the chart, 2 to 6 words.' },
    boxes: {
      type: 'array',
      description: 'The key steps, things or states, one box each.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'A short unique id: b1, b2, …' },
          text: { type: 'string', description: 'The key words shown in the box.' },
        },
        required: ['id', 'text'],
        additionalProperties: false,
      },
    },
    connections: {
      type: 'array',
      description: 'Cause → effect arrows between boxes.',
      items: {
        type: 'object',
        properties: {
          cause: { type: 'string', description: 'Id of the box that acts.' },
          effect: { type: 'string', description: 'Id of the box that changes as a result.' },
          type: { type: 'string', enum: ['stimulates', 'inhibits', 'plain'] },
          label: { type: 'string', description: 'A few words on the arrow, or an empty string.' },
        },
        required: ['cause', 'effect', 'type', 'label'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'boxes', 'connections'],
  additionalProperties: false,
} as const;

export const KIND_OF: Record<LinkType, ArrowKind> = { plain: 'default', stimulates: 'positive', inhibits: 'negative' };

const collapse = (t: string) => t.replace(/\s+/g, ' ').trim();

/** Text safe for a line: no straight double quotes (they quote a box), brackets balanced. */
function cleanText(t: string): string {
  let s = collapse(t).replace(/"/g, '”');
  s = s.replace(/[.;,:]+$/, '').trim();
  return s;
}

function balanced(t: string): boolean {
  let depth = 0;
  for (const ch of t) {
    if (ch === '(') depth++;
    else if (ch === ')' && --depth < 0) return false;
  }
  return depth === 0;
}

/** An arrow label that only repeats the arrow's type adds nothing: ⊕ and ⊖ already say it. */
const TYPE_ONLY_LABEL = /^(?:stimulates?|stimulation|activates?|inhibits?|inhibition|suppresses?|\+|−|-|⊕|⊖)$/i;

function cleanLabel(t: string): string {
  let s = cleanText(t);
  // A label sits inside brackets on its line: only one level of brackets fits.
  if (!balanced(s) || /\([^()]*\(/.test(s)) s = s.replace(/[()]/g, '').replace(/\s+/g, ' ').trim();
  return TYPE_ONLY_LABEL.test(s) ? '' : s;
}

export interface Checked {
  extraction: Extraction;
  /** What was wrong in the answer and has been left out or put right. */
  problems: string[];
}

/**
 * Checks an answer and tidies it: boxes with no text or a repeated id are
 * left out, boxes with the same text become one, connections to unknown
 * boxes or to the box itself are left out, and a connection given twice is
 * kept once. Throws when the answer is not in the expected shape at all.
 */
export function checkExtraction(raw: unknown): Checked {
  if (!raw || typeof raw !== 'object') throw new Error('The answer is not a JSON object.');
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.boxes) || !Array.isArray(o.connections)) throw new Error('The answer has no boxes or connections list.');
  const problems: string[] = [];
  const title = typeof o.title === 'string' ? cleanText(o.title) : '';

  const boxes: ExtractedBox[] = [];
  /** Answer id → id of the box kept for it (boxes with the same text share one). */
  const idMap = new Map<string, string>();
  const byText = new Map<string, string>();
  for (const b of o.boxes as unknown[]) {
    const r = (b ?? {}) as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id.trim() : '';
    const text = typeof r.text === 'string' ? cleanText(r.text) : '';
    if (!id || !text) {
      problems.push(`A box with ${id ? 'no text' : 'no id'} was left out.`);
      continue;
    }
    if (idMap.has(id)) {
      problems.push(`The id “${id}” was used for two boxes; the second was left out.`);
      continue;
    }
    const same = byText.get(boxKey(text));
    if (same) {
      idMap.set(id, same);
      problems.push(`“${text}” was listed twice and is one box.`);
      continue;
    }
    idMap.set(id, id);
    byText.set(boxKey(text), id);
    boxes.push({ id, text });
  }

  const connections: ExtractedLink[] = [];
  const seen = new Set<string>();
  for (const c of o.connections as unknown[]) {
    const r = (c ?? {}) as Record<string, unknown>;
    const cause = idMap.get(String(r.cause ?? ''));
    const effect = idMap.get(String(r.effect ?? ''));
    if (!cause || !effect) {
      problems.push(`A connection to a box that is not in the list (${String(r.cause)} → ${String(r.effect)}) was left out.`);
      continue;
    }
    if (cause === effect) {
      problems.push('A connection from a box to itself was left out.');
      continue;
    }
    const key = `${cause}\u0000${effect}`;
    if (seen.has(key)) {
      problems.push('A connection given twice was kept once.');
      continue;
    }
    seen.add(key);
    const type: LinkType = r.type === 'stimulates' || r.type === 'inhibits' || r.type === 'plain' ? r.type : 'plain';
    connections.push({ cause, effect, type, label: typeof r.label === 'string' ? cleanLabel(r.label) : '' });
  }
  if (!boxes.length) throw new Error('The answer has no boxes.');
  return { extraction: { title, boxes, connections }, problems };
}

/**
 * Connections in top-to-bottom order: by how far down the effect sits (the
 * longest chain of causes above it), deepest cause first, and feedback (a
 * connection back to a step earlier in the chain) last. Lines in this order
 * put every cause above its effect, even where chains of different lengths
 * meet, and feedback arrows point up.
 */
export function orderedConnections(ex: Extraction): ExtractedLink[] {
  const cs = ex.connections;
  const out = new Map<string, number[]>();
  const hasIn = new Set(cs.map((c) => c.effect));
  cs.forEach((c, i) => out.set(c.cause, [...(out.get(c.cause) ?? []), i]));
  // Feedback: connections back to a box on the current path of a walk from the first causes.
  const state = new Map<string, 'open' | 'done'>();
  const back = new Set<number>();
  const visit = (id: string) => {
    state.set(id, 'open');
    for (const i of out.get(id) ?? []) {
      const s = state.get(cs[i].effect);
      if (s === 'open') back.add(i);
      else if (!s) visit(cs[i].effect);
    }
    state.set(id, 'done');
  };
  for (const b of [...ex.boxes.filter((b) => !hasIn.has(b.id)), ...ex.boxes]) if (!state.has(b.id)) visit(b.id);
  // How far down each box sits: the longest chain of causes above it.
  const fwd = cs.map((_, i) => i).filter((i) => !back.has(i));
  const depth = new Map<string, number>(ex.boxes.map((b) => [b.id, 0]));
  for (let round = 0; round < ex.boxes.length; round++) {
    let moved = false;
    for (const i of fwd) {
      const d = depth.get(cs[i].cause)! + 1;
      if (d > depth.get(cs[i].effect)!) {
        depth.set(cs[i].effect, d);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const dep = (id: string) => depth.get(id)!;
  fwd.sort((p, q) => dep(cs[p].effect) - dep(cs[q].effect) || dep(cs[q].cause) - dep(cs[p].cause) || p - q);
  return [...fwd, ...[...back].sort((p, q) => p - q)].map((i) => cs[i]);
}

/** The answer as Natural language lines: one per connection, top to bottom, then boxes that have none. */
export function extractionLines(ex: Extraction): string {
  const text = new Map(ex.boxes.map((b) => [b.id, b.text]));
  const lines = orderedConnections(ex).map((c) => nlLine(text.get(c.cause)!, text.get(c.effect)!, KIND_OF[c.type], c.label));
  const linked = new Set(ex.connections.flatMap((c) => [c.cause, c.effect]));
  for (const b of ex.boxes) if (!linked.has(b.id)) lines.push(nlBoxLine(b.text));
  return lines.join('\n');
}

const DEFAULT_NAME = emptyChart().name;
const FIRST_BOX = emptyChart().rows[0].boxes[0].text;

/** A chart with nothing in it yet (as New leaves it). */
export function isBlankChart(c: Chart): boolean {
  const boxes = c.rows.flatMap((r) => r.boxes);
  return !c.arrows.length && boxes.length <= 1 && boxes.every((b) => !b.text.trim() || b.text === FIRST_BOX);
}

export interface Applied {
  chart: Chart;
  /** Boxes and arrows the chart did not have before. */
  newBoxes: number;
  newArrows: number;
  /** Boxes the answer shares with the chart (same text), so joined to what was there. */
  sharedBoxes: number;
}

/**
 * Puts the answer into the chart through its Natural language lines, so it
 * can be edited there, in the builder, or on the chart. "replace" makes the
 * chart from the answer alone (keeping the chart's settings and the look of
 * boxes with the same text); "add" adds the answer's lines to the chart's own,
 * so a box with the same text as one already there is that box.
 */
export function applyExtraction(chart: Chart, ex: Extraction, mode: 'replace' | 'add'): Applied {
  const lines = extractionLines(ex);
  const blank = isBlankChart(chart);
  const before = new Set(chart.rows.flatMap((r) => r.boxes.map((b) => b.id)));
  const beforeArrows = new Set(chart.arrows.map((a) => a.id));
  const beforeKeys = new Set(chart.rows.flatMap((r) => r.boxes.map((b) => boxKey(b.text))));

  let text: string;
  let settings: NLSettings;
  let prev: string | undefined;
  const keepBelow = !!chart.nl?.newBelow;
  if (mode === 'replace' || blank) {
    // Causes go above their effects in a chart made from the answer; the
    // setting for lines typed later is put back below.
    text = lines;
    settings = {};
  } else {
    // The chart's own lines: as typed, while they still describe it; otherwise written from it.
    const own = chart.nl && nlInSync(chart) ? chart.nl : chartToNL(chart, { newBelow: chart.nl?.newBelow }).nl;
    prev = own.text;
    text = own.text.trim() ? `${own.text.replace(/\s+$/, '')}\n${lines}` : lines;
    settings = { rows: own.rows, dirs: own.dirs, newBelow: own.newBelow };
  }
  let built = buildFromNL(text, settings, chart, prev).chart;
  if (!built) throw new Error('The answer gave no boxes to draw.');
  if ((mode === 'replace' || blank) && keepBelow) {
    const nl = built.nl!;
    built = buildFromNL(text, withNewBelow(text, { rows: nl.rows, dirs: nl.dirs }, built, true), built, text).chart!;
  }
  const named = !chart.name.trim() || chart.name === DEFAULT_NAME || blank || mode === 'replace';
  const out: Chart = named && ex.title ? { ...built, name: ex.title } : built;
  const boxes = out.rows.flatMap((r) => r.boxes);
  return {
    chart: out,
    newBoxes: mode === 'replace' || blank ? boxes.length : boxes.filter((b) => !before.has(b.id)).length,
    newArrows: mode === 'replace' || blank ? out.arrows.length : out.arrows.filter((a) => !beforeArrows.has(a.id)).length,
    sharedBoxes: mode === 'replace' || blank ? 0 : ex.boxes.filter((b) => beforeKeys.has(boxKey(b.text))).length,
  };
}
