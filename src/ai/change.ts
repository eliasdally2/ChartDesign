/**
 * A change to the chart in a sentence ("make cortisol inhibit CRH"): the AI
 * answers with a short list of changes (add a box, rename, remove, set or
 * draw an arrow, move a box under another), made here through the list's own
 * operations. Boxes are named by their text, matched ignoring capitals and
 * spaces; a change naming a box the chart does not have is skipped.
 */
import { boxKey } from '../model/nl';
import { updateArrow, updateBoxText } from '../model/ops';
import { addChildItem, addItemAfter, addLink, moveUnder, outline, removeItem, setOwnArrow, type ArrowLook } from '../model/outline';
import type { Arrow, Chart } from '../model/types';
import { KIND_OF, type LinkType } from './extraction';

export type ChangeOp = 'add' | 'rename' | 'remove' | 'arrow' | 'move';

/** One change. Every field is present, empty when the change does not use it, so the schema can require them all. */
export interface ChartChange {
  op: ChangeOp;
  /** rename, remove, move: the box, by its text. */
  box: string;
  /** add: the new box's text; rename: the new text. */
  text: string;
  /** add, move: the box it goes under; empty for a new box at the top. */
  under: string;
  /** arrow: the cause. */
  from: string;
  /** arrow: the effect. */
  to: string;
  /** add, arrow: the arrow's type; empty to leave it as it is. */
  type: LinkType | '';
  /** add, arrow: the arrow's label; empty for none, or to leave it as it is. */
  label: string;
}

const OPS: ChangeOp[] = ['add', 'rename', 'remove', 'arrow', 'move'];
const TYPES: (LinkType | '')[] = ['plain', 'stimulates', 'inhibits', ''];
const FIELDS = ['op', 'box', 'text', 'under', 'from', 'to', 'type', 'label'];

export const CHANGE_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'One short plain sentence on what was changed, or on why nothing could be.' },
    changes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          op: { type: 'string', enum: OPS },
          box: { type: 'string', description: 'rename, remove, move: the box, by its text exactly as the chart writes it.' },
          text: { type: 'string', description: 'add: the new box’s text; rename: the new text.' },
          under: { type: 'string', description: 'add, move: the box it goes under, by its text; empty for a new box at the top.' },
          from: { type: 'string', description: 'arrow: the box the arrow comes from, the cause.' },
          to: { type: 'string', description: 'arrow: the box the arrow points to, the effect.' },
          type: { type: 'string', enum: TYPES, description: 'add, arrow: the arrow’s type; empty to leave it as it is.' },
          label: { type: 'string', description: 'add, arrow: the arrow’s label; empty for none, or to leave it as it is.' },
        },
        required: FIELDS,
        additionalProperties: false,
      },
    },
  },
  required: ['summary', 'changes'],
  additionalProperties: false,
};

const str = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** The answer's summary and changes; a change with an unknown op is left out. Throws on an answer with no list of changes. */
export function readChange(raw: unknown): { summary: string; changes: ChartChange[] } {
  const r = raw as { summary?: unknown; changes?: unknown } | null;
  if (!r || typeof r !== 'object' || !Array.isArray(r.changes)) throw new Error('it has no list of changes');
  const changes = r.changes.flatMap((x): ChartChange[] => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    if (!OPS.includes(o.op as ChangeOp)) return [];
    const type = TYPES.includes(o.type as LinkType) ? (o.type as LinkType | '') : '';
    return [{ op: o.op as ChangeOp, box: str(o.box), text: str(o.text), under: str(o.under), from: str(o.from), to: str(o.to), type, label: str(o.label) }];
  });
  return { summary: str(r.summary), changes };
}

/** The arrow's look from a change: its type and label where the change gives them. */
const lookOf = (ch: ChartChange): ArrowLook => ({ ...(ch.type ? { kind: KIND_OF[ch.type] } : {}), ...(ch.label ? { label: ch.label } : {}) });

/** The arrow from cause to effect, stored either way up. */
const arrowFrom = (c: Chart, cause: string, effect: string): Arrow | undefined =>
  c.arrows.find((a) => (a.up ? a.to === cause && a.from === effect : a.from === cause && a.to === effect));

/** Makes the changes in order. `skipped` says which could not be made, and why; the chart itself comes back when nothing changes. */
export function applyChanges(chart: Chart, changes: ChartChange[]): { chart: Chart; skipped: string[] } {
  let c = chart;
  const skipped: string[] = [];
  /** A box of the chart's rows by its text. */
  const find = (text: string): string | undefined => {
    const k = boxKey(text);
    if (!k) return undefined;
    for (const r of c.rows) for (const b of r.boxes) if (boxKey(b.text) === k) return b.id;
    return undefined;
  };
  /** The boxes named, or undefined (and a note in `skipped`) when one is not in the chart. */
  const need = (...names: string[]): string[] | undefined => {
    const ids = names.map(find);
    const i = ids.findIndex((id) => !id);
    if (i < 0) return ids as string[];
    skipped.push(names[i].trim() ? `“${names[i].trim()}” is not in the chart` : 'A change named no box');
    return undefined;
  };
  /** Sets the arrow from cause to effect, or draws it. An arrow the other way is left as it is: it says the opposite. */
  const arrow = (cause: string, effect: string, ch: ChartChange, names: [string, string]) => {
    const look = lookOf(ch);
    const has = arrowFrom(c, cause, effect);
    if (has) {
      if (look.kind || look.label) c = updateArrow(c, has.id, look);
      return;
    }
    const before = new Set(c.arrows.map((a) => a.id));
    const linked = addLink(c, cause, effect);
    const made = linked.arrows.find((a) => !before.has(a.id));
    if (!made) {
      skipped.push(`No arrow can go from “${names[0]}” to “${names[1]}”`);
      return;
    }
    c = look.kind || look.label ? updateArrow(linked, made.id, look) : linked;
  };
  for (const ch of changes) {
    if (ch.op === 'add') {
      const text = ch.text.trim();
      if (!text) {
        skipped.push('A box to add had no text');
        continue;
      }
      const parent = ch.under.trim() ? need(ch.under)?.[0] : null;
      if (parent === undefined) continue;
      const there = find(text);
      if (there) {
        if (parent && parent !== there) arrow(parent, there, ch, [ch.under, text]);
        continue;
      }
      if (parent) {
        const res = addChildItem(c, parent, text);
        const look = lookOf(ch);
        c = look.kind || look.label ? setOwnArrow(res.chart, res.boxId, look) : res.chart;
        continue;
      }
      const items = outline(c);
      const blank = items.length === 1 && !items[0].box.text.trim();
      const last = [...items].reverse().find((it) => it.depth === 0);
      c = blank || !last ? updateBoxText(c, items[0]?.box.id ?? '', text) : addItemAfter(c, last.box.id, text).chart;
    } else if (ch.op === 'rename') {
      const ids = need(ch.box);
      if (!ids) continue;
      if (!ch.text.trim()) skipped.push(`“${ch.box}” was to get no text`);
      else c = updateBoxText(c, ids[0], ch.text.trim());
    } else if (ch.op === 'remove') {
      const ids = need(ch.box);
      if (ids) c = removeItem(c, ids[0]);
    } else if (ch.op === 'arrow') {
      const ids = need(ch.from, ch.to);
      if (!ids) continue;
      if (ids[0] === ids[1]) skipped.push(`An arrow cannot go from “${ch.from}” to itself`);
      else arrow(ids[0], ids[1], ch, [ch.from, ch.to]);
    } else if (ch.op === 'move') {
      const ids = need(ch.box, ch.under);
      if (ids) c = moveUnder(c, ids[0], ids[1]);
    }
  }
  return { chart: c, skipped };
}
