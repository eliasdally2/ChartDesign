/**
 * A chart from a picture of one: a photo or a screenshot of a flowchart from
 * a textbook, slides or handwritten notes is read by the AI, which returns its
 * boxes (with the row each is in), its arrows (with their type, from their
 * colour or sign) and its title. The chart is built from that in the app's own
 * layout, so it can be edited like any other.
 */
import { normalize } from '../model/graph';
import { emptyChart } from '../model/ops';
import { mergeTermInfo } from '../model/terms';
import type { Arrow, Chart } from '../model/types';
import { checkExtraction, CONNECTIONS, KIND_OF, obj, readExtractedTerms, TERMS, TITLE, type ExtractedTerm, type Extraction } from './extraction';

export const PICTURE_PROMPT = `You read a picture of a flowchart (from a textbook, lecture slides, handwritten notes, a whiteboard or a screenshot) and return its structure, so that it can be redrawn and edited. Look at the whole picture before answering.

Boxes: one for each box, node or shape with text in it, and for text standing on its own that arrows start or end at. "text" is the text exactly as written in the picture, word for word, keeping its capitals, abbreviations and notation (subscripts, superscripts and Greek letters such as "Ca²⁺", "H₁ receptor", "β-blocker"); join the lines of one box into one text. Do not add, explain or correct words. "row" is the box's level counted from the top of the chart, starting at 0: boxes side by side at about the same height share a row, and a box lower down has a higher row. "x" is where the box's centre is across the picture, from 0 (left edge) to 1 (right edge). Leave out titles, headings, legends, keys, figure numbers, page numbers and watermarks.

Connections: one for each arrow or line between two boxes. "cause" is the box the arrow comes from, and "effect" the box its arrowhead points at; follow each line to both its ends, round corners and where lines merge or split. A line with no arrowhead goes from the upper box to the lower one, or from left to right. "type" is "stimulates" for an arrow shown as stimulating or increasing (green, a plus sign, ⊕, "stimulates", "activates"); "inhibits" for one shown as inhibiting or decreasing (red, a minus sign, ⊖, a flat T-shaped end in place of an arrowhead, "inhibits", "blocks"); otherwise "plain". "label" is the text written along or beside that arrow, exactly as written, without its plus or minus sign; an empty string when there is none.

Title: the chart's title as written in the picture; when it has none, a short title of 2 to 6 words for what the chart shows.

Terms: one entry for each box text, and for each label that names a thing. "stands_for" says what an abbreviation stands for, or is an empty string when the term says it in full; "other_names" lists other common names, and is empty if there are none.

If the picture holds no flowchart, return no boxes.`;

export const PICTURE_MESSAGE = 'Read the flowchart in this picture and return its boxes, connections, title and terms.';

export const PICTURE_SCHEMA = obj({
  title: TITLE,
  boxes: {
    type: 'array',
    description: 'Every box of the chart, with where it is.',
    items: obj({
      id: { type: 'string', description: 'A short unique id: b1, b2, …' },
      text: { type: 'string', description: 'The text in the box, exactly as written.' },
      row: { type: 'integer', description: 'The level of the box, counted from the top, from 0.' },
      x: { type: 'number', description: 'Where the centre of the box is across the picture, from 0 (left) to 1 (right).' },
    }),
  },
  connections: CONNECTIONS,
  terms: TERMS,
});

/** The answer for a picture, read: the chart, where each box is, and the terms. */
export interface PictureRead {
  extraction: Extraction;
  /** By box id: its row from the top, and its place across (0 to 1). */
  place: Map<string, { row: number; x: number }>;
  terms: ExtractedTerm[];
  problems: string[];
}

/** Reads the answer for a picture. Throws when it has no boxes: the picture holds no chart. */
export function readPicture(raw: unknown): PictureRead {
  const { extraction, problems } = checkExtraction(raw);
  const kept = new Set(extraction.boxes.map((b) => b.id));
  const place = new Map<string, { row: number; x: number }>();
  for (const b of (raw as { boxes: unknown[] }).boxes) {
    const r = (b ?? {}) as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id.trim() : '';
    if (!kept.has(id) || place.has(id)) continue;
    const row = typeof r.row === 'number' && Number.isFinite(r.row) && r.row >= 0 ? Math.round(r.row) : 0;
    const x = typeof r.x === 'number' && Number.isFinite(r.x) ? Math.min(1, Math.max(0, r.x)) : 0.5;
    place.set(id, { row, x });
  }
  return { extraction, place, terms: readExtractedTerms((raw as { terms?: unknown }).terms), problems };
}

/**
 * The chart in the picture, in the app's layout: each box in the row it is in
 * there, each arrow pointing the way it does there (up where it points up).
 * Two boxes side by side with an arrow between them stay in one row, joined
 * sideways; a box joined to one in its row that is not beside it goes a row
 * lower. The chart's settings stay those of `base`.
 */
export function chartFromPicture(base: Chart, read: PictureRead): Chart {
  const { extraction: ex, place } = read;
  const row = new Map(ex.boxes.map((b) => [b.id, place.get(b.id)?.row ?? 0]));
  const x = (id: string) => place.get(id)?.x ?? 0.5;
  /** Links to boxes in other rows: the box with fewer of them goes beside the other. */
  const outside = (id: string) => ex.connections.filter((c) => (c.cause === id || c.effect === id) && row.get(c.cause) !== row.get(c.effect)).length;
  const inRow = (r: number) => ex.boxes.filter((b) => row.get(b.id) === r).sort((p, q) => x(p.id) - x(q.id) || p.id.localeCompare(q.id));

  let sideways = new Map<number, { host: string; beside: string; side: 'left' | 'right' }>();
  for (let pass = 0; pass < 8; pass++) {
    sideways = new Map();
    const slots = new Set<string>();
    const besides = new Set<string>();
    let moved = false;
    ex.connections.forEach((c, i) => {
      const r = row.get(c.cause)!;
      if (r !== row.get(c.effect)) return;
      const ids = inRow(r).map((b) => b.id);
      const [ci, ei] = [ids.indexOf(c.cause), ids.indexOf(c.effect)];
      const beside = outside(c.cause) < outside(c.effect) ? c.cause : c.effect;
      const host = beside === c.cause ? c.effect : c.cause;
      const side = (beside === c.cause ? ci > ei : ei > ci) ? 'right' : 'left';
      if (Math.abs(ci - ei) === 1 && !slots.has(`${host} ${side}`) && !besides.has(beside) && !besides.has(host)) {
        slots.add(`${host} ${side}`);
        besides.add(beside);
        sideways.set(i, { host, beside, side });
        return;
      }
      // Half a row lower: once the rows are counted again, a row of its own between the two.
      row.set(c.effect, r + 0.5);
      moved = true;
    });
    if (!moved) break;
  }

  const levels = [...new Set(row.values())].sort((p, q) => p - q);
  const ids = new Map<string, string>();
  const rows = levels.map((lv, ri) => ({
    id: `r${ri + 1}`,
    boxes: inRow(lv).map((b) => {
      ids.set(b.id, `n${ids.size + 1}`);
      return { id: ids.get(b.id)!, text: b.text, style: {} };
    }),
  }));
  const arrows: Arrow[] = [];
  ex.connections.forEach((c, i) => {
    const look = { kind: KIND_OF[c.type], label: c.label };
    const id = `e${arrows.length + 1}`;
    const s = sideways.get(i);
    const [rc, re] = [row.get(c.cause)!, row.get(c.effect)!];
    if (s) arrows.push({ id, from: ids.get(s.host)!, to: ids.get(s.beside)!, ...look, side: s.side, ...(s.beside === c.cause ? { up: true as const } : {}) });
    else if (rc < re) arrows.push({ id, from: ids.get(c.cause)!, to: ids.get(c.effect)!, ...look });
    else if (rc > re) arrows.push({ id, from: ids.get(c.effect)!, to: ids.get(c.cause)!, ...look, up: true });
  });
  const { terms: _t, textList: _l, nl: _n, notes: _notes, sideBoxes: _s, ...keep } = base;
  const chart = normalize({ ...emptyChart(), ...keep, name: ex.title || emptyChart().name, rows, arrows, version: 1 });
  return mergeTermInfo(chart, read.terms);
}
