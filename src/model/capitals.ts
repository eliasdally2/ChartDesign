/**
 * Capital letters. Every text that names something in the chart starts with a
 * capital letter (sentence case: only its first letter), wherever it was
 * written. A first word that starts small on purpose is left as it is (cAMP,
 * pH, α-cells, mg), as is a text the user chose to keep as typed. The first
 * word is judged once it is finished, so a name being typed is not changed
 * under the fingers.
 */
import { boxKey } from './nl';
import { LIST_LINE } from './textList';
import type { Arrow, Box, Chart, Row, SideChart } from './types';
import { LOWER_START, MIXED_CASE } from './words';

/** A first word that starts with a small letter on purpose. */
export function keepsSmallStart(word: string): boolean {
  const w = word.replace(/[.,;:]+$/, '');
  const after = [...w].slice(1).join('');
  return /[\p{Lu}\p{N}]/u.test(after) || LOWER_START.has(w) || MIXED_CASE.has(w) || /^(?:e\.g|i\.e)$/.test(w);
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
export function mapChartTexts(chart: Chart, f: (text: string) => string): Chart {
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
      const meaning = info.meaning === undefined ? undefined : f(info.meaning);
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

/**
 * The text with its first letter small again, when that capital is one the
 * app could have made: not an acronym or a name with capitals inside (ACTH,
 * IL-6), which start that way however they are kept.
 */
function smallFirst(text: string): string {
  const m = /^(\s*)(\p{Lu})(\S*)([\s\S]*)$/u.exec(text);
  if (!m) return text;
  const [, lead, first, restOfWord, rest] = m;
  const word = first.toLowerCase() + restOfWord;
  if (!/^\p{Script=Latin}/u.test(first) || keepsSmallStart(word)) return text;
  return lead + word + rest;
}

/**
 * A kept text follows its box (or its arrow's label) when it is edited, in the
 * list, on the chart or by renaming its term: the new text is kept, and the
 * old one stops being kept once no text has it.
 */
export function carryKeepCase(before: Chart, after: Chart): Chart {
  const keys = after.keepCase;
  if (!keys?.length) return after;
  const old = new Map<string, string>();
  for (const r of before.rows) for (const b of r.boxes) old.set(b.id, b.text);
  for (const a of before.arrows) old.set(`label:${a.id}`, a.label);
  const moved: [string, string][] = [];
  const look = (id: string, text: string) => {
    const was = old.get(id);
    if (was === undefined || was === text) return;
    const from = boxKey(was);
    const to = boxKey(text);
    if (from && to && from !== to && keys.includes(from) && !keys.includes(to)) moved.push([from, to]);
  };
  for (const r of after.rows) for (const b of r.boxes) look(b.id, b.text);
  for (const a of after.arrows) look(`label:${a.id}`, a.label);
  if (!moved.length) return after;
  const used = new Set<string>();
  mapChartTexts(after, (t) => (used.add(boxKey(t)), t));
  const next = [...keys, ...moved.map(([, to]) => to).filter((to, i, all) => all.indexOf(to) === i)];
  return { ...after, keepCase: next.filter((k) => used.has(k) || !moved.some(([from]) => from === k)) };
}

/**
 * The chart with every name capitalized (see `sentenceCase`), and every kept
 * text with its first letter small; the same chart when nothing changes. With
 * the chart `before` the change, a kept text that was edited stays kept.
 */
export function capitalizeChart(chart: Chart, finished: boolean, before?: Chart): Chart {
  const c = before ? carryKeepCase(before, chart) : chart;
  const keep = new Set(c.keepCase ?? []);
  return mapChartTexts(c, (t) => (keep.has(boxKey(t)) ? smallFirst(t) : sentenceCase(t, finished, keep)));
}

/** A saved list of texts kept as typed, keeping only strings, each once by its key. */
export function readKeepCase(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const keys = [...new Set(v.filter((k): k is string => typeof k === 'string').map(boxKey).filter(Boolean))];
  return keys.length ? keys : undefined;
}

/** Whether the app capitalized what was typed: `shown` is `typed` with a capital first letter. */
export function wasCapitalized(typed: string, shown: string): boolean {
  return shown !== typed && shown === sentenceCase(typed, true);
}

/**
 * Keeps every text with these words as typed (its first letter small again,
 * everywhere it stands), or lets the app capitalize it again.
 */
export function setKeepCase(chart: Chart, text: string, keep: boolean): Chart {
  const key = boxKey(text);
  if (!key) return chart;
  const had = chart.keepCase ?? [];
  const keys = keep ? (had.includes(key) ? had : [...had, key]) : had.filter((k) => k !== key);
  const { keepCase: _old, ...rest } = chart;
  const next: Chart = keys.length ? { ...rest, keepCase: keys } : rest;
  if (!keep) return keys === had ? chart : next;
  return mapChartTexts(next, (t) => (boxKey(t) === key ? smallFirst(t) : t));
}
