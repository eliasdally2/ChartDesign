/**
 * Marks for what an AI answer changed: the boxes and arrows of the new chart
 * that the old one did not have, or had otherwise. A chart made again from an
 * answer has new ids, so boxes are matched by their text (ignoring capitals
 * and spaces) and arrows by the texts of their two boxes.
 */
import { boxKey } from './nl';
import type { Arrow, Box, Chart } from './types';

export interface Marks {
  /** Ids of boxes in the new chart. */
  boxes: string[];
  /** Ids of arrows in the new chart. */
  arrows: string[];
}

const allBoxes = (c: Chart): Box[] => [...c.rows.flatMap((r) => r.boxes), ...(c.sideBoxes ?? [])];

interface ArrowFacts {
  id: string;
  /** The two boxes' texts, sorted: the same pair whichever way the arrow points. */
  pair: string;
  /** What the arrow says: from which box to which, its type and its label. */
  says: string;
}

function facts(c: Chart): { boxes: Map<string, Box>; arrows: ArrowFacts[] } {
  const byId = new Map(allBoxes(c).map((b) => [b.id, b]));
  const boxes = new Map<string, Box>();
  // A box with no text (a new chart's first box) is nothing to mark or to count.
  for (const b of byId.values()) if (boxKey(b.text) && !boxes.has(boxKey(b.text))) boxes.set(boxKey(b.text), b);
  const arrows: ArrowFacts[] = [];
  for (const a of c.arrows) {
    const [from, to] = ends(a).map((id) => byId.get(id));
    if (!from || !to) continue;
    const [f, t] = [boxKey(from.text), boxKey(to.text)];
    arrows.push({ id: a.id, pair: [f, t].sort().join(' ↔ '), says: `${f} → ${t} ${a.kind} ${boxKey(a.label)}` });
  }
  return { boxes, arrows };
}

/** Cause and effect: an arrow pointing up runs from `to` to `from`. */
const ends = (a: Arrow): [string, string] => (a.up ? [a.to, a.from] : [a.from, a.to]);

interface Diff {
  marks: Marks;
  added: { boxes: number; arrows: number };
  changed: { boxes: number; arrows: number };
  removed: { boxes: number; arrows: number };
}

function diff(before: Chart, after: Chart): Diff {
  const old = facts(before);
  const now = facts(after);
  const marks: Marks = { boxes: [], arrows: [] };
  const out: Diff = { marks, added: { boxes: 0, arrows: 0 }, changed: { boxes: 0, arrows: 0 }, removed: { boxes: 0, arrows: 0 } };
  for (const [key, b] of now.boxes) {
    const was = old.boxes.get(key);
    if (!was) out.added.boxes++;
    else if ((was.category ?? '') !== (b.category ?? '')) out.changed.boxes++;
    else continue;
    marks.boxes.push(b.id);
  }
  for (const key of old.boxes.keys()) if (!now.boxes.has(key)) out.removed.boxes++;
  // An arrow is changed when one between the same two boxes no longer says what it said; otherwise it is new.
  const oldSays = new Set(old.arrows.map((a) => a.says));
  const nowSays = new Set(now.arrows.map((a) => a.says));
  const lost = old.arrows.filter((a) => !nowSays.has(a.says));
  const lostPairs = new Set(lost.map((a) => a.pair));
  const fresh = now.arrows.filter((a) => !oldSays.has(a.says));
  const freshPairs = new Set(fresh.map((a) => a.pair));
  for (const a of fresh) {
    if (lostPairs.has(a.pair)) out.changed.arrows++;
    else out.added.arrows++;
    marks.arrows.push(a.id);
  }
  out.removed.arrows = lost.filter((a) => !freshPairs.has(a.pair)).length;
  return out;
}

/** The boxes and arrows of `after` that `before` did not have, or had otherwise. */
export function diffMarks(before: Chart, after: Chart): Marks {
  return diff(before, after).marks;
}

const count = (n: number, one: string) => `${n} ${n === 1 ? one : one === 'box' ? 'boxes' : `${one}s`}`;
const both = (n: { boxes: number; arrows: number }) =>
  [n.boxes ? count(n.boxes, 'box') : '', n.arrows ? count(n.arrows, 'arrow') : ''].filter(Boolean).join(' and ');

/** What changed, in a few words: "Added 4 boxes, changed 1 arrow", or "No change". */
export function describeMarks(before: Chart, after: Chart): string {
  const d = diff(before, after);
  const parts = [
    ['added', both(d.added)],
    ['changed', both(d.changed)],
    ['removed', both(d.removed)],
  ]
    .filter(([, what]) => what)
    .map(([verb, what]) => `${verb} ${what}`);
  if (!parts.length) return 'No change';
  const text = parts.join(', ');
  return text[0].toUpperCase() + text.slice(1);
}
