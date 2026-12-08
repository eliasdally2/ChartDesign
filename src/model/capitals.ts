/**
 * Capital letters. Every text that names something in the chart is written in
 * one style, wherever it was written: Title Case (every word but the small
 * ones) or sentence case (only the first word). A word that starts small on
 * purpose is left as it is (cAMP, pH, α-cells, mg), as is a text the user
 * chose to keep as typed, in the form it was typed in. A word is judged once
 * it is finished, so a name being typed is not changed under the fingers.
 */
import { boxKey } from './nl';
import { LIST_LINE } from './textList';
import type { Arrow, Box, Chart, Row, SideChart } from './types';
import { ABBREVIATIONS, DOSE_WORDS, ELEMENTS, LOWER_START, MIXED_CASE, PROPER_NAMES, SMALL_WORDS, UNITS } from './words';

/** How chart texts are capitalized: every word but the small ones (Title Case), or only the first (sentence case). */
export type CaseStyle = 'title' | 'sentence';

/** A first word that starts with a small letter on purpose. */
export function keepsSmallStart(word: string): boolean {
  const w = word.replace(/[.,;:]+$/, '');
  const after = [...w].slice(1).join('');
  return /[\p{Lu}\p{N}]/u.test(after) || LOWER_START.has(w) || MIXED_CASE.has(w) || /^\p{Ll}(?:\.\p{Ll})+$/u.test(w) || isRate(w);
}

/** A rate of units written small, such as "mg/kg" or "ml/kg/h". */
const isRate = (w: string) => w.includes('/') && w.split('/').every((p) => UNITS.has(p));

/** A word after the first that stays small as typed: a unit after a number, a rate of units or a dose word. */
const keptSmall = (body: string, afterNumber: boolean) => (afterNumber && UNITS.has(body)) || DOSE_WORDS.has(body) || isRate(body);

/**
 * A unit, rate of units, dose word or dotted abbreviation (i.v.) that was
 * given a capital (as Title Case did before it knew them), with its small
 * letter back; null for any other word. One capital letter (2 L, 10 U/kg/h),
 * capitals typed inside (IU) and element symbols after a number (Mg 0.8) stay.
 */
function smallAgain(body: string, afterNumber: boolean): string | null {
  const was = body[0].toLowerCase() + body.slice(1);
  if (was === body) return null;
  if (/^\p{Lu}\.\p{Ll}/u.test(body)) return /^\p{Ll}(?:\.\p{Ll})+$/u.test(was) ? was : null;
  if (!/^\p{Lu}\p{Ll}/u.test(body)) return null;
  const lower = was.toLowerCase();
  if (lower.includes('/')) return lower.split('/').every((p) => UNITS.has(p)) ? was : null;
  if (ELEMENTS.has(body)) return null;
  return DOSE_WORDS.has(was) || (afterNumber && UNITS.has(lower)) ? was : null;
}

/**
 * The text with a capital first letter, when its first word is finished (a
 * space follows it, or `finished`), starts with a small Latin letter, does not
 * start small on purpose, and the text is not kept as typed.
 */
export function sentenceCase(text: string, finished: boolean, keep?: ReadonlySet<string>): string {
  const m = /^(\s*)(\S+)([\s\S]*)$/.exec(text);
  if (!m) return text;
  const [, lead, word, rest] = m;
  const first = [...word][0];
  if (!/^\p{Ll}/u.test(first) || !/^\p{Script=Latin}/u.test(first)) return text;
  if (!finished && !rest) return text;
  if (keepsSmallStart(word) || keep?.has(boxKey(text))) return text;
  return lead + first.toUpperCase() + word.slice(first.length) + rest;
}

/** A capital followed by small letters only: a word a style may have given its capital. */
const PLAIN_CAP = /^\p{Lu}\p{Ll}+$/u;

/** The word's letters without a possessive ending: "Cushing's" → "Cushing". */
const unpossessed = (part: string) => part.replace(/['’]s$/u, '');

/** A part of a word written as a plain capitalized word that is not a name or an element symbol the app knows. */
const lowerable = (part: string) => {
  const name = unpossessed(part);
  return PLAIN_CAP.test(name) && !ELEMENTS.has(name) && !PROPER_NAMES.has(name) && !PROPER_NAMES.has(part);
};

const lowerFirst = (part: string) => (lowerable(part) ? part[0].toLowerCase() + part.slice(1) : part);
const upperFirst = (part: string) => (/^\p{Ll}/u.test(part) ? part[0].toUpperCase() + part.slice(1) : part);

/** Whether a word ends a sentence: it ends in . ! or ? (before closing quotes or brackets) and is not an abbreviation. */
function endsSentence(word: string): boolean {
  const m = /^(.*?)[.!?]+["'”’)\]]*$/su.exec(word);
  const before = m?.[1].replace(/^[^\p{L}\p{N}]+/u, '');
  // A short word with full stops inside (i.v., s.c., q.d.s.) is an abbreviation too.
  return !!before && !ABBREVIATIONS.has(before.toLowerCase()) && !/^\p{L}(?:\.\p{L})+$/u.test(before);
}

/**
 * One word in the style: `first` for the text's first word and a word after
 * a sentence's end; `afterNumber` when the word before it is a number.
 */
function styleWord(word: string, first: boolean, style: CaseStyle, afterNumber = false): string {
  const [, lead, body, tail] = /^([^\p{L}\p{N}]*)([\s\S]*?)([^\p{L}\p{N}]*)$/u.exec(word)!;
  if (!body || !/^\p{Script=Latin}/u.test(body)) return word;
  const parts = body.split('-');
  if (/^\p{Lu}$/u.test(body) || keepsSmallStart(parts[0])) return word;
  // One small letter and a hyphen before a name with capitals or digits: t-PA, c-Myc, n-3.
  if (parts.length > 1 && /^\p{Ll}$/u.test(parts[0]) && keepsSmallStart(body)) return word;
  if (!first && keptSmall(body, afterNumber)) return word;
  const small = first ? null : smallAgain(body, afterNumber);
  if (small) return lead + small + tail;
  let next: string;
  if (first) next = [upperFirst(parts[0]), ...(style === 'sentence' ? parts.slice(1).map(lowerFirst) : parts.slice(1))].join('-');
  else if (style === 'sentence') next = parts.map(lowerFirst).join('-');
  else if (SMALL_WORDS.has(body.toLowerCase())) next = PLAIN_CAP.test(body) ? body.toLowerCase() : body;
  else next = [upperFirst(parts[0]), ...parts.slice(1)].join('-');
  return next === body ? word : lead + next + tail;
}

/**
 * The text in the style, word by word. A word is judged once it is finished
 * (a space follows it, or `finished`), so a word being typed is not changed
 * under the fingers. Words that start small on purpose (pH, cAMP, mg), have
 * capitals or digits inside (ACTH, IL-6, H₁) or are one capital letter (A, K)
 * are left as they are; so are names and element symbols the app knows when
 * sentence case makes the other words small.
 */
export function styleText(text: string, finished: boolean, style: CaseStyle, typing?: [number, number]): string {
  let first = true;
  let afterNumber = false;
  return text.replace(/\S+/g, (word: string, at: number) => {
    const isFirst = first;
    const isAfterNumber = afterNumber;
    const number = /\p{N}/u.test(word) && !/\p{L}/u.test(word);
    // A number before the first word, as in "(1) Check airway", leaves it the first.
    first = number ? isFirst || endsSentence(word) : endsSentence(word);
    afterNumber = number;
    const end = at + word.length;
    // The word the keys are going into (`typing`, the stretch just typed, or where letters were just deleted) waits too.
    const inTyping = !!typing && (typing[0] === typing[1] ? at <= typing[0] && end >= typing[0] : at < typing[1] && end > typing[0]);
    return (finished || end < text.length) && !inTyping ? styleWord(word, isFirst, style, isAfterNumber) : word;
  });
}

/**
 * Where `text` was just typed in: the stretch that differs from the text it
 * was a moment before (the one of `before` it shares the most with, at both
 * ends). Undefined when no text comes close.
 */
function typingIn(text: string, before: Iterable<string>): [number, number] | undefined {
  let best: [number, number] | undefined;
  let bestSame = 0;
  for (const was of before) {
    const most = Math.min(was.length, text.length);
    let head = 0;
    while (head < most && was[head] === text[head]) head++;
    let tail = 0;
    while (tail < most - head && was[was.length - 1 - tail] === text[text.length - 1 - tail]) tail++;
    if (head + tail > bestSame) {
      bestSame = head + tail;
      best = [head, text.length - tail];
    }
  }
  return best;
}

/** The text with the capitals a style could have given it taken back: every plain capitalized word made small, names and element symbols left. */
export function unstyle(text: string): string {
  return text.replace(/\S+/g, (word: string) => {
    const [, lead, body, tail] = /^([^\p{L}\p{N}]*)([\s\S]*?)([^\p{L}\p{N}]*)$/u.exec(word)!;
    const next = body.split('-').map(lowerFirst).join('-');
    return next === body ? word : lead + next + tail;
  });
}

/** The list with `f` applied to each item: the same list when no item changed. */
function mapSame<T>(list: T[], f: (x: T) => T): T[] {
  let out: T[] | undefined;
  list.forEach((x, i) => {
    const y = f(x);
    if (y !== x) (out ??= list.slice())[i] = y;
  });
  return out ?? list;
}

/**
 * The chart with `f` applied to every text that names something: its name,
 * box texts, labels of arrows and joined lines, label boxes, the flow charts
 * beside arrows, the typed list of terms, the terms with their meanings and
 * other names, and category names. Not the notes. The same chart when nothing
 * changed.
 */
export function mapChartTexts(chart: Chart, f: (text: string) => string, meaningOf: (text: string) => string = f): Chart {
  const box = <B extends Box>(b: B): B => {
    const text = f(b.text);
    const label = b.join && f(b.join.label);
    if (text === b.text && label === b.join?.label) return b;
    return { ...b, text, ...(b.join ? { join: { ...b.join, label: label! } } : {}) };
  };
  const rows = (list: Row[]) =>
    mapSame(list, (r) => {
      const boxes = mapSame(r.boxes, box);
      return boxes === r.boxes ? r : { ...r, boxes };
    });
  const side = (s: SideChart): SideChart => {
    const next = { ...s, rows: rows(s.rows), arrows: mapSame(s.arrows, arrow), ...(s.sideBoxes ? { sideBoxes: mapSame(s.sideBoxes, box) } : {}) };
    return next.rows === s.rows && next.arrows === s.arrows && next.sideBoxes === s.sideBoxes ? s : next;
  };
  function arrow(a: Arrow): Arrow {
    const label = f(a.label);
    const sideChart = a.sideChart && side(a.sideChart);
    if (label === a.label && sideChart === a.sideChart) return a;
    return { ...a, label, ...(sideChart ? { sideChart } : {}) };
  }

  const out: Chart = { ...chart, name: f(chart.name), rows: rows(chart.rows), arrows: mapSame(chart.arrows, arrow) };
  if (chart.sideBoxes) out.sideBoxes = mapSame(chart.sideBoxes, box);
  if (chart.textList !== undefined) {
    const list = chart.textList
      .split('\n')
      .map((line) => {
        const [, bullet = '', item] = LIST_LINE.exec(line)!;
        return bullet + f(item);
      })
      .join('\n');
    if (list !== chart.textList) out.textList = list;
  }
  if (chart.terms) {
    let changed = false;
    const terms: NonNullable<Chart['terms']> = {};
    for (const [key, info] of Object.entries(chart.terms)) {
      const k = f(key);
      const meaning = info.meaning === undefined ? undefined : meaningOf(info.meaning);
      const other = info.other && mapSame(info.other, f);
      if (k !== key || meaning !== info.meaning || other !== info.other) changed = true;
      terms[k] = { ...info, ...(meaning !== undefined ? { meaning } : {}), ...(other ? { other } : {}) };
    }
    if (changed) out.terms = terms;
  }
  if (chart.categories) {
    out.categories = mapSame(chart.categories, (c) => {
      const name = f(c.name);
      return name === c.name ? c : { ...c, name };
    });
  }
  const same = (Object.keys(out) as (keyof Chart)[]).every((k) => out[k] === chart[k]);
  return same ? chart : out;
}

/** Every text of the chart that names something. */
function textsOf(chart: Chart): Set<string> {
  const out = new Set<string>();
  mapChartTexts(chart, (t) => (out.add(t), t));
  return out;
}

/** The kept forms by key: the first of each key, as `readKeepCase` keeps them. */
function keptForms(chart: Chart): Map<string, string> {
  const forms = new Map<string, string>();
  for (const k of chart.keepCase ?? []) if (boxKey(k) && !forms.has(boxKey(k))) forms.set(boxKey(k), k);
  return forms;
}

/** Whether a text with these words is kept as typed. */
export function isKept(chart: Chart, text: string): boolean {
  return !!boxKey(text) && keptForms(chart).has(boxKey(text));
}

/**
 * The text with the capitals of the kept form, letter by letter, and its own
 * spaces, so a text being typed keeps the space just typed. The text as it is
 * when its letters are not the form's.
 */
function caseLike(text: string, form: string): string {
  const letters = [...form.replace(/\s+/g, '')];
  let i = 0;
  const out = [...text].map((ch) => (/\s/.test(ch) ? ch : (letters[i++] ?? ch))).join('');
  return i === letters.length && out.toLowerCase() === text.toLowerCase() ? out : text;
}

/**
 * A kept text follows its box (or its arrow's label) when it is edited, in the
 * list, on the chart or by renaming its term: the new text, as it was typed,
 * is kept, and the old one stops being kept once no text has it. A kept text
 * that comes back with other capitals only (an AI answer) is put back in its
 * kept form.
 */
export function carryKeepCase(before: Chart, after: Chart): Chart {
  if (!after.keepCase?.length) return after;
  const forms = keptForms(after);
  const old = new Map<string, string>();
  for (const r of before.rows) for (const b of r.boxes) old.set(b.id, b.text);
  for (const a of before.arrows) old.set(`label:${a.id}`, a.label);
  const moved = new Set<string>();
  const look = (id: string, text: string) => {
    const was = old.get(id);
    if (was === undefined || was === text) return;
    const from = boxKey(was);
    const to = boxKey(text);
    if (!from || !to || from === to || !forms.has(from) || forms.has(to)) return;
    forms.set(to, text.trim());
    moved.add(from);
  };
  for (const r of after.rows) for (const b of r.boxes) look(b.id, b.text);
  for (const a of after.arrows) look(`label:${a.id}`, a.label);
  if (!moved.size) return after;
  const used = new Set<string>();
  mapChartTexts(after, (t) => (used.add(boxKey(t)), t));
  return { ...after, keepCase: [...forms].filter(([k]) => used.has(k) || !moved.has(k)).map(([, form]) => form) };
}

/**
 * The chart with every name in the style (see `styleText`), every meaning with
 * its first letter capitalized (see `sentenceCase`), and every kept text in
 * its kept form; the same chart when nothing changes. With the chart `before`
 * the change, a kept text that was edited stays kept.
 */
export function capitalizeChart(chart: Chart, finished: boolean, before?: Chart, style: CaseStyle = 'title'): Chart {
  const c = before ? carryKeepCase(before, chart) : chart;
  const forms = keptForms(c);
  const keys = new Set(forms.keys());
  // A form with a capital is the text as typed; one without (or a key saved before forms were kept) takes back the style's capitals.
  const kept = (t: string, form: string) => (/\p{Lu}/u.test(form) ? caseLike(t, form) : unstyle(t));
  const of = (t: string, style: (t: string) => string) => {
    const form = forms.get(boxKey(t));
    return form === undefined ? style(t) : kept(t, form);
  };
  // While typing, the text being typed is the one the chart before did not have: its word under the keys waits.
  const had = before && !finished ? textsOf(before) : undefined;
  const name = (x: string) => styleText(x, finished, style, had && !had.has(x) ? typingIn(x, had) : undefined);
  return mapChartTexts(
    c,
    (t) => of(t, name),
    // A meaning is prose: only its first letter, in either style, so names in it keep their capitals.
    (t) => of(t, (x) => sentenceCase(x, finished, keys)),
  );
}

/** A saved list of texts kept as typed, keeping only strings, as written, each once by its key (the first one). */
export function readKeepCase(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const forms = keptForms({ keepCase: v.filter((k): k is string => typeof k === 'string') } as Chart);
  return forms.size ? [...forms.values()] : undefined;
}

/** Whether the app changed the capitals of what was typed: `shown` is `typed` in the style, finished or still being typed. */
export function wasCapitalized(typed: string, shown: string, style: CaseStyle): boolean {
  return shown !== typed && (shown === styleText(typed, true, style) || shown === styleText(typed, false, style));
}

/**
 * What the user has typed, after a change to a field that showed `shown`
 * while they had typed `typed` (the same letters, the app's capitals aside):
 * the keys just pressed, between what was typed before them. The field as it
 * is (`now`) when `typed` is not `shown` in other capitals.
 */
export function typedAfter(shown: string, typed: string, now: string): string {
  if (typed.length !== shown.length || typed.toLowerCase() !== shown.toLowerCase()) return now;
  let start = 0;
  while (start < shown.length && start < now.length && shown[start] === now[start]) start++;
  let end = 0;
  while (end < shown.length - start && end < now.length - start && shown[shown.length - 1 - end] === now[now.length - 1 - end]) end++;
  return typed.slice(0, start) + now.slice(start, now.length - end) + typed.slice(shown.length - end);
}

/**
 * Keeps every text with these words in `form` (by default the text with the
 * capitals a style gave it taken back), everywhere it stands, or lets the app
 * capitalize it again.
 */
export function setKeepCase(chart: Chart, text: string, keep: boolean, form: string = unstyle(text)): Chart {
  const key = boxKey(text);
  if (!key) return chart;
  const had = chart.keepCase ?? [];
  const others = had.filter((k) => boxKey(k) !== key);
  const kept = keep ? [...others, form.trim()] : others;
  if (!keep && kept.length === had.length) return chart;
  const { keepCase: _old, ...rest } = chart;
  const next: Chart = kept.length ? { ...rest, keepCase: kept } : rest;
  if (!keep) return next;
  return mapChartTexts(next, (t) => (boxKey(t) === key ? caseLike(t, form) : t));
}
