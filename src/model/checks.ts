/**
 * The changes the checks offer, in one list: the writing check's fixes (built
 * in) and notation written as a textbook prints it (answers from the AI,
 * asked for elsewhere). Each change is one text as it will be; the user takes
 * them one by one, or all at once, before saving.
 */
import { applyFormatFixes, isFormatOnly, MAX_FORMAT_TEXTS, mayNeedFormatting } from '../ai/format';
import { isSideBox } from './ops';
import type { Chart } from './types';
import { checkChart, fixIssues, notationSkipKey, setTextAt, skipKey, textAt, textItems, whereKey, type TextItem, type TextWhere, type WritingIssue } from './writing';

export interface Change {
  /** Unique in one list. */
  key: string;
  source: 'writing' | 'notation';
  /** Where, and the text as it is. */
  item: TextItem;
  /** The whole text as it will be. */
  to: string;
  /** The changed stretch, in `to`. */
  mark: [number, number];
  message: string;
  /** What Skip stores. */
  skip: string;
  /** For a writing change: the issue it fixes. */
  issue?: WritingIssue;
}

/** A text → its notation corrected, or null when it is right as it is. */
export type NotationAnswers = ReadonlyMap<string, string | null>;

/** The writing issue as a change: its text with that one fix. */
function writingChange(issue: WritingIssue): Change {
  const text = issue.item.text;
  const to = text.slice(0, issue.start) + issue.fix + text.slice(issue.end);
  const delta = issue.fix.length - (issue.end - issue.start);
  const [m0, m1] = issue.mark ?? [issue.start, issue.end];
  const mark: [number, number] = [Math.min(m0, issue.start), Math.max(m1 >= issue.end ? m1 + delta : m1, issue.start + issue.fix.length)];
  return { key: `w:${issue.key}`, source: 'writing', item: issue.item, to, mark, message: issue.message, skip: skipKey(issue), issue };
}

/** The words that changed between two spellings of a text, in `to`: from the space before the first change to the space after the last. */
function changedWords(from: string, to: string): [number, number] {
  let head = 0;
  while (head < from.length && head < to.length && from[head] === to[head]) head++;
  let tail = 0;
  while (tail < from.length - head && tail < to.length - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++;
  let start = head;
  let end = to.length - tail;
  while (start > 0 && /\S/.test(to[start - 1])) start--;
  while (end < to.length && /\S/.test(to[end])) end++;
  return [start, end];
}

/** The text's notation answer as a change, when it changes the notation only and was not skipped. */
function notationChange(item: TextItem, notation: NotationAnswers, ignored: ReadonlySet<string>): Change | null {
  const to = notation.get(item.text);
  if (typeof to !== 'string' || to === item.text || !isFormatOnly(item.text, to) || ignored.has(notationSkipKey(item.text))) return null;
  const mark = changedWords(item.text, to);
  return {
    key: `n:${whereKey(item.where)}`,
    source: 'notation',
    item,
    to,
    mark,
    message: `Written as printed: “${to.slice(...mark)}”`,
    skip: notationSkipKey(item.text),
  };
}

/** Every change the checks offer, in reading order; a text's writing changes before its notation change. */
export function listChanges(chart: Chart, ignored: ReadonlySet<string>, notation: NotationAnswers): Change[] {
  const issues = new Map<string, WritingIssue[]>();
  for (const i of checkChart(chart, ignored)) issues.set(whereKey(i.item.where), [...(issues.get(whereKey(i.item.where)) ?? []), i]);
  const out: Change[] = [];
  for (const item of textItems(chart)) {
    for (const i of issues.get(whereKey(item.where)) ?? []) out.push(writingChange(i));
    const n = notationChange(item, notation, ignored);
    if (n) out.push(n);
  }
  return out;
}

/** Where a text of the main chart is, as the notation fixes name it, so a term's meaning moves to the new spelling. */
function spotOf(chart: Chart, where: TextWhere): string | null {
  if (where.type === 'box') return `${isSideBox(chart, where.id) ? 'side' : 'box'}:${where.id}`;
  if (where.type === 'arrow') return `label:${where.id}`;
  if (where.type === 'join') return `join:${where.id}`;
  return null;
}

/**
 * Makes each change whose text is still as it was listed, in one chart. Once
 * a text has been changed, the other changes to it are left out (they were
 * made for the text before). The chart itself when nothing is made.
 */
export function acceptChanges(chart: Chart, changes: Change[]): Chart {
  let next = chart;
  const done = new Set<string>();
  for (const c of changes) {
    const at = whereKey(c.item.where);
    if (done.has(at) || textAt(next, c.item.where) !== c.item.text) continue;
    if (c.source === 'writing' && c.issue) next = fixIssues(next, [c.issue]);
    else {
      const spot = spotOf(next, c.item.where);
      next = spot ? applyFormatFixes(next, [{ where: spot, from: c.item.text, to: c.to }]).chart : setTextAt(next, c.item.where, c.to);
    }
    done.add(at);
  }
  return next;
}

/**
 * Makes every change offered, and then those offered for the texts as
 * changed (a second slip in a text a fix changed), a few rounds at most. The
 * notation changes go first: their answers are for the texts as they are,
 * while the writing check finds its slips again in the changed texts. The
 * chart itself when there is nothing to make.
 */
export function acceptAll(chart: Chart, ignored: ReadonlySet<string>, notation: NotationAnswers): Chart {
  let next = chart;
  for (let round = 0; round < 8; round++) {
    const changes = listChanges(next, ignored, notation);
    const made = acceptChanges(next, [...changes.filter((c) => c.source === 'notation'), ...changes.filter((c) => c.source !== 'notation')]);
    if (made === next) break;
    next = made;
  }
  return next;
}

/** The texts to ask the AI about, in batches it takes: each that may hold notation, has no answer yet and was not skipped, once. */
export function textsToAsk(chart: Chart, notation: NotationAnswers, ignored: ReadonlySet<string>): string[][] {
  const texts = [
    ...new Set(
      textItems(chart)
        .map((i) => i.text)
        .filter((t) => t.trim() && mayNeedFormatting(t) && !notation.has(t) && !ignored.has(notationSkipKey(t))),
    ),
  ];
  const out: string[][] = [];
  for (let i = 0; i < texts.length; i += MAX_FORMAT_TEXTS) out.push(texts.slice(i, i + MAX_FORMAT_TEXTS));
  return out;
}
