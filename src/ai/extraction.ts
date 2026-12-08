/**
 * What the model returns for a paragraph: the key words to show as boxes, and
 * the cause → effect connections between them, each with a type and an
 * optional arrow label. It answers twice: a draft (what the paragraph says,
 * its terms and its steps, then the chart), and a check of the draft against
 * the paragraph (the corrected chart, what was fixed, and medical notes). This
 * file holds the answers' shapes (the JSON schemas sent with the requests),
 * the checks run on every answer, the step to the chart's own words for things
 * it already has, and the step from an answer to chart lines (the Natural
 * language lines), which then build or extend the chart.
 */
import {
  boxKey,
  buildFreeingRows,
  buildFromNL,
  chartToNL,
  currentLines,
  nlBoxLine,
  nlInSync,
  nlLine,
  pairKey,
  parseNL,
  withNewBelow,
  type NLSettings,
} from '../model/nl';
import { emptyChart, isDefaultName } from '../model/ops';
import { mergeTermInfo, type KnownTerm } from '../model/terms';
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

/** A word or phrase the chart uses for one thing, with what it stands for and its other names. */
export interface ExtractedTerm {
  term: string;
  stands_for: string;
  other_names: string[];
}

/** The first answer: what the paragraph says, its terms and its steps, then the chart. */
export interface Draft extends Extraction {
  summary: string;
  terms: ExtractedTerm[];
  progression: string[];
}

/** A change a medical note proposes: connections to add and to take out, by the boxes' texts. */
export interface NoteChange {
  add: { cause: string; effect: string; type: LinkType; label: string }[];
  remove: { cause: string; effect: string }[];
}

/** Where the paragraph itself looks wrong, leaves out a step, or is unclear. Never applied by itself. */
export interface MedicalNote {
  text: string;
  kind: 'wrong' | 'missing' | 'unclear';
  change: NoteChange;
}

/** The second answer: the draft held to the paragraph and put right, with what was fixed, and medical notes. */
export interface CheckAnswer {
  fixes: string[];
  title: string;
  terms: ExtractedTerm[];
  boxes: ExtractedBox[];
  connections: ExtractedLink[];
  notes: MedicalNote[];
}

export const obj = (properties: Record<string, unknown>, description?: string) => ({
  type: 'object',
  ...(description ? { description } : {}),
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

export const LINK_TYPE = { type: 'string', enum: ['stimulates', 'inhibits', 'plain'] } as const;
export const TITLE = { type: 'string', description: 'A short title for the chart, 2 to 6 words.' } as const;
const BOXES = {
  type: 'array',
  description: 'The key steps, things or states, one box each.',
  items: obj({
    id: { type: 'string', description: 'A short unique id: b1, b2, …' },
    text: { type: 'string', description: 'The key words shown in the box: exactly one of the terms.' },
  }),
};
export const CONNECTIONS = {
  type: 'array',
  description: 'Cause → effect arrows between boxes.',
  items: obj({
    cause: { type: 'string', description: 'Id of the box that acts.' },
    effect: { type: 'string', description: 'Id of the box that changes as a result.' },
    type: LINK_TYPE,
    label: { type: 'string', description: 'A few words on the arrow, or an empty string.' },
  }),
};
export const TERMS = {
  type: 'array',
  description: 'One entry for each distinct thing the chart names: every box text, and every arrow label that names a thing.',
  items: obj({
    term: { type: 'string', description: 'The words the chart uses for it, exactly as in its box or label.' },
    stands_for: { type: 'string', description: 'What it is or stands for, in a few words; an empty string when the term says it in full.' },
    other_names: { type: 'array', items: { type: 'string' }, description: 'Other names and abbreviations for the same thing; empty if none.' },
  }),
};

/** The answer's shape when only a chart is wanted. */
export const EXTRACTION_SCHEMA = obj({ title: TITLE, boxes: BOXES, connections: CONNECTIONS });

/** The draft's shape, for structured output: understanding first (summary, terms, steps), then the chart. */
export const DRAFT_SCHEMA = obj({
  summary: { type: 'string', description: 'Two or three sentences on what the paragraph says happens.' },
  terms: TERMS,
  progression: { type: 'array', items: { type: 'string' }, description: 'The chain of events in order, one short sentence per step.' },
  title: TITLE,
  boxes: BOXES,
  connections: CONNECTIONS,
});

/** The check's shape: what was fixed, the corrected chart in the draft's shape, then medical notes. */
export const CHECK_SCHEMA = obj({
  fixes: { type: 'array', items: { type: 'string' }, description: 'Each thing changed in the draft and why, one plain sentence each; empty if it was right.' },
  title: TITLE,
  terms: TERMS,
  boxes: BOXES,
  connections: CONNECTIONS,
  notes: {
    type: 'array',
    description: 'Where the paragraph itself looks wrong, leaves out a step, or is unclear; empty when it is sound.',
    items: obj({
      text: { type: 'string', description: 'What looks wrong, missing or unclear, and why, in one or two plain sentences.' },
      kind: { type: 'string', enum: ['wrong', 'missing', 'unclear'] },
      change: obj(
        {
          add: {
            type: 'array',
            items: obj({
              cause: { type: 'string', description: 'Text of the box that acts: a term in the chart, or a new term.' },
              effect: { type: 'string', description: 'Text of the box that changes: a term in the chart, or a new term.' },
              type: LINK_TYPE,
              label: { type: 'string', description: 'A few words on the arrow, or an empty string.' },
            }),
          },
          remove: {
            type: 'array',
            items: obj({
              cause: { type: 'string', description: 'Text of the box that acts.' },
              effect: { type: 'string', description: 'Text of the box that changes.' },
            }),
          },
        },
        'The smallest change to the chart that would put it right; both lists empty when the note proposes none.',
      ),
    }),
  },
});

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
    const type = linkType(r.type);
    connections.push({ cause, effect, type, label: typeof r.label === 'string' ? cleanLabel(r.label) : '' });
  }
  if (!boxes.length) throw new Error('The answer has no boxes.');
  return { extraction: { title, boxes, connections }, problems };
}

const str = (v: unknown) => (typeof v === 'string' ? collapse(v) : '');
const strList = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const linkType = (v: unknown): LinkType => (v === 'stimulates' || v === 'inhibits' || v === 'plain' ? v : 'plain');

/** The answer's terms, tidied: no empty ones, the same term once (the first, with what the others add). */
export function readExtractedTerms(v: unknown): ExtractedTerm[] {
  return mergeTerms(
    (Array.isArray(v) ? v : []).map((t) => {
      const r = (t ?? {}) as Record<string, unknown>;
      return { term: typeof r.term === 'string' ? cleanText(r.term) : '', stands_for: str(r.stands_for), other_names: strList(r.other_names) };
    }),
  );
}

function mergeTerms(terms: ExtractedTerm[]): ExtractedTerm[] {
  const out = new Map<string, ExtractedTerm>();
  for (const t of terms) {
    const key = boxKey(t.term);
    if (!key) continue;
    const have = out.get(key);
    if (!have) out.set(key, { ...t, other_names: [...t.other_names] });
    else {
      if (!have.stands_for) have.stands_for = t.stands_for;
      for (const n of t.other_names) if (!have.other_names.some((o) => boxKey(o) === boxKey(n))) have.other_names.push(n);
    }
  }
  return [...out.values()];
}

/** The check's medical notes, tidied: a note needs its text; changes need both ends. */
export function readNotes(v: unknown): MedicalNote[] {
  const out: MedicalNote[] = [];
  for (const n of Array.isArray(v) ? v : []) {
    const r = (n ?? {}) as Record<string, unknown>;
    const text = str(r.text);
    if (!text) continue;
    const kind = r.kind === 'wrong' || r.kind === 'missing' || r.kind === 'unclear' ? r.kind : 'unclear';
    const ch = (r.change ?? {}) as Record<string, unknown>;
    const ends = (x: unknown) => {
      const e = (x ?? {}) as Record<string, unknown>;
      return { cause: typeof e.cause === 'string' ? cleanText(e.cause) : '', effect: typeof e.effect === 'string' ? cleanText(e.effect) : '', e };
    };
    const add = (Array.isArray(ch.add) ? ch.add : [])
      .map(ends)
      .filter((a) => a.cause && a.effect && boxKey(a.cause) !== boxKey(a.effect))
      .map(({ cause, effect, e }) => ({ cause, effect, type: linkType(e.type), label: typeof e.label === 'string' ? cleanLabel(e.label) : '' }));
    const remove = (Array.isArray(ch.remove) ? ch.remove : []).map(ends).filter((a) => a.cause && a.effect).map(({ cause, effect }) => ({ cause, effect }));
    out.push({ text, kind, change: { add, remove } });
  }
  return out;
}

/** Reads the draft: its chart checked as any answer, with the summary, terms and steps it wrote first. */
export function readDraft(raw: unknown): { checked: Checked; draft: Draft } {
  const checked = checkExtraction(raw);
  const o = raw as Record<string, unknown>;
  return { checked, draft: { summary: str(o.summary), terms: readExtractedTerms(o.terms), progression: strList(o.progression), ...checked.extraction } };
}

/**
 * Reads the check's answer: its chart checked as any answer, what it fixed,
 * its terms and notes. A box the draft had and the check left out without
 * saying so in its fixes is listed among the problems.
 */
export function readCheck(raw: unknown, draft: Extraction): { checked: Checked; fixes: string[]; terms: ExtractedTerm[]; notes: MedicalNote[] } {
  const checked = checkExtraction(raw);
  const o = raw as Record<string, unknown>;
  const fixes = strList(o.fixes);
  const kept = new Set(checked.extraction.boxes.map((b) => boxKey(b.text)));
  const said = boxKey(fixes.join(' \n '));
  const dropped = draft.boxes
    .filter((b) => !kept.has(boxKey(b.text)) && !said.includes(boxKey(b.text)))
    .map((b) => `The check left out “${b.text}”, which the draft had.`);
  return { checked: { ...checked, problems: [...checked.problems, ...dropped] }, fixes, terms: readExtractedTerms(o.terms), notes: readNotes(o.notes) };
}

/**
 * Text → the chart's own term for it, where the text is what an existing
 * term stands for or one of its other names (ignoring capitals and spaces).
 * A text that is itself an existing term stays as it is.
 */
export function termMapper(existing: KnownTerm[]): (text: string) => string | undefined {
  const own = new Set(existing.map((t) => boxKey(t.text)));
  const to = new Map<string, string>();
  for (const t of existing) {
    for (const alt of [t.meaning ?? '', ...(t.other ?? [])]) {
      const k = boxKey(alt);
      if (k && !own.has(k) && !to.has(k)) to.set(k, t.text);
    }
  }
  return (text) => (text ? to.get(boxKey(text)) : undefined);
}

/**
 * The answer in the chart's own words: a box or label written as what an
 * existing term stands for, or as one of its other names, becomes that term,
 * so it is the same box as the one in the chart. Boxes that become the same
 * term are one box. `matched` lists each change, to show the user.
 */
export function mapToTerms(ex: Extraction, existing: KnownTerm[]): { extraction: Extraction; matched: { from: string; to: string }[] } {
  const find = termMapper(existing);
  const matched: { from: string; to: string }[] = [];
  const map = (text: string) => {
    const to = find(text);
    if (!to) return text;
    const from = collapse(text);
    if (!matched.some((m) => m.from === from && m.to === to)) matched.push({ from, to });
    return to;
  };
  const raw: Extraction = {
    title: ex.title,
    boxes: ex.boxes.map((b) => ({ ...b, text: map(b.text) })),
    connections: ex.connections.map((c) => ({ ...c, label: map(c.label) })),
  };
  if (!matched.length) return { extraction: ex, matched };
  return { extraction: checkExtraction(raw).extraction, matched };
}

/** The answer's terms and notes in the chart's own words, as `mapToTerms` does for the chart. */
export function termsInOwnWords(terms: ExtractedTerm[], notes: MedicalNote[], existing: KnownTerm[]): { terms: ExtractedTerm[]; notes: MedicalNote[] } {
  const find = termMapper(existing);
  const map = (t: string) => find(t) ?? t;
  return {
    terms: mergeTerms(terms.map((t) => ({ ...t, term: map(t.term) }))),
    notes: notes.map((n) => ({
      ...n,
      change: {
        add: n.change.add.map((a) => ({ ...a, cause: map(a.cause), effect: map(a.effect), label: map(a.label) })),
        remove: n.change.remove.map((r) => ({ cause: map(r.cause), effect: map(r.effect) })),
      },
    })),
  };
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

const FIRST_BOX = emptyChart().rows[0].boxes[0].text;

/** A chart with nothing in it yet (as New leaves it). */
export function isBlankChart(c: Chart): boolean {
  const boxes = c.rows.flatMap((r) => r.boxes);
  // The first box's text in whatever capitals the chart is written in.
  return !c.arrows.length && boxes.length <= 1 && boxes.every((b) => !b.text.trim() || b.text.trim().toLowerCase() === FIRST_BOX.toLowerCase());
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
 * so a box with the same text as one already there is that box. What the
 * answer's terms stand for, and their other names, fill in the chart's terms
 * where the user has not given them.
 */
export function applyExtraction(chart: Chart, ex: Extraction, mode: 'replace' | 'add', terms: ExtractedTerm[] = []): Applied {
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
  const named = !chart.name.trim() || isDefaultName(chart.name) || blank || mode === 'replace';
  const out: Chart = mergeTermInfo(named && ex.title ? { ...built, name: ex.title } : built, terms);
  const boxes = out.rows.flatMap((r) => r.boxes);
  return {
    chart: out,
    newBoxes: mode === 'replace' || blank ? boxes.length : boxes.filter((b) => !before.has(b.id)).length,
    newArrows: mode === 'replace' || blank ? out.arrows.length : out.arrows.filter((a) => !beforeArrows.has(a.id)).length,
    sharedBoxes: mode === 'replace' || blank ? 0 : ex.boxes.filter((b) => beforeKeys.has(boxKey(b.text))).length,
  };
}

/**
 * Makes a medical note's change through the chart's lines: its connections
 * to remove are taken out of their lines (a box left with no arrow stays, on
 * a line of its own), and its connections to add are added as lines, a new
 * term making a new box. A connection to add that is already there is drawn
 * again as the note gives it. `skipped` names the removals the chart does not
 * have. Returns the chart itself when nothing changes.
 */
export function applyNote(chart: Chart, note: MedicalNote): { chart: Chart; skipped: string[] } {
  const own = currentLines(chart);
  const parsed = parseNL(own.text);
  const toRemove = new Map(note.change.remove.map((r) => [pairKey(r.cause, r.effect), `${collapse(r.cause)} → ${collapse(r.effect)}`]));
  const redrawn = new Set(note.change.add.map((a) => pairKey(a.cause, a.effect)));
  const found = new Set<string>();
  const out: string[][] = own.text.split('\n').map((l) => [l]);
  const ends = new Map<number, string[]>();
  for (const l of parsed) {
    const gone = l.edges.filter((e) => {
      const k = pairKey(e.tail, e.head);
      if (toRemove.has(k)) found.add(k);
      return toRemove.has(k) || redrawn.has(k);
    });
    if (!gone.length) continue;
    ends.set(l.line, gone.flatMap((e) => [e.tail, e.head]));
    out[l.line] = l.edges.filter((e) => !gone.includes(e)).map((e) => nlLine(e.tail, e.head, e.kind ?? 'default', e.label ?? ''));
  }
  const skipped = [...toRemove].filter(([k]) => !found.has(k)).map(([, t]) => t);
  // Boxes the chart has keep their own spelling; the lines show a box as it is first written.
  const known = new Map(chart.rows.flatMap((r) => r.boxes.map((b) => [boxKey(b.text), b.text] as const)));
  const name = (t: string) => known.get(boxKey(t)) ?? t;
  const adds = note.change.add.map((a) => nlLine(name(a.cause), name(a.effect), KIND_OF[a.type], a.label));
  if (!found.size && !adds.length) return { chart, skipped };

  // A box whose arrows all went stays, on a line of its own where its arrow was.
  const still = new Set(parseNL([...out.flat(), ...adds].join('\n')).flatMap((l) => l.boxes.map(boxKey)));
  for (const [line, texts] of ends) {
    for (const t of texts) {
      if (still.has(boxKey(t))) continue;
      still.add(boxKey(t));
      out[line].push(nlBoxLine(t));
    }
  }
  const kept = out.flat();
  const text = [...kept, ...adds].join('\n');
  // An added arrow between two boxes the chart has level moves one of them, so it is drawn.
  const settings = { rows: own.rows, dirs: own.dirs, newBelow: own.newBelow };
  const built = buildFreeingRows(text, settings, chart, own.text, (line) => line >= kept.length).chart;
  return { chart: built ?? chart, skipped };
}
