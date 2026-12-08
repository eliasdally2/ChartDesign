/**
 * The formatting check for text typed by hand: notation such as "H1
 * receptor", "CO2" or "Ca2+" is written the way a textbook prints it (H₁, CO₂,
 * Ca²⁺). A small request does the judging, because whether "H1" is a receptor
 * or a heading takes knowing the subject. This file holds everything around
 * the request: which texts are worth asking about, the request's words and
 * shape, the check that an answer changed formatting and nothing else, and
 * putting the fixes in the chart.
 */
import { boxKey } from '../model/nl';
import type { Chart, TermInfo } from '../model/types';

/* ---------- which texts to ask about ---------- */

const GREEK = 'alpha|beta|gamma|delta|epsilon|kappa|lambda|omega|theta|sigma';
const GREEK_NAME = new RegExp(`(?<![\\p{L}])(?:${GREEK})(?![\\p{L}])`, 'iu');
/** A charge sign at the end of a symbol: "Na+", "Cl-", "Na+/K+". */
const CHARGE = /[\p{L}\d)\]][+-](?=$|[\s,;:/)\]])/u;

/** Whether a text holds something that may be notation: a number, a charge sign, a caret, or a Greek letter written out. */
export function mayNeedFormatting(text: string): boolean {
  return /\d/.test(text) || text.includes('^') || CHARGE.test(text) || GREEK_NAME.test(text);
}

/** A text of the chart and where it is: "box:n1", "label:e1" (an arrow's label), "side:s1" (a note box), "join:n1". */
export interface TextSpot {
  where: string;
  text: string;
}

export const spotKey = (s: TextSpot) => `${s.where}\n${s.text}`;

/** Every text the chart shows: its boxes, the labels of joined lines, the labels of the arrows it draws, its note boxes. */
export function chartSpots(chart: Chart): TextSpot[] {
  const out: TextSpot[] = [];
  for (const r of chart.rows) for (const b of r.boxes) out.push({ where: `box:${b.id}`, text: b.text });
  for (const r of chart.rows) for (const b of r.boxes) if (b.join?.label) out.push({ where: `join:${b.id}`, text: b.join.label });
  for (const a of chart.arrows) if (!a.hidden && a.label) out.push({ where: `label:${a.id}`, text: a.label });
  for (const s of chart.sideBoxes ?? []) out.push({ where: `side:${s.id}`, text: s.text });
  return out.filter((s) => s.text.trim());
}

/**
 * The texts to check now: those that may need formatting and were not looked
 * at before (`seen` holds the keys of those that were), leaving out the one
 * being typed in.
 */
export function spotsToCheck(chart: Chart, seen: ReadonlySet<string>, typingIn?: string): TextSpot[] {
  return chartSpots(chart).filter((s) => s.where !== typingIn && !seen.has(spotKey(s)) && mayNeedFormatting(s.text));
}

/* ---------- the request ---------- */

/** The most texts one formatting check takes. */
export const MAX_FORMAT_TEXTS = 60;

export const FORMAT_PROMPT = `You correct the notation in short labels from a medical or biological flowchart, so each is written the way a textbook prints it. For each numbered text, decide whether its notation is typed plainly, and if so return it corrected:
- Subscripts, as Unicode characters: receptor and molecule subtypes, and the counts in chemical formulas. "H1 receptor" → "H₁ receptor", "CO2" → "CO₂", "PaO2" → "PaO₂", "T4" (thyroxine) → "T₄", "vitamin B12" → "vitamin B₁₂".
- Superscripts, as Unicode characters: ion charges and powers. "Ca2+" → "Ca²⁺", "Na+" → "Na⁺", "HCO3-" → "HCO₃⁻", "10^9/L" → "10⁹/L".
- Greek letters written out as part of a name: "TNF-alpha" → "TNF-α", "beta blocker" → "β-blocker", "alpha1 receptor" → "α₁ receptor".

Change the notation only. Never add, remove, reorder or respell a word, and never change a number's value, a sign, capitals or punctuation. A "↵" in a text marks a line break: keep each one exactly where it is. A number that is a plain count, type, phase, grade or amount, or part of a name, stays as typed ("Type 2 diabetes", "Phase 1", "IL-6", "CD4", "GLUT4", "5 mg", "2 hours"). When unsure whether something is notation, leave the text out.

Return only the texts you change, each with its number and its corrected text. Return an empty list when nothing needs changing.`;

export const FORMAT_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      description: 'The texts whose notation changes; empty when none does.',
      items: {
        type: 'object',
        properties: {
          n: { type: 'integer', description: 'The number of the text in the list.' },
          formatted: { type: 'string', description: 'The text with its notation corrected, every word as it was.' },
        },
        required: ['n', 'formatted'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
};

/** A line break inside a text, written so that the text stays on one line of the list. */
const BREAK = '↵';

export const formatMessage = (texts: string[]) =>
  `<texts>\n${texts.map((t, i) => `${i + 1}. ${t.replace(/\s*\n\s*/g, ` ${BREAK} `)}`).join('\n')}\n</texts>\n\nReturn the texts whose notation needs correcting.`;

/* ---------- the answer ---------- */

export interface FormatFix {
  from: string;
  to: string;
}

const PLAIN: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-',
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-',
  '−': '-', '–': '-', '×': 'x',
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', Δ: 'delta', ε: 'epsilon', κ: 'kappa', λ: 'lambda', ω: 'omega', Ω: 'omega', θ: 'theta', σ: 'sigma',
};

const GREEK_WORD = new RegExp(`(?<![\\p{L}])(?:${GREEK})(?![\\p{L}])`, 'giu');
const GREEK_THEN_NUMBER = new RegExp(`(?<![\\p{L}])(${GREEK}) (?=\\d)`, 'gu');

/**
 * A text with its notation typed plainly, to compare two spellings of it.
 * Only what formatting may change is made the same: sub- and superscripts,
 * carets, a Greek letter and its name, and the space or hyphen that joins a
 * word to the next ("beta blocker", "β-blocker"). Every sign, digit, capital
 * and line break stays, so that "-80 mV" is not "80 mV" and "3-5" is not "35".
 */
function plain(text: string): string {
  let out = '';
  for (const ch of text) out += PLAIN[ch] ?? ch;
  return (
    out
      .replace(/[\^_]/g, '')
      .replace(GREEK_WORD, (g) => g.toLowerCase())
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .trim()
      // Between two digits a hyphen is a range or a minus and a space parts two numbers: both stay.
      .replace(/(?<=[\p{L}\d])[ -](?=[\p{L}\d])/gu, (join, at: number, all: string) => (/\d/.test(all[at - 1]) && /\d/.test(all[at + 1]) ? join : ' '))
      // "alpha 1", "alpha-1" and "α₁" are one name.
      .replace(GREEK_THEN_NUMBER, '$1')
  );
}

/** Whether `to` is `from` with only its notation changed: the same words, numbers, signs and lines, character for character. */
export function isFormatOnly(from: string, to: string): boolean {
  return !!to.trim() && to !== from && plain(from) === plain(to);
}

/** The fixes in an answer, for the texts that were asked: only changes of formatting, each text once. */
export function readFormatAnswer(raw: unknown, asked: string[]): FormatFix[] {
  const items = (raw as { items?: unknown } | null)?.items;
  if (!Array.isArray(items)) return [];
  const out: FormatFix[] = [];
  for (const it of items as { n?: unknown; formatted?: unknown }[]) {
    if (!it || typeof it.formatted !== 'string' || !Number.isInteger(it.n)) continue;
    const from = asked[(it.n as number) - 1];
    const to = it.formatted
      .replace(new RegExp(`\\s*${BREAK}\\s*`, 'g'), '\n')
      .replace(/[^\S\n]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .trim();
    if (from === undefined || !isFormatOnly(from, to) || out.some((f) => f.from === from)) continue;
    out.push({ from, to });
  }
  return out;
}

/**
 * Where a cursor at `pos` in `from` goes once the text reads `to`: it keeps to
 * the same characters, so typing goes on where it was. A cursor inside the
 * part that changed goes to the end of that part.
 */
export function caretAfterFix(from: string, to: string, pos: number): number {
  let head = 0;
  while (head < from.length && head < to.length && from[head] === to[head]) head++;
  let tail = 0;
  while (tail < from.length - head && tail < to.length - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++;
  if (pos <= head) return pos;
  if (pos >= from.length - tail) return pos + to.length - from.length;
  return to.length - tail;
}

/* ---------- into the chart ---------- */

export interface SpotFix extends FormatFix {
  where: string;
}

/**
 * Makes each fix where its text still is as it was asked about; what a term
 * stands for moves to its new spelling. Returns the chart itself when nothing
 * applies.
 */
export function applyFormatFixes(chart: Chart, fixes: SpotFix[]): { chart: Chart; changed: FormatFix[] } {
  const by = new Map(fixes.map((f) => [f.where, f]));
  const changed: FormatFix[] = [];
  const fix = (where: string, text: string): string => {
    const f = by.get(where);
    if (!f || f.from !== text) return text;
    changed.push({ from: f.from, to: f.to });
    return f.to;
  };
  const rows = chart.rows.map((r) => ({
    ...r,
    boxes: r.boxes.map((b) => {
      const text = fix(`box:${b.id}`, b.text);
      const label = b.join ? fix(`join:${b.id}`, b.join.label) : '';
      if (text === b.text && (!b.join || label === b.join.label)) return b;
      return { ...b, text, ...(b.join ? { join: { ...b.join, label } } : {}) };
    }),
  }));
  const arrows = chart.arrows.map((a) => {
    const label = fix(`label:${a.id}`, a.label);
    return label === a.label ? a : { ...a, label };
  });
  const sideBoxes = chart.sideBoxes?.map((s) => {
    const text = fix(`side:${s.id}`, s.text);
    return text === s.text ? s : { ...s, text };
  });
  if (!changed.length) return { chart, changed };

  const out: Chart = { ...chart, rows, arrows, ...(sideBoxes ? { sideBoxes } : {}) };
  if (chart.terms) {
    // A meaning stays with its term: it goes to the new spelling once the old one is no longer written anywhere.
    const still = new Set(chartSpots(out).map((s) => boxKey(s.text)));
    const terms: Record<string, TermInfo> = {};
    for (const [text, info] of Object.entries(chart.terms)) {
      const to = changed.find((f) => boxKey(f.from) === boxKey(text))?.to;
      const moved = to && !still.has(boxKey(text)) && !Object.keys(chart.terms).some((t) => boxKey(t) === boxKey(to));
      terms[moved ? to : text] = info;
    }
    out.terms = terms;
  }
  return { chart: out, changed };
}
