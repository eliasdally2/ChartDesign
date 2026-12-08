/**
 * The chart's terms: every text it uses (box texts, arrow labels, labels on
 * joined lines, label boxes), the text list's items it does not use yet, and
 * terms given a meaning. The same words, ignoring capitals and spaces, are one
 * term, as they are one box in the Lines. A term can say what it stands for
 * and list other names for the same thing; the AI is given them so it uses the
 * same words, and the app uses them to spot the same thing written differently.
 */
import { mapChartTexts } from './capitals';
import { chartTexts } from './kept';
import { boxKey, buildFreeingRows, chartToNL } from './nl';
import { LIST_LINE, sameText } from './textList';
import type { Chart, TermInfo } from './types';

export interface TermEntry {
  text: string;
  /** Lower case, spaces collapsed: terms with the same key are one term. */
  key: string;
  meaning: string;
  other: string[];
  /** Used in the chart (a box, a label or a label box). */
  used: boolean;
  /** Where it comes from: the chart, the typed list, or only its meaning. */
  source: 'chart' | 'list' | 'info';
}

/** A term as the AI and the matching need it: its words, meaning and other names. */
export interface KnownTerm {
  text: string;
  meaning?: string;
  other?: string[];
}

function infoByKey(chart: Chart): Map<string, { text: string; info: TermInfo }> {
  return new Map(Object.entries(chart.terms ?? {}).map(([text, info]) => [boxKey(text), { text, info }]));
}

export function termList(chart: Chart): TermEntry[] {
  const info = infoByKey(chart);
  const out: TermEntry[] = [];
  const seen = new Set<string>();
  const add = (raw: string, source: TermEntry['source']) => {
    const text = sameText(raw);
    const key = boxKey(text);
    if (!text || seen.has(key)) return;
    seen.add(key);
    const i = info.get(key)?.info;
    out.push({ text, key, meaning: i?.meaning ?? '', other: i?.other ?? [], used: source === 'chart', source });
  };
  for (const t of chartTexts(chart)) add(t, 'chart');
  for (const line of (chart.textList ?? '').split(/\r?\n/)) add(LIST_LINE.exec(line)![2], 'list');
  for (const { text } of info.values()) add(text, 'info');
  return out;
}

/** The chart with these meanings, or without the field when there are none. */
function withTerms(chart: Chart, terms: Record<string, TermInfo>): Chart {
  const { terms: _old, ...rest } = chart;
  return Object.keys(terms).length ? { ...rest, terms } : rest;
}

function cleanInfo(key: string, info: TermInfo): TermInfo | undefined {
  const meaning = sameText(info.meaning ?? '');
  const other: string[] = [];
  for (const o of info.other ?? []) {
    const t = sameText(o);
    if (t && boxKey(t) !== key && !other.some((x) => boxKey(x) === boxKey(t))) other.push(t);
  }
  if (!meaning && !other.length) return undefined;
  return { ...(meaning ? { meaning } : {}), ...(other.length ? { other } : {}) };
}

/** Sets what a term stands for and its other names; both empty removes them. */
export function setTermInfo(chart: Chart, text: string, info: TermInfo): Chart {
  const key = boxKey(text);
  if (!key) return chart;
  const terms: Record<string, TermInfo> = {};
  for (const [t, i] of Object.entries(chart.terms ?? {})) if (boxKey(t) !== key) terms[t] = i;
  const clean = cleanInfo(key, info);
  if (clean) terms[chartTexts(chart).find((t) => boxKey(t) === key) ?? sameText(text)] = clean;
  return withTerms(chart, terms);
}

/**
 * Fills in meanings and other names from an AI answer, for terms the chart
 * uses, where the user has not given them already.
 */
export function mergeTermInfo(chart: Chart, terms: { term: string; stands_for: string; other_names: string[] }[]): Chart {
  const used = new Set(chartTexts(chart).map(boxKey));
  let out = chart;
  for (const t of terms) {
    const key = boxKey(t.term);
    if (!used.has(key)) continue;
    const have = infoByKey(out).get(key)?.info ?? {};
    const meaning = have.meaning || (boxKey(t.stands_for) === key ? '' : t.stands_for);
    const other = have.other?.length ? have.other : t.other_names;
    out = setTermInfo(out, t.term, { meaning, other });
  }
  return out;
}

/** Saved meanings, keeping only entries in the expected shape. */
export function readTerms(v: unknown): Record<string, TermInfo> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: Record<string, TermInfo> = {};
  for (const [text, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const info = cleanInfo(boxKey(text), {
      meaning: typeof r.meaning === 'string' ? r.meaning : '',
      other: Array.isArray(r.other) ? r.other.filter((o): o is string => typeof o === 'string') : [],
    });
    if (info && sameText(text)) out[text] = info;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Texts used by more than one box: in the Lines (and so for the AI) they are one box. */
export function duplicateTexts(chart: Chart): { key: string; text: string; count: number }[] {
  const found = new Map<string, { key: string; text: string; count: number }>();
  for (const r of chart.rows) {
    for (const b of r.boxes) {
      const text = sameText(b.text);
      if (!text) continue;
      const key = boxKey(text);
      const f = found.get(key);
      if (f) f.count++;
      else found.set(key, { key, text, count: 1 });
    }
  }
  return [...found.values()].filter((f) => f.count > 1);
}

/**
 * Makes boxes with the same text one box, as the Lines do: the chart is
 * written as lines and built again, so arrows in and out of each are kept.
 */
export function joinSameText(chart: Chart): Chart {
  const dups = new Set(duplicateTexts(chart).map((d) => d.key));
  if (!dups.size) return chart;
  // The box that stays is the first with the text; arrows of the others are
  // pointed at it first, so they keep their ids, label boxes and line styles.
  const stays = new Map<string, string>();
  const alias = new Map<string, string>();
  for (const r of chart.rows) {
    for (const b of r.boxes) {
      const key = boxKey(b.text);
      if (!dups.has(key)) continue;
      const first = stays.get(key);
      if (first) alias.set(b.id, first);
      else stays.set(key, b.id);
    }
  }
  const base: Chart = { ...chart, arrows: chart.arrows.map((a) => ({ ...a, from: alias.get(a.from) ?? a.from, to: alias.get(a.to) ?? a.to })) };
  const { nl } = chartToNL(chart, { newBelow: chart.nl?.newBelow });
  // Rows kept from before can leave the joined box level with a box it has an arrow to.
  return buildFreeingRows(nl.text, { rows: nl.rows, dirs: nl.dirs, newBelow: nl.newBelow }, base, nl.text).chart ?? chart;
}

/** One place a term stands: a box, a joined line (by its box), an arrow's label, a label box or a text-list line. */
export type TermRef = { box: string } | { join: string } | { arrow: string } | { side: string } | { line: number };

/** Every place the term `text` stands now (the same words, ignoring capitals and spaces). */
export function termRefs(chart: Chart, text: string): TermRef[] {
  const key = boxKey(text);
  if (!key) return [];
  const is = (t: string) => boxKey(t) === key;
  const out: TermRef[] = [];
  for (const r of chart.rows) for (const b of r.boxes) if (is(b.text)) out.push({ box: b.id });
  for (const r of chart.rows) for (const b of r.boxes) if (b.join && is(b.join.label)) out.push({ join: b.id });
  for (const a of chart.arrows) if (is(a.label)) out.push({ arrow: a.id });
  for (const sb of chart.sideBoxes ?? []) if (is(sb.text)) out.push({ side: sb.id });
  (chart.textList ?? '').split('\n').forEach((line, i) => is(LIST_LINE.exec(line)![2]) && out.push({ line: i }));
  return out;
}

/**
 * Sets the text at exactly these places, as typed: while a name is typed in
 * Terms, the places it stood when typing began follow it, even when it passes
 * through another term's name on the way.
 */
export function setTermText(chart: Chart, refs: TermRef[], text: string): Chart {
  const ids = (k: 'box' | 'join' | 'arrow' | 'side') => new Set(refs.flatMap((r) => (k in r ? [(r as Record<string, string>)[k]] : [])));
  const box = ids('box');
  const join = ids('join');
  const arrow = ids('arrow');
  const side = ids('side');
  const lines = new Set(refs.flatMap((r) => ('line' in r ? [r.line] : [])));
  return {
    ...chart,
    rows: chart.rows.map((r) =>
      r.boxes.some((b) => box.has(b.id) || join.has(b.id))
        ? {
            ...r,
            boxes: r.boxes.map((b) => ({
              ...b,
              ...(box.has(b.id) ? { text } : {}),
              ...(b.join && join.has(b.id) ? { join: { ...b.join, label: text } } : {}),
            })),
          }
        : r,
    ),
    arrows: chart.arrows.map((a) => (arrow.has(a.id) ? { ...a, label: text } : a)),
    ...(chart.sideBoxes ? { sideBoxes: chart.sideBoxes.map((sb) => (side.has(sb.id) ? { ...sb, text } : sb)) } : {}),
    ...(chart.textList !== undefined && lines.size
      ? {
          textList: chart.textList
            .split('\n')
            .map((line, i) => (lines.has(i) ? (LIST_LINE.exec(line)![1] ?? '') + text : line))
            .join('\n'),
        }
      : {}),
  };
}

/**
 * Finishes renaming `from` to `to` once its places hold the new name: spaces
 * tidied, its meaning and "keep as typed" moved to the new name, and boxes
 * joined when it was renamed onto another term.
 */
export function finishRename(chart: Chart, from: string, to: string): Chart {
  const name = sameText(to);
  const key = boxKey(from);
  if (!name || !key) return chart;
  // Spaces typed around the name are tidied; nothing else changes, so a name that needs nothing keeps the chart as it is.
  let out = mapChartTexts(chart, (t) => (t !== name && sameText(t) === name ? name : t));
  const moved = infoByKey(chart).get(key)?.info;
  if (moved) {
    // Onto another term with its own meaning: that meaning stays, the other names add up.
    const target = boxKey(name) !== key ? infoByKey(chart).get(boxKey(name))?.info : undefined;
    out = setTermInfo(setTermInfo(out, from, {}), name, {
      meaning: target?.meaning || moved.meaning,
      other: [...(target?.other ?? []), ...(moved.other ?? [])],
    });
  }
  // A kept term stays kept under its new name, as it was typed.
  if (out.keepCase?.some((k) => boxKey(k) === key) && boxKey(name) !== key) {
    const others = out.keepCase.filter((k) => boxKey(k) !== key && boxKey(k) !== boxKey(name));
    out = { ...out, keepCase: [...others, name] };
  }
  return duplicateTexts(out).some((d) => d.key === boxKey(name)) ? joinSameText(out) : out;
}

/**
 * Renames a term everywhere: box texts, labels, label boxes and the text
 * list, and moves its meaning. Renamed onto another term, the boxes join.
 */
export function renameTerm(chart: Chart, from: string, to: string): Chart {
  if (!sameText(to) || !boxKey(from)) return chart;
  return finishRename(setTermText(chart, termRefs(chart, from), sameText(to)), from, to);
}

/**
 * Adds typed or pasted lines to the list as terms: bullets and numbers left
 * out, each once, and none that is already a term.
 */
export function addTerms(chart: Chart, lines: string): Chart {
  const have = new Set(termList(chart).map((t) => t.key));
  const add: string[] = [];
  for (const line of lines.split(/\r?\n/)) {
    const text = sameText(LIST_LINE.exec(line)![2]);
    const key = boxKey(text);
    if (!text || have.has(key)) continue;
    have.add(key);
    add.push(text);
  }
  if (!add.length) return chart;
  const list = (chart.textList ?? '').replace(/\s+$/, '');
  return { ...chart, textList: (list ? list + '\n' : '') + add.join('\n') };
}

/* ---------- suggestions while typing ---------- */

/** Where `k` starts a word of `text` (both lower case): at the start or after a space, hyphen or bracket. */
function startsAWord(text: string, k: string): boolean {
  for (let i = text.indexOf(k); i >= 0; i = text.indexOf(k, i + 1)) {
    if (i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1])) return true;
  }
  return false;
}

/**
 * Terms with a word that starts with what is typed (any case): those that
 * start with it, then those with it inside, then those found by what they
 * stand for or another name, used terms first in each. A term typed exactly
 * is left out: there is nothing to complete.
 */
export function suggestTerms(typed: string, terms: TermEntry[], limit = 6): TermEntry[] {
  const k = boxKey(typed);
  if (!k) return [];
  const found: { t: TermEntry; rank: number }[] = [];
  for (const t of terms) {
    if (t.key === k) continue;
    const byText = startsAWord(t.key, k);
    const byInfo = !byText && [t.meaning, ...t.other].some((x) => startsAWord(boxKey(x), k));
    // The term's own start first, then a word inside it, then its meaning or other names; used ones first in each.
    if (byText || byInfo) found.push({ t, rank: (t.key.startsWith(k) ? 0 : byText ? 2 : 4) + (t.used ? 0 : 1) });
  }
  return found
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((f) => f.t);
}

/** Letters and digits only, lower case: "Beta-cells." and "beta cells" read the same. */
const bare = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const wordsOf = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const GREEK = new Set(
  'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega'.split(' '),
);

/**
 * What tells two names of different things apart even when they are one
 * letter off: numbers (H1, H2), one-letter words such as Roman numerals or
 * vitamins (Angiotensin I, II; Vitamin D, E), and Greek letters (α-, β-cells).
 */
function markers(t: string): string {
  const out: string[] = [];
  for (const w of wordsOf(t)) {
    if (w.length === 1 || /^(?:ii|iii|iv|vi|vii|viii|ix)$/.test(w) || GREEK.has(w)) out.push(w);
    for (const d of w.match(/\d+/g) ?? []) out.push(d);
    for (const g of w.match(/[\u0370-\u03ff]/g) ?? []) out.push(g);
  }
  // Up or down, \u2295 or \u2296, and charges (Na+, HCO3-): opposites, or a different thing.
  const s = t.trim();
  for (const m of s.match(/[\u2191\u2193\u2295\u2296+\u207a\u2212\u207b]/gu) ?? []) out.push(m === '\u207a' ? '+' : m === '\u207b' ? '\u2212' : m);
  if (/^-|-$/.test(s)) out.push('\u2212');
  return out.sort().join(' ');
}

/** Word beginnings with opposite meanings: one letter or two apart, but never the same thing. */
const OPPOSITE_STARTS: [string, string][] = [
  ['hyper', 'hypo'],
  ['intra', 'inter'],
  ['endo', 'exo'],
  ['macro', 'micro'],
  ['brady', 'tachy'],
  ['hetero', 'homo'],
  ['ana', 'cata'],
  ['pre', 'post'],
  ['de', 're'],
  ['in', 'de'],
  ['in', 'ex'],
  ['af', 'ef'],
  ['ab', 'ad'],
  ['up', 'down'],
];
const opposite = (a: string, b: string) =>
  OPPOSITE_STARTS.some(([p, q]) => (a.startsWith(p) && b.startsWith(q)) || (a.startsWith(q) && b.startsWith(p))) ||
  // A negating a- or an- in front: asystole and systole.
  [`a${b}`, `an${b}`].includes(a) ||
  [`a${a}`, `an${a}`].includes(b);

/** Letters added, dropped, changed or swapped to get from one word to the other (at most `max` + 1 is reported). */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** The words of one name are a run of the other's words ("Blood glucose" in "High blood glucose"). */
function inside(a: string[], b: string[]): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length === long.length) return false;
  for (let i = 0; i + short.length <= long.length; i++) if (short.every((w, j) => long[i + j] === w)) return true;
  return false;
}

/**
 * A different term that what is typed looks like: its meaning or another
 * name for it; the same words with other capitals, punctuation, hyphens or a
 * plural s; or one word one letter off (two in a word of ten letters or
 * more) from a term of six letters or more. Never a term typed exactly, one
 * name inside another, a term still being typed, or names told apart by a
 * number, a one-letter word, a Greek letter, an up or down arrow, a sign or
 * charge, or opposite word beginnings (a negating a- or an- among them).
 */
export function nearTerm(typed: string, terms: TermEntry[]): { term: TermEntry; why: 'meaning' | 'other' | 'form' | 'typo' } | null {
  const k = boxKey(typed);
  if (!k || terms.some((t) => t.key === k)) return null;
  const meaning = terms.find((t) => t.meaning && boxKey(t.meaning) === k);
  if (meaning) return { term: meaning, why: 'meaning' };
  const other = terms.find((t) => t.other.some((o) => boxKey(o) === k));
  if (other) return { term: other, why: 'other' };

  const tb = bare(k);
  const tw = wordsOf(k);
  const tm = markers(k);
  const fair = terms.filter((t) => markers(t.key) === tm && !inside(tw, wordsOf(t.key)));
  const noS = (x: string) => (x.length > 3 ? x.replace(/s$/, '') : x);
  const form = fair.find((t) => bare(t.key) === tb || noS(bare(t.key)) === noS(tb));
  if (form) return { term: form, why: 'form' };

  let best: { term: TermEntry; d: number } | null = null;
  for (const t of fair) {
    const ww = wordsOf(t.key);
    if (bare(t.key).length < 6 || ww.length !== tw.length || bare(t.key).startsWith(tb)) continue;
    const diff = ww.map((w, i) => [tw[i], w] as const).filter(([a, b]) => a !== b);
    if (diff.length !== 1) continue;
    const [a, b] = diff[0];
    if (opposite(a, b)) continue;
    const max = b.length >= 10 ? 2 : 1;
    const d = editDistance(a, b, max);
    if (d <= max && (!best || d < best.d || (d === best.d && t.used && !best.term.used))) best = { term: t, d };
  }
  return best && { term: best.term, why: 'typo' };
}

/**
 * The terms apart from the text being typed in one field: a text only that
 * field uses is not a term of its own yet, so it is not matched against itself.
 */
export function termsBesides(chart: Chart, own: string): TermEntry[] {
  const key = boxKey(own);
  const list = termList(chart);
  const uses = chartTexts(chart).filter((t) => boxKey(t) === key).length;
  const listed = (chart.textList ?? '').split(/\r?\n/).some((line) => boxKey(LIST_LINE.exec(line)![2]) === key);
  if (uses !== 1 || listed || infoByKey(chart).has(key)) return list;
  return list.filter((t) => t.key !== key);
}

/** Removes a term the chart does not use: its text-list line and its meaning. */
export function deleteTerm(chart: Chart, text: string): Chart {
  const key = boxKey(text);
  if (!key || chartTexts(chart).some((t) => boxKey(t) === key)) return chart;
  let out = setTermInfo(chart, text, {});
  if (out.textList !== undefined) {
    out = {
      ...out,
      textList: out.textList
        .split('\n')
        .filter((line) => boxKey(LIST_LINE.exec(line)![2]) !== key)
        .join('\n'),
    };
  }
  return out;
}
