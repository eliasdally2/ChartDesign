import { indexChart } from './graph';
import type { Arrow, Chart } from './types';

/** Drawn arrows of `before` that are gone from `after` although both their boxes remain, in `before`'s order. */
export function lostArrows(before: Chart, after: Chart): Arrow[] {
  const kept = new Set(after.arrows.map((a) => a.id));
  const boxes = indexChart(after).boxById;
  return before.arrows.filter((a) => !a.hidden && !kept.has(a.id) && boxes.has(a.from) && boxes.has(a.to));
}

const label = (text: string | undefined) => {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return '(empty box)';
  return t.length > 30 ? `${t.slice(0, 29)}…` : t;
};

/** A plain sentence for the arrows a change removed, or null when it removed none. */
export function lostNotice(before: Chart, after: Chart): string | null {
  const lost = lostArrows(before, after);
  if (!lost.length) return null;
  const text = new Map(before.rows.flatMap((r) => r.boxes.map((b) => [b.id, b.text] as const)));
  const { rowOf } = indexChart(after);
  const n = lost.length;
  const pairs = lost
    .slice(0, 3)
    .map((a) => {
      const [tail, head] = a.up ? [a.to, a.from] : [a.from, a.to];
      return `${label(text.get(tail))} → ${label(text.get(head))}`;
    })
    .join(', ');
  const more = n > 3 ? ` and ${n - 3} more` : '';
  const level = lost.every((a) => rowOf.get(a.from) === rowOf.get(a.to))
    ? `; ${n === 1 ? 'they are' : 'their boxes are'} now on the same level`
    : '';
  return `${n === 1 ? '1 arrow went' : `${n} arrows went`}: ${pairs}${more}${level}.`;
}
