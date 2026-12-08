/**
 * The writing check: finds slips in the chart's text (capitals, spacing,
 * repeated words, brackets, symbols, spelling of common and medical words)
 * and offers a fix for each. Built in, so it works offline; nothing is sent
 * anywhere. A fix changes only the stretch of text it was found in.
 */
import { normalize } from './graph';
import { boxKey, buildFromNL, nlInSync, nlSignature } from './nl';
import { findBox, isSideBox, updateArrow, updateBoxText, updateCategory, updateJoin } from './ops';
import { sideChartView, withSideChartView } from './sideChart';
import { renameTerm } from './terms';
import { LIST_LINE } from './textList';
import type { Chart, NaturalText } from './types';
import { ABBREVIATIONS, COMMON, FORMULAS, LOWER_START, MEDICAL, MISSPELLINGS, MIXED_CASE } from './words';

/** What a text is, which decides the rules that apply to it. */
export type TextKind = 'box' | 'label' | 'name' | 'list';

export type TextWhere =
  | { type: 'box'; id: string }
  | { type: 'arrow'; id: string }
  | { type: 'join'; id: string }
  | { type: 'category'; id: string }
  | { type: 'title' }
  | { type: 'list'; line: number }
  /** A text in the flow chart beside an arrow. */
  | { type: 'beside'; arrow: string; inner: { type: 'box' | 'arrow' | 'join'; id: string } }
  /** A term (written nowhere else in the chart), one of its other names, its meaning; `term` as the chart's terms hold it. */
  | { type: 'term'; term: string }
  | { type: 'other'; term: string; index: number }
  | { type: 'meaning'; term: string };

export interface TextItem {
  where: TextWhere;
  kind: TextKind;
  /** Where it is, for people: "Box in row 2". */
  place: string;
  text: string;
}

export type WritingRule =
  | 'spacing'
  | 'punctuation'
  | 'repeat'
  | 'capital'
  | 'sentence'
  | 'i'
  | 'case'
  | 'symbol'
  | 'bracket'
  | 'spelling'
  | 'stop';

export interface Finding {
  rule: WritingRule;
  /** The stretch replaced by `fix` (start === end: `fix` is inserted there). */
  start: number;
  end: number;
  fix: string;
  /** The stretch to show marked, when not the one replaced. */
  mark?: [number, number];
  message: string;
  /** The fix in a few words: “Heart”, remove the space, add “)”. */
  label: string;
  /** What Ignore remembers, so the same thing is not flagged again. */
  ignore: string;
}

export interface WritingIssue extends Finding {
  item: TextItem;
  /** Unique among the issues of one check. */
  key: string;
}

/* ---------- words ---------- */

const SUFFIXES: [string, string[]][] = [
  ['ies', ['y']],
  ['ied', ['y']],
  ['s', ['']],
  ['es', ['', 'e']],
  ['ed', ['', 'e']],
  ['d', ['']],
  ['ing', ['', 'e']],
  ['ly', ['']],
  ['er', ['', 'e']],
  ['ers', ['', 'e']],
  ['al', ['', 'e']],
  ['ic', ['', 'e']],
  ['ion', ['', 'e']],
  ['ions', ['', 'e']],
  ['ive', ['', 'e']],
  ['ity', ['', 'e']],
  ['ness', ['']],
];

const inList = (w: string) => COMMON.has(w) || MEDICAL.has(w);

/** True for a word in the lists, or one of their plurals and other endings. */
export function knownWord(word: string): boolean {
  const w = word.toLowerCase();
  if (inList(w)) return true;
  for (const [suf, adds] of SUFFIXES) {
    if (!w.endsWith(suf) || w.length - suf.length < 3) continue;
    const stem = w.slice(0, -suf.length);
    if (adds.some((a) => inList(stem + a))) return true;
    // stopped → stop
    if (stem.length > 3 && stem.at(-1) === stem.at(-2) && inList(stem.slice(0, -1))) return true;
  }
  return false;
}

/** British and American spellings of one word count as the same. */
const spellingFamily = (w: string) =>
  w
    .replace(/ae/g, 'e')
    .replace(/oe/g, 'e')
    .replace(/is(?=e|a|i)/g, 'iz')
    .replace(/our/g, 'or')
    .replace(/tre$/, 'ter')
    .replace(/troph/g, 'trop')
    .replace(/ph/g, 'f');

/** Edit distance counting a swap of two neighbouring letters as one edit, up to `max` (else max + 1). */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const rows: number[][] = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(rows[i - 1][j] + 1, row[j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, rows[i - 2][j - 2] + 1);
      row.push(v);
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    rows.push(row);
  }
  return rows[a.length][b.length];
}

let byFirst: Map<string, string[]> | null = null;

/** The medical term a long unknown word is most likely a slip for, if one stands out. */
export function nearMedical(word: string): string | null {
  const w = word.toLowerCase();
  if (w.length < 7 || knownWord(w)) return null;
  if (!byFirst) {
    byFirst = new Map();
    for (const m of MEDICAL) if (m.length >= 6) byFirst.set(m[0], [...(byFirst.get(m[0]) ?? []), m]);
  }
  // One slip only: two would take real words for others (translocation, translation).
  const max = 1;
  let best: string | null = null;
  let bestD = max + 1;
  let tie = false;
  for (const m of byFirst.get(w[0]) ?? []) {
    // Same first and last letter: plurals and other endings are never "slips".
    if (m.at(-1) !== w.at(-1)) continue;
    const d = distance(w, m, max);
    if (d > max) continue;
    if (spellingFamily(m) === spellingFamily(w)) return null;
    if (d < bestD) {
      best = m;
      bestD = d;
      tie = false;
    } else if (d === bestD && m !== best) tie = true;
  }
  return tie ? null : best;
}

/** `word` with the capitals of `like`: all caps, a first capital, or none. */
function withCase(like: string, word: string): string {
  if (like.length > 1 && like === like.toUpperCase() && /[A-Z]/.test(like)) return word.toUpperCase();
  if (/^[A-Z]/.test(like)) return word[0].toUpperCase() + word.slice(1);
  return word;
}

/* ---------- rules ---------- */

const TOKEN = /[\p{L}\p{N}µ]+/gu;

/** Every slip found in one text. */
export function checkText(text: string, kind: TextKind): Finding[] {
  const out: Finding[] = [];
  const add = (f: Omit<Finding, 'ignore'> & { ignore?: string }) =>
    out.push({ ...f, ignore: f.ignore ?? `${f.rule}|${text.slice(f.start, f.end).toLowerCase()}` });
  if (!text.trim()) return out;
  const lead = text.length - text.trimStart().length;
  const endOf = text.trimEnd().length;
  /** The words on each side of a stretch: what Ignore remembers for spacing, as other fixes may change the rest. */
  const around = (s: number, e: number) =>
    `${/[\p{L}\p{N}]*$/u.exec(text.slice(0, s))![0]}|${/^[\p{L}\p{N}]*/u.exec(text.slice(e))![0]}`.toLowerCase();
  /** The whole text, ignoring capitals and outer spaces. */
  const whole = text.trim().toLowerCase();

  /* spacing */
  if (kind !== 'list') {
    if (lead) add({ rule: 'spacing', start: 0, end: lead, fix: '', message: 'Space at the start', label: 'remove the space', ignore: `spacing|start|${whole}` });
    if (endOf < text.length)
      add({ rule: 'spacing', start: endOf, end: text.length, fix: '', message: 'Space at the end', label: 'remove the space', ignore: `spacing|end|${whole}` });
  }
  for (const m of text.matchAll(/[ \t]{2,}/g)) {
    if (m.index < lead || m.index >= endOf) continue;
    add({ rule: 'spacing', start: m.index, end: m.index + m[0].length, fix: ' ', message: 'Two spaces in a row', label: 'one space', ignore: `spacing|double|${around(m.index, m.index + m[0].length)}` });
  }
  for (const m of text.matchAll(/(?<=\S)[ \t]+(?=[,;:!?)\]]|\.(?![.\d]))/g)) {
    add({ rule: 'spacing', start: m.index, end: m.index + m[0].length, fix: '', message: 'Space before a punctuation mark', label: 'remove the space', ignore: `spacing|before|${around(m.index, m.index + m[0].length)}` });
  }
  for (const m of text.matchAll(/(?<=[([])[ \t]+(?=\S)/g)) {
    add({ rule: 'spacing', start: m.index, end: m.index + m[0].length, fix: '', message: 'Space after an opening bracket', label: 'remove the space', ignore: `spacing|bracket|${around(m.index, m.index + m[0].length)}` });
  }
  for (const m of text.matchAll(/(?<=[a-z])[,;](?=[a-z])/g)) {
    const at = m.index + 1;
    add({ rule: 'spacing', start: at, end: at, fix: ' ', mark: [m.index, at], message: `No space after the ${m[0] === ',' ? 'comma' : 'semicolon'}`, label: 'add a space', ignore: `spacing|after|${around(at, at)}` });
  }
  for (const m of text.matchAll(/(?<=[a-z]{2})\.(?=[A-Z][a-z])/g)) {
    const at = m.index + 1;
    add({ rule: 'spacing', start: at, end: at, fix: ' ', mark: [m.index, at], message: 'No space after the full stop', label: 'add a space', ignore: `spacing|after|${around(at, at)}` });
  }

  /* doubled punctuation */
  for (const m of text.matchAll(/([,;:])\1+|(?<!\.)\.\.(?!\.)/g)) {
    add({ rule: 'punctuation', start: m.index, end: m.index + m[0].length, fix: m[0][0], message: 'Punctuation mark typed twice', label: `one “${m[0][0]}”` });
  }

  /* repeated words */
  for (const m of text.matchAll(/(?<![\p{L}\p{N}])(\p{L}+)(\s+)\1(?![\p{L}\p{N}])/giu)) {
    add({ rule: 'repeat', start: m.index, end: m.index + m[0].length, fix: m[1], message: `“${m[1]}” twice in a row`, label: `one “${m[1]}”`, ignore: `repeat|${m[1].toLowerCase()}` });
  }

  /* capitals */
  const tokens = [...text.matchAll(TOKEN)].map((m) => ({ w: m[0], at: m.index }));
  const plainLower = (w: string) => /^[a-z]+$/.test(w) && !LOWER_START.has(w) && !MIXED_CASE.has(w);
  if (kind === 'box' || kind === 'name') {
    const first = tokens[0];
    const start = text.slice(lead);
    if (first && first.at === lead && plainLower(first.w) && !/^(?:e\.g|i\.e)\./.test(start)) {
      const cap = first.w[0].toUpperCase() + first.w.slice(1);
      add({ rule: 'capital', start: lead, end: lead + 1, fix: cap[0], mark: [lead, lead + first.w.length], message: 'Starts with a small letter', label: `“${cap}”`, ignore: `capital|${whole}` });
    }
  }
  for (const m of text.matchAll(/(?<=[.!?])(\s+)(\p{Ll}[\p{L}\p{N}]*)/gu)) {
    const dot = m.index - 1;
    if (text[dot] === '.') {
      const before = /[\p{L}.]+$/u.exec(text.slice(0, dot))?.[0] ?? '';
      if (!before || ABBREVIATIONS.has(before.toLowerCase().replace(/\.$/, '')) || text[dot - 1] === '.') continue;
      if (/^\p{L}$/u.test(before)) continue; // initials: "A. b"
    }
    const word = m[2];
    if (!plainLower(word)) continue;
    const at = m.index + m[1].length;
    const cap = word[0].toUpperCase() + word.slice(1);
    add({ rule: 'sentence', start: at, end: at + 1, fix: cap[0], mark: [at, at + word.length], message: 'Small letter after the end of a sentence', label: `“${cap}”`, ignore: `sentence|${around(m.index, at)}` });
  }
  for (const m of text.matchAll(/(?<![\p{L}\p{N}.])i(?=\s|[,;:!?]|$|'(?:m|ve|ll|d)\b)/gu)) {
    add({ rule: 'i', start: m.index, end: m.index + 1, fix: 'I', message: '“i” on its own is written “I”', label: '“I”', ignore: 'i' });
  }
  for (const { w, at } of tokens) {
    if (MIXED_CASE.has(w) || /\d/.test(w) || w.length < 3) continue;
    const lower = w.toLowerCase();
    let fix: string | null = null;
    if (/^[A-Z]{2}[a-z]{2,}$/.test(w) && knownWord(lower)) fix = w[0] + w.slice(1).toLowerCase();
    else if (/^[a-z]+[A-Z][A-Za-z]*$/.test(w) && knownWord(lower)) fix = at === lead && (kind === 'box' || kind === 'name') ? w[0].toUpperCase() + w.slice(1).toLowerCase() : lower;
    if (fix && fix !== w) add({ rule: 'case', start: at, end: at + w.length, fix, message: 'Capitals in the middle of the word', label: `“${fix}”`, ignore: `case|${w}` });
  }

  /* symbols */
  const symbol = (re: RegExp, fix: string, message: string, group = 0) => {
    for (const m of text.matchAll(re)) {
      const off = group ? m[0].indexOf(m[group]) : 0;
      const s = m.index + off;
      const e = s + m[group].length;
      add({ rule: 'symbol', start: s, end: e, fix, message, label: `“${fix}”`, ignore: `symbol|${m[group]}` });
    }
  };
  symbol(/<-+>/g, '↔', 'Arrow typed with keys');
  symbol(/(?<![<-])(?:-+>|=>)/g, '→', 'Arrow typed with keys');
  symbol(/<-+(?![->\d.])/g, '←', 'Arrow typed with keys');
  symbol(/>=/g, '≥', 'Use the symbol ≥');
  symbol(/<=(?!>)/g, '≤', 'Use the symbol ≤');
  symbol(/\+\/-|\+-(?=\s?\d)/g, '±', 'Use the symbol ±');
  symbol(/\d\s?(u)(?=(?:g|L|l|mol|M)\b)/g, 'µ', 'Micro is written µ', 1);
  symbol(/(?:^|\s)(\^)(?=\s?[A-Za-z])/g, '↑', 'Use the arrow ↑ for a rise', 1);
  for (const { w, at } of tokens) {
    const f = FORMULAS[w];
    if (f) add({ rule: 'symbol', start: at, end: at + w.length, fix: f, message: 'Chemical formula: numbers go below the line', label: `“${f}”`, ignore: `symbol|${w}` });
  }

  /* brackets */
  const open: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[') open.push(i);
    else if (c === ')' || c === ']') {
      const want = c === ')' ? '(' : '[';
      if (open.length && text[open[open.length - 1]] === want) open.pop();
      else if (!open.length) add({ rule: 'bracket', start: i, end: i + 1, fix: '', message: 'Bracket closed but never opened', label: `remove “${c}”`, ignore: `bracket|${whole}` });
    }
  }
  if (open.length) {
    const p = open[0];
    const close = text[p] === '(' ? ')' : ']';
    add({ rule: 'bracket', start: endOf, end: endOf, fix: close, mark: [p, p + 1], message: 'Bracket opened but never closed', label: `add “${close}” at the end`, ignore: `bracket|${whole}` });
  }

  /* a full stop at the end of a box or label: dictation adds one */
  if ((kind === 'box' || kind === 'label') && text[endOf - 1] === '.' && text[endOf - 2] !== '.') {
    const body = text.slice(lead, endOf - 1);
    const last = /[\p{L}.]+$/u.exec(body)?.[0] ?? '';
    const abbreviation = ABBREVIATIONS.has(last.toLowerCase().replace(/\.$/, '')) || /\.\p{L}$/u.test(last);
    if (!/[.!?]\s/.test(body) && !abbreviation) {
      add({ rule: 'stop', start: endOf - 1, end: endOf, fix: '', message: 'Full stop at the end (dictation often adds one)', label: 'remove the full stop', ignore: `stop|${whole}` });
    }
  }

  /* spelling */
  for (const { w, at } of tokens) {
    if (/\d/.test(w) || MIXED_CASE.has(w)) continue;
    const lower = w.toLowerCase();
    let fix: string | undefined = MISSPELLINGS[lower];
    if (!fix && w.length >= 7 && !(w === w.toUpperCase())) fix = nearMedical(lower) ?? undefined;
    if (!fix || fix === lower) continue;
    const right = withCase(w, fix);
    add({ rule: 'spelling', start: at, end: at + w.length, fix: right, message: `Spelling: “${right}”?`, label: `“${right}”`, ignore: `spelling|${lower}` });
  }

  // A misspelt word that also wants a capital gets one fix doing both.
  const spelt = new Map(out.filter((f) => f.rule === 'spelling').map((f) => [f.start, f]));
  const merged = out.filter((f) => {
    const sp = spelt.get(f.start);
    if (!sp || (f.rule !== 'capital' && f.rule !== 'sentence' && f.rule !== 'case')) return true;
    if (f.rule !== 'case') {
      sp.fix = sp.fix[0].toUpperCase() + sp.fix.slice(1);
      sp.label = `“${sp.fix}”`;
      sp.message = `Spelling and capital: “${sp.fix}”?`;
    }
    return false;
  });
  return merged.sort((a, b) => a.start - b.start || a.end - b.end);
}

/* ---------- the chart's text ---------- */

/** The texts of a flow chart beside an arrow: its boxes, label boxes, arrow labels and joined-line labels. */
function besideItems(chart: Chart): TextItem[] {
  const items: TextItem[] = [];
  for (const a of chart.arrows) {
    const sc = a.sideChart;
    if (!sc) continue;
    const at = (inner: { type: 'box' | 'arrow' | 'join'; id: string }, kind: TextKind, text: string) =>
      items.push({ where: { type: 'beside', arrow: a.id, inner }, kind, place: 'Beside an arrow', text });
    for (const r of sc.rows) for (const b of r.boxes) at({ type: 'box', id: b.id }, 'box', b.text);
    for (const s of sc.sideBoxes ?? []) at({ type: 'box', id: s.id }, 'box', s.text);
    for (const x of sc.arrows) if (x.label.trim()) at({ type: 'arrow', id: x.id }, 'label', x.label);
    for (const r of sc.rows) for (const b of r.boxes) if (b.join?.label.trim()) at({ type: 'join', id: b.id }, 'label', b.join.label);
  }
  return items;
}

/** The terms' texts: a term not written anywhere else in the chart, then each term's other names and meaning. */
function termItems(chart: Chart, written: TextItem[]): TextItem[] {
  const items: TextItem[] = [];
  const keys = new Set(written.map((i) => boxKey(i.where.type === 'list' ? LIST_LINE.exec(i.text)![2] : i.text)));
  for (const [term, info] of Object.entries(chart.terms ?? {})) {
    if (term.trim() && !keys.has(boxKey(term))) items.push({ where: { type: 'term', term }, kind: 'name', place: 'Term', text: term });
    (info.other ?? []).forEach((o, index) => {
      if (o.trim()) items.push({ where: { type: 'other', term, index }, kind: 'name', place: `Other name of “${term}”`, text: o });
    });
    if (info.meaning?.trim()) items.push({ where: { type: 'meaning', term }, kind: 'name', place: `Meaning of “${term}”`, text: info.meaning });
  }
  return items;
}

/** Every piece of text in the chart, in reading order. */
export function textItems(chart: Chart): TextItem[] {
  const items: TextItem[] = [];
  if (chart.name.trim()) items.push({ where: { type: 'title' }, kind: 'name', place: 'Chart title', text: chart.name });
  chart.rows.forEach((row, r) => {
    for (const b of row.boxes) {
      items.push({ where: { type: 'box', id: b.id }, kind: 'box', place: `Box in row ${r + 1}`, text: b.text });
    }
  });
  for (const a of chart.arrows) {
    if (a.label.trim()) items.push({ where: { type: 'arrow', id: a.id }, kind: 'label', place: 'Arrow label', text: a.label });
  }
  for (const row of chart.rows) {
    for (const b of row.boxes) {
      if (b.join?.label.trim()) items.push({ where: { type: 'join', id: b.id }, kind: 'label', place: 'Joined line label', text: b.join.label });
    }
  }
  for (const s of chart.sideBoxes ?? []) items.push({ where: { type: 'box', id: s.id }, kind: 'box', place: 'Label box', text: s.text });
  for (const k of chart.categories ?? []) {
    if (k.name.trim()) items.push({ where: { type: 'category', id: k.id }, kind: 'name', place: 'Category name', text: k.name });
  }
  (chart.textList ?? '').split('\n').forEach((line, i) => {
    if (line.trim()) items.push({ where: { type: 'list', line: i }, kind: 'list', place: 'Terms tab', text: line });
  });
  items.push(...besideItems(chart));
  items.push(...termItems(chart, items));
  return items;
}

/** One key for each place a text can be. */
export function whereKey(w: TextWhere): string {
  switch (w.type) {
    case 'title':
      return 'title';
    case 'list':
      return `list:${w.line}`;
    case 'beside':
      return `beside:${w.arrow}:${w.inner.type}:${w.inner.id}`;
    case 'term':
    case 'meaning':
      return `${w.type}:${w.term}`;
    case 'other':
      return `other:${w.term}:${w.index}`;
    default:
      return `${w.type}:${w.id}`;
  }
}

/** What Skip remembers for an issue: this one slip, in this one text, wherever the text stands. */
export const skipKey = (issue: WritingIssue) => `${issue.ignore}\n${issue.item.text}`;
/** What Skip remembers for a text's notation. */
export const notationSkipKey = (text: string) => `notation\n${text}`;

/** The issues in the chart's text, leaving out those ignored: by their kind of slip (Ignore, before), or for their text (Skip). */
export function checkChart(chart: Chart, ignored: ReadonlySet<string> = new Set()): WritingIssue[] {
  const out: WritingIssue[] = [];
  // A text kept as typed starts with a small letter on purpose.
  const kept = new Set((chart.keepCase ?? []).map(boxKey));
  for (const item of textItems(chart)) {
    checkText(item.text, item.kind).forEach((f, i) => {
      if (f.rule === 'capital' && kept.has(boxKey(item.text))) return;
      const issue: WritingIssue = { ...f, item, key: `${whereKey(item.where)}#${i}` };
      if (!ignored.has(f.ignore) && !ignored.has(skipKey(issue))) out.push(issue);
    });
  }
  return out;
}

export function textAt(chart: Chart, where: TextWhere): string | undefined {
  switch (where.type) {
    case 'title':
      return chart.name;
    case 'box':
      return findBox(chart, where.id)?.text;
    case 'arrow':
      return chart.arrows.find((a) => a.id === where.id)?.label;
    case 'join':
      return findBox(chart, where.id)?.join?.label;
    case 'category':
      return chart.categories?.find((k) => k.id === where.id)?.name;
    case 'list':
      return (chart.textList ?? '').split('\n')[where.line];
    case 'beside': {
      const view = sideChartView(chart, where.arrow);
      return view ? textAt(view, where.inner) : undefined;
    }
    case 'term':
      return Object.keys(chart.terms ?? {}).find((t) => t === where.term);
    case 'other':
      return chart.terms?.[where.term]?.other?.[where.index];
    case 'meaning':
      return chart.terms?.[where.term]?.meaning;
  }
}

/** The chart with the text at `where` changed; a term is renamed everywhere it stands. */
export function setTextAt(chart: Chart, where: TextWhere, text: string): Chart {
  switch (where.type) {
    case 'title':
      return { ...chart, name: text };
    case 'box':
      return updateBoxText(chart, where.id, text);
    case 'arrow':
      return updateArrow(chart, where.id, { label: text });
    case 'join':
      return updateJoin(chart, where.id, { label: text });
    case 'category':
      return updateCategory(chart, where.id, { name: text });
    case 'list': {
      const lines = (chart.textList ?? '').split('\n');
      lines[where.line] = text;
      return { ...chart, textList: lines.join('\n') };
    }
    case 'beside': {
      const view = sideChartView(chart, where.arrow);
      return view ? withSideChartView(chart, where.arrow, setTextAt(view, where.inner, text)) : chart;
    }
    case 'term':
      return renameTerm(chart, where.term, text);
    case 'other':
    case 'meaning': {
      const info = chart.terms?.[where.term];
      if (!info) return chart;
      const next =
        where.type === 'meaning' ? { ...info, meaning: text } : { ...info, other: (info.other ?? []).map((o, i) => (i === where.index ? text : o)) };
      return { ...chart, terms: { ...chart.terms, [where.term]: next } };
    }
  }
}

/**
 * Applies the fixes of these issues. An issue whose text has changed since it
 * was found is left alone, as is one overlapping a fix already made. The
 * natural language lines are patched to match when they were in step.
 */
export function fixIssues(chart: Chart, issues: WritingIssue[]): Chart {
  const groups = new Map<string, WritingIssue[]>();
  for (const i of issues) groups.set(whereKey(i.item.where), [...(groups.get(whereKey(i.item.where)) ?? []), i]);
  let next = chart;
  const changes: { where: TextWhere; from: string; to: string }[] = [];
  for (const list of groups.values()) {
    const where = list[0].item.where;
    const from = textAt(next, where);
    if (from === undefined || from !== list[0].item.text) continue;
    let text = from;
    let limit = Infinity;
    for (const i of [...list].sort((a, b) => b.start - a.start || b.end - a.end)) {
      if (i.end > limit) continue;
      text = text.slice(0, i.start) + i.fix + text.slice(i.end);
      limit = i.start;
    }
    if (text === from) continue;
    next = setTextAt(next, where, text);
    changes.push({ where, from, to: text });
  }
  return next === chart ? chart : patchLines(chart, next, changes);
}

/** Fixes everything the check finds (a few passes, as one fix can reveal another). */
export function fixAll(chart: Chart, ignored: ReadonlySet<string> = new Set()): Chart {
  let c = chart;
  for (let pass = 0; pass < 4; pass++) {
    const issues = checkChart(c, ignored);
    if (!issues.length) break;
    const next = fixIssues(c, issues);
    if (next === c) break;
    c = next;
  }
  return c;
}

/* ---------- keeping the natural language lines in step ---------- */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function replaceWhole(text: string, from: string, to: string): string {
  if (!from) return text;
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(from)}(?![\\p{L}\\p{N}])`, 'gu'), () => to);
}

/**
 * The lines name boxes and labels by their text: where the fix changed one,
 * change it in the lines too, if the lines then still build this chart.
 * Otherwise the lines are left as they were (the tab offers to rewrite them).
 */
function patchLines(before: Chart, after: Chart, changes: { where: TextWhere; from: string; to: string }[]): Chart {
  const nl = before.nl;
  if (!nl || !nlInSync(before)) return after;
  const shown = changes.filter((c) => c.where.type === 'arrow' || (c.where.type === 'box' && !isSideBox(before, c.where.id)));
  if (!shown.length) return after;
  let text = nl.text;
  let rows = nl.rows;
  let dirs = nl.dirs;
  for (const c of shown) {
    const from = c.from.trim();
    const to = c.to.trim();
    if (!from || !to) return after;
    text = replaceWhole(text, from, to);
    if (c.where.type === 'box') {
      const k0 = boxKey(from);
      const k1 = boxKey(to);
      if (rows) rows = Object.fromEntries(Object.entries(rows).map(([k, v]) => [k === k0 ? k1 : k, v]));
      if (dirs) dirs = Object.fromEntries(Object.entries(dirs).map(([k, v]) => [k.split(' → ').map((p) => (p === k0 ? k1 : p)).join(' → '), v]));
    }
  }
  const settings = { rows, dirs, newBelow: nl.newBelow };
  const built = buildFromNL(text, settings, after, nl.text).chart;
  const want = nlSignature(normalize(after));
  if (!built?.nl || nlSignature(normalize(built)) !== want) return after;
  const lines: NaturalText = { ...built.nl, sig: want };
  return { ...after, nl: lines };
}
