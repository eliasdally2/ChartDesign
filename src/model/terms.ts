/**
 * The chart's terms: every text it uses (box texts, arrow labels, labels on
 * joined lines, label boxes), the text list's items it does not use yet, and
 * terms given a meaning. The same words, ignoring capitals and spaces, are one
 * term, as they are one box in the Lines. A term can say what it stands for
 * and list other names for the same thing; the AI is given them so it uses the
 * same words, and the app uses them to spot the same thing written differently.
 */
import { boxKey, buildFromNL, chartToNL } from './nl';
import { sameText } from './textList';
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

/** Every text the chart uses, in reading order: boxes row by row, then labels, then label boxes. */
function chartTexts(chart: Chart): string[] {
  const out: string[] = [];
  for (const r of chart.rows) for (const b of r.boxes) out.push(b.text);
  for (const r of chart.rows) for (const b of r.boxes) if (b.join) out.push(b.join.label);
  for (const a of chart.arrows) out.push(a.label);
  for (const s of chart.sideBoxes ?? []) out.push(s.text);
  return out.map(sameText).filter(Boolean);
}

/** A text-list line split into its bullet or number (kept as typed) and its item. */
const LIST_LINE = /^(\s*(?:[-*+•▪◦‣·–—]|\d{1,3}[.)])\s+)?(.*)$/;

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
  if (!duplicateTexts(chart).length) return chart;
  const { nl } = chartToNL(chart, { newBelow: chart.nl?.newBelow });
  return buildFromNL(nl.text, { rows: nl.rows, dirs: nl.dirs, newBelow: nl.newBelow }, chart, nl.text).chart ?? chart;
}

/**
 * Renames a term everywhere: box texts, labels, label boxes and the text
 * list, and moves its meaning. Renamed onto another term, the boxes join.
 */
export function renameTerm(chart: Chart, from: string, to: string): Chart {
  const name = sameText(to);
  const key = boxKey(from);
  if (!name || !key) return chart;
  const swap = (t: string) => (boxKey(t) === key ? name : t);
  let out: Chart = {
    ...chart,
    rows: chart.rows.map((r) => ({
      ...r,
      boxes: r.boxes.map((b) => ({ ...b, text: swap(b.text), ...(b.join ? { join: { ...b.join, label: swap(b.join.label) } } : {}) })),
    })),
    arrows: chart.arrows.map((a) => ({ ...a, label: swap(a.label) })),
    ...(chart.sideBoxes ? { sideBoxes: chart.sideBoxes.map((s) => ({ ...s, text: swap(s.text) })) } : {}),
    ...(chart.textList !== undefined
      ? {
          textList: chart.textList
            .split('\n')
            .map((line) => {
              const [, bullet = '', item] = LIST_LINE.exec(line)!;
              return boxKey(item) === key ? bullet + name : line;
            })
            .join('\n'),
        }
      : {}),
  };
  const moved = infoByKey(chart).get(key)?.info;
  if (moved) {
    // Onto another term with its own meaning: that meaning stays, the other names add up.
    const target = boxKey(name) !== key ? infoByKey(chart).get(boxKey(name))?.info : undefined;
    out = setTermInfo(setTermInfo(out, from, {}), name, {
      meaning: target?.meaning || moved.meaning,
      other: [...(target?.other ?? []), ...(moved.other ?? [])],
    });
  }
  return duplicateTexts(out).some((d) => d.key === boxKey(name)) ? joinSameText(out) : out;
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
