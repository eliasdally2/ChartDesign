/**
 * Natural language: a chart written as plain lines.
 *
 *   Insulin → (stimulate) Glucose uptake
 *   Insulin → (inhibit: gluconeogenesis) Hepatic glucose output
 *   Glucose uptake → Blood glucose falls
 *
 * One connection per line (or a chain: a → b → c). The same text is the same
 * box wherever it appears, whatever the order of the lines. `a → b` puts `a`
 * above `b`, unless `b` is already higher up than `a` (or pointing down would
 * close a loop of arrows): then `a` sits lower and the arrow points up.
 * `(stimulate)` after the arrow makes it green ⊕, `(inhibit)` red ⊖; text after
 * a colon is its label. A line with one text and no arrow is a box on its own.
 * Rows and directions can be set by hand for when the guess is wrong.
 */
import { arrowKey, indexChart, normalize } from './graph';
import { ARROW_COLORS, type Arrow, type ArrowKind, type Box, type Chart, type NaturalText, type SideBox } from './types';

/* ---------- reading lines ---------- */

/** Arrows people type; the first group points right, the second left. */
const ARROW_RE = /(<-->|<->|-->|->|—>|–>|=>|→|⟶|➔|➜|➝|➞|⇒|⟹|<--|<-|←|⟵|⇐)/;
const LEFT = new Set(['<--', '<-', '←', '⟵', '⇐']);
const BOTH = new Set(['<-->', '<->']);

const POSITIVE = new Set(
  'stimulate stimulates stimulated stimulating stimulation stimulatory stim activate activates activated activating activation promote promotes promotion enhance enhances increase increases induce induces positive pos plus green + ⊕'.split(' '),
);
const NEGATIVE = new Set(
  'inhibit inhibits inhibited inhibiting inhibition inhibitory inhib suppress suppresses block blocks decrease decreases reduce reduces negative neg minus red - − – ⊖'.split(' '),
);
const PLAIN = new Set(['default', 'black', 'plain', 'neutral']);

/**
 * Words that give an arrow its type when written in the line itself:
 * between two arrows ("a → stimulates → b") or right after one
 * ("a → leads to b"). A plain type word sets the type only; any other phrase
 * also becomes the arrow's label.
 */
const TYPE_ONLY: [string, ArrowKind][] = [
  ...'stimulate stimulates activate activates promote promotes enhance enhances induce induces upregulate upregulates + ⊕'
    .split(' ')
    .map((w) => [w, 'positive'] as [string, ArrowKind]),
  ...'inhibit inhibits suppress suppresses block blocks downregulate downregulates − ⊖'
    .split(' ')
    .map((w) => [w, 'negative'] as [string, ArrowKind]),
];
const LABELLED: [string, ArrowKind][] = [
  ...[
    'leads to', 'lead to', 'causes', 'cause', 'results in', 'result in', 'triggers', 'trigger', 'produces', 'produce',
    'increases', 'increase', 'raises', 'raise', 'gives rise to', 'give rise to', 'contributes to', 'contribute to', 'drives', 'drive',
  ].map((w) => [w, 'positive'] as [string, ArrowKind]),
  ...[
    'prevents', 'prevent', 'reduces', 'reduce', 'decreases', 'decrease', 'lowers', 'lower', 'impairs', 'impair',
    'opposes', 'oppose', 'counteracts', 'counteract', 'antagonises', 'antagonizes', 'limits',
  ].map((w) => [w, 'negative'] as [string, ArrowKind]),
];
/** Longest first, so "gives rise to" wins over a shorter phrase. */
const PHRASES = [...TYPE_ONLY.map(([w, k]) => ({ w, k, label: false })), ...LABELLED.map(([w, k]) => ({ w, k, label: true }))].sort(
  (p, q) => q.w.length - p.w.length,
);
/** At the start of a box's text these read as part of the text ("increase in heart rate"), so only verb forms count there. */
const NOT_AT_START = /^(?:of|in|on|at|and|or)\b/i;

/** A whole segment that is only a type word or phrase (or a bracket such as "(inhibit)"). */
function typeWord(seg: string): Modifier | null {
  const t = seg.trim();
  const br = /^\((.*)\)$/s.exec(t);
  if (br) return readModifier(br[1], false);
  const lower = t.toLowerCase().replace(/\s+/g, ' ');
  const p = PHRASES.find((x) => x.w === lower);
  if (!p) return null;
  return { kind: p.k, ...(p.label ? { label: t.replace(/\s+/g, ' ') } : {}) };
}

/**
 * A phrase typed in lower case at the start of the text after an arrow
 * ("leads to b"): the arrow's type (and label), and the box text after it.
 * Base forms that are also nouns ("increase") only count before more words
 * that do not continue a noun ("increase in …" stays a box).
 */
function leadingPhrase(seg: string): { mod: Modifier; rest: string } | null {
  const t = seg.trimStart();
  for (const p of PHRASES) {
    if (!t.startsWith(p.w) || !/\s/.test(t[p.w.length] ?? '')) continue;
    if (/^[+⊕−⊖]$/.test(p.w)) continue;
    const rest = t.slice(p.w.length).trim();
    if (!rest || NOT_AT_START.test(rest)) continue;
    // A one-word base form ("cause", "block") is a box's own text more often than not.
    if (!p.w.includes(' ') && !p.w.endsWith('s')) continue;
    return { mod: { kind: p.k, ...(p.label ? { label: p.w } : {}) }, rest };
  }
  return null;
}

export interface Modifier {
  kind?: ArrowKind;
  label?: string;
}

/**
 * Reads `(stimulate)`, `(inhibit: label)`, `(label: text)` and the like.
 * Returns null when the brackets are just part of a box's text. With
 * `kindOnly`, only a type word counts (used before an arrow, where box text
 * often ends in brackets).
 */
export function readModifier(inner: string, kindOnly: boolean): Modifier | null {
  const m = /^\s*([^:,]*?)\s*(?:[:,]\s*([\s\S]*?))?\s*$/.exec(inner);
  if (!m) return null;
  const word = m[1].toLowerCase();
  const label = m[2]?.trim();
  let kind: ArrowKind | undefined;
  if (POSITIVE.has(word)) kind = 'positive';
  else if (NEGATIVE.has(word)) kind = 'negative';
  else if (PLAIN.has(word)) kind = 'default';
  else if (kindOnly || !(word === '' || word === 'label') || !label) return null;
  return { ...(kind ? { kind } : {}), ...(label ? { label } : {}) };
}

/** A bracket group, allowing one level of brackets inside (a label may have some). */
const GROUP = String.raw`\(((?:[^()]|\([^()]*\))*)\)`;
const LEADING = new RegExp(String.raw`^\s*` + GROUP + String.raw`\s*`);
const TRAILING = new RegExp(String.raw`\s+` + GROUP + String.raw`\s*$`);

export interface NLEdgeText {
  /** Where the arrow starts and the box it points at, as written. */
  tail: string;
  head: string;
  kind?: ArrowKind;
  label?: string;
}

export interface NLLineText {
  /** 0-based line number in the text. */
  line: number;
  /** Box texts on the line, left to right, as written. */
  boxes: string[];
  edges: NLEdgeText[];
  error?: string;
}

/** Same box: case, spacing and line breaks do not matter. */
export const boxKey = (text: string) => collapse(text).toLowerCase();
const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();
export const pairKey = (tail: string, head: string) => `${boxKey(tail)} → ${boxKey(head)}`;

/** Splits the text into lines of boxes and connections. Blank lines and `//` comments are skipped. */
export function parseNL(text: string): NLLineText[] {
  const out: NLLineText[] = [];
  text.split('\n').forEach((raw, line) => {
    let s = raw.replace(/^\s*(?:[-*•‣◦]|\d+[.)])\s+/, '').trim();
    if (!s || s.startsWith('//')) return;
    s = s.replace(/[;,]\s*$/, '');
    // Text in double quotes is taken as it is: it may hold arrows and brackets.
    const quoted: string[] = [];
    s = s.replace(/"[^"]*"|“[^”]*”/g, (q) => `\u0000${quoted.push(q) - 1}\u0000`);
    const unquote = (t: string) => t.replace(/\u0000(\d+)\u0000/g, (_, i: string) => quoted[Number(i)]);
    const boxText = (t: string) => collapse(unquote(t).trim().replace(/^"([^"]*)"$|^“([^”]*)”$|^'([^']*)'$/, '$1$2$3'));
    const parts = s.split(ARROW_RE);
    if (parts.length === 1) {
      out.push({ line, boxes: [boxText(s)], edges: [] });
      return;
    }
    // parts: text, arrow, text, arrow, ..., text
    const segs: string[] = [];
    const arrows: string[] = [];
    const mods: Modifier[] = [];
    for (let i = 0; i < parts.length; i++) (i % 2 ? arrows : segs).push(parts[i]);
    for (let i = 0; i < arrows.length; i++) mods.push({});
    // "a → stimulates → b": a type word between two arrows that point the
    // same way is the arrow's type, not a box; the two arrows are one.
    for (let k = segs.length - 2; k >= 1; k--) {
      if (LEFT.has(arrows[k - 1]) !== LEFT.has(arrows[k]) || BOTH.has(arrows[k])) continue;
      const m = typeWord(unquote(segs[k]) === segs[k] ? segs[k] : '');
      if (!m) continue;
      segs.splice(k, 1);
      arrows.splice(k, 1);
      mods.splice(k, 1);
      mods[k - 1] = { ...m, ...(m.label !== undefined ? { label: collapse(m.label) } : {}) };
    }
    // "a → leads to b": the phrase is the arrow's type and label.
    for (let k = 1; k < segs.length; k++) {
      if (LEFT.has(arrows[k - 1]) || mods[k - 1].kind) continue;
      const lp = leadingPhrase(segs[k]);
      if (!lp) continue;
      mods[k - 1] = lp.mod;
      segs[k] = lp.rest;
    }
    const merge = (i: number, m: Modifier | null) => {
      if (!m) return false;
      mods[i] = { ...mods[i], ...m, ...(m.label !== undefined ? { label: collapse(unquote(m.label)) } : {}) };
      return true;
    };
    for (let k = 0; k < segs.length; k++) {
      let seg = segs[k];
      // Right after an arrow: (stimulate), (inhibit: label), (label: text).
      if (k > 0) {
        const lead = LEADING.exec(seg);
        if (lead && merge(k - 1, readModifier(lead[1], false))) seg = seg.slice(lead[0].length);
      }
      // Right before an arrow, or at the very end: only a type word counts.
      const trail = TRAILING.exec(seg);
      if (trail) {
        const target = k < arrows.length ? k : k - 1;
        if (target >= 0 && seg.length > trail[0].length && merge(target, readModifier(trail[1], true))) {
          seg = seg.slice(0, seg.length - trail[0].length);
        }
      }
      segs[k] = boxText(seg);
    }
    // A line that cannot be used still keeps its boxes, so a line being typed
    // ("a → ") does not drop "a" and its look for a moment.
    const named = segs.filter(Boolean);
    if (arrows.some((a) => BOTH.has(a))) {
      out.push({ line, boxes: named, edges: [], error: 'An arrow points one way only: write ← or →.' });
      return;
    }
    if (named.length < segs.length) {
      out.push({ line, boxes: named, edges: [], error: 'Write a box on both sides of each arrow.' });
      return;
    }
    const edges: NLEdgeText[] = arrows.map((a, i) => {
      const [tail, head] = LEFT.has(a) ? [segs[i + 1], segs[i]] : [segs[i], segs[i + 1]];
      return { tail, head, ...mods[i] };
    });
    const self = edges.find((e) => boxKey(e.tail) === boxKey(e.head));
    if (self) {
      out.push({ line, boxes: named, edges: [], error: `“${self.tail}” points at itself.` });
      return;
    }
    out.push({ line, boxes: segs, edges });
  });
  return out;
}

const BULLET_RE = /^\s*(?:[-*•‣◦]|\d+[.)])\s+/;

/**
 * What Enter does at the end of a line of connections: the next line starts
 * with the line's last box and its arrow ("a → b" gives "b → "), so a chain
 * is typed on without writing the box again. The arrow is written as the
 * line writes it, without its type or label; a bullet is kept, a number
 * counts on. Enter on a line that is only such a start takes it away again.
 * Null where Enter just breaks the line: in the middle of a line, or on a
 * line with no connection.
 */
export function continueLine(text: string, caret: number): { text: string; caret: number } | null {
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1;
  const lineEnd = text.indexOf('\n', caret) < 0 ? text.length : text.indexOf('\n', caret);
  if (text.slice(caret, lineEnd).trim()) return null;
  const line = text.slice(lineStart, caret);
  const bullet = BULLET_RE.exec(line)?.[0] ?? '';
  const body = line.slice(bullet.length);
  // The arrows written, leaving out any in quoted text.
  const parts = body.replace(/"[^"]*"|“[^”]*”/g, '""').split(ARROW_RE);
  if (parts.length === 3 && parts[0].trim() && !parts[2].trim()) {
    // Only "b → ": taken away, the line left empty.
    return { text: text.slice(0, lineStart) + text.slice(lineEnd), caret: lineStart };
  }
  const read = parseNL(line)[0];
  if (!read?.edges.length || parts.length < 3) return null;
  const arrow = parts[parts.length - 2];
  const number = /^(\s*)(\d+)([.)]\s+)$/.exec(bullet);
  const next = number ? `${number[1]}${Number(number[2]) + 1}${number[3]}` : bullet;
  const start = `${next}${writeBox(read.boxes[read.boxes.length - 1])} ${arrow} `;
  const kept = text.slice(0, caret).replace(/[ \t]+$/, '');
  return { text: `${kept}\n${start}${text.slice(lineEnd)}`, caret: kept.length + 1 + start.length };
}

/**
 * The box being typed where the cursor is: the text between the arrows
 * around it, without a bullet, an arrow phrase ("leads to") or a type in
 * brackets, as the lines read it. None inside brackets, on a `//` line, or
 * where there is no text yet.
 */
export function boxAtCaret(text: string, caret: number): { start: number; end: number; text: string } | null {
  const lineStart = text.lastIndexOf('\n', caret - 1) + 1;
  const lineEnd = text.indexOf('\n', caret) < 0 ? text.length : text.indexOf('\n', caret);
  const line = text.slice(lineStart, lineEnd);
  const at = caret - lineStart;
  if (line.trimStart().startsWith('//')) return null;
  let s = 0;
  let e = line.length;
  let after: string | null = null;
  for (const m of line.matchAll(new RegExp(ARROW_RE.source, 'g'))) {
    const ms = m.index!;
    const me = ms + m[0].length;
    if (me <= at) {
      s = me;
      after = m[0];
    } else if (ms >= at) {
      e = ms;
      break;
    } else return null;
  }
  if (after === null) {
    const bullet = /^\s*(?:[-*•‣◦]|\d+[.)])\s+/.exec(line);
    if (bullet) s = bullet[0].length;
  }
  if (at < s) return null;
  // Inside brackets: a label or type is being typed, not a box.
  let depth = 0;
  for (let i = s; i < at; i++) depth += line[i] === '(' ? 1 : line[i] === ')' ? -1 : 0;
  if (depth > 0) return null;
  let seg = line.slice(s, e);
  if (after !== null && !LEFT.has(after)) {
    const lp = leadingPhrase(seg);
    if (lp && lp.rest) {
      const start = s + seg.trimEnd().length - lp.rest.length;
      if (at < start) return null;
      s = start;
      seg = line.slice(s, e);
    }
  }
  if (after !== null) {
    const lead = LEADING.exec(seg);
    if (lead && readModifier(lead[1], false)) {
      s += lead[0].length;
      seg = line.slice(s, e);
    }
  }
  const trail = TRAILING.exec(seg);
  if (trail && s + trail.index >= at && readModifier(trail[1], true)) e = s + trail.index;
  while (s < e && /\s/.test(line[s])) s++;
  while (e > s && /\s/.test(line[e - 1])) e--;
  if (s === e || at < s) return null;
  return { start: lineStart + s, end: lineStart + e, text: line.slice(s, e) };
}

/* ---------- building a chart ---------- */

export type Dir = 'down' | 'up';

export interface NLEdgeInfo extends NLEdgeText {
  tailKey: string;
  headKey: string;
  /** The way it was set by hand, if it was. */
  forced?: Dir;
  /** The way it points in the chart; null when it could not be drawn, or runs sideways. */
  dir: Dir | null;
  /** It runs sideways, between a box and the box beside it. */
  level?: true;
  note?: string;
}

export interface NLLineInfo {
  line: number;
  /** Box texts on the line, as written. */
  boxes: string[];
  edges: NLEdgeInfo[];
  error?: string;
}

export interface NLBuild {
  /** Null when the lines hold no box at all (the chart is then left as it is). */
  chart: Chart | null;
  lines: NLLineInfo[];
  /** Row of every box (by key), counted from 0. */
  rowOf: Map<string, number>;
  rowCount: number;
  /** Text shown for each box key (as first written). */
  textOf: Map<string, string>;
}

export interface NLSettings {
  rows?: Record<string, number>;
  dirs?: Record<string, Dir>;
  /** A new box pointing at a box already in the chart goes below it, the arrow pointing up. */
  newBelow?: boolean;
}

/** Rows from "above" constraints: a box sits below everything that must be above it. */
function layer(nodes: string[], below: Map<string, Set<string>>, fixed: Map<string, number>): Map<string, number> {
  const preds = new Map<string, string[]>(nodes.map((n) => [n, []]));
  for (const [u, vs] of below) for (const v of vs) preds.get(v)!.push(u);
  // Topological order (the constraints never form a loop).
  const indeg = new Map(nodes.map((n) => [n, preds.get(n)!.length]));
  const order: string[] = [];
  const queue = nodes.filter((n) => indeg.get(n) === 0);
  while (queue.length) {
    const u = queue.shift()!;
    order.push(u);
    for (const v of below.get(u) ?? []) {
      indeg.set(v, indeg.get(v)! - 1);
      if (indeg.get(v) === 0) queue.push(v);
    }
  }
  const row = new Map<string, number>();
  for (const v of order) {
    const f = fixed.get(v);
    row.set(v, f ?? Math.max(0, ...preds.get(v)!.map((u) => row.get(u)! + 1)));
  }
  // A box nothing points into sits just above the first box it points at,
  // and any box moves up when a row set by hand below it leaves no room
  // (above the first row if need be: empty rows are closed up later).
  for (let i = order.length - 1; i >= 0; i--) {
    const v = order[i];
    const kids = [...(below.get(v) ?? [])];
    if (fixed.has(v) || !kids.length) continue;
    const limit = Math.min(...kids.map((k) => row.get(k)!)) - 1;
    row.set(v, preds.get(v)!.length ? Math.min(row.get(v)!, limit) : limit);
  }
  return row;
}

/** True when `to` can be reached from `from` along "above" constraints. */
function reaches(below: Map<string, Set<string>>, from: string, to: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length) {
    const u = stack.pop()!;
    if (u === to) return true;
    if (seen.has(u)) continue;
    seen.add(u);
    for (const v of below.get(u) ?? []) stack.push(v);
  }
  return false;
}

/**
 * Builds a chart from the lines, keeping what it can of `base`: a box with
 * the same text keeps its id, look, and joined-line label; an arrow between
 * the same two boxes keeps its id and label box, and takes its type and label
 * from its line. Boxes and arrows the lines do not mention are left out.
 * `prevText` (the lines the base was built from) lets a box whose text was
 * just edited on its line keep its look.
 *
 * Lines put a box beside another only where the base already has it there:
 * the sideways arrow between the two is kept while both are in one row and a
 * line joins them, and it points the way that line does.
 */
export function buildFromNL(text: string, settings: NLSettings, base: Chart, prevText?: string): NLBuild {
  const parsed = parseNL(text);
  const textOf = new Map<string, string>();
  const nodes: string[] = [];
  const see = (t: string) => {
    const k = boxKey(t);
    if (!textOf.has(k)) {
      textOf.set(k, t);
      nodes.push(k);
    }
    return k;
  };
  const lines: NLLineInfo[] = parsed.map((p) => ({
    line: p.line,
    boxes: p.boxes.map((t) => (see(t), t)),
    edges: p.edges.map((e) => {
      const forced = settings.dirs?.[pairKey(e.tail, e.head)];
      return { ...e, tailKey: boxKey(e.tail), headKey: boxKey(e.head), dir: null, ...(forced ? { forced } : {}) };
    }),
    ...(p.error ? { error: p.error } : {}),
  }));

  const fixed = new Map<string, number>();
  for (const k of nodes) {
    const r = settings.rows?.[k];
    if (typeof r === 'number' && r >= 0) fixed.set(k, Math.floor(r));
  }

  // 1. Which way each connection points, line by line. "above" holds the
  //    constraints so far: u → v means u sits above v.
  const above = new Map<string, Set<string>>();
  const comp = new Map<string, string>(nodes.map((n) => [n, n]));
  const find = (n: string): string => (comp.get(n) === n ? n : find(comp.get(n)!));
  /** Per pair of boxes, the line of the arrow each way (keyed by its tail). */
  const seenPair = new Map<string, Map<string, number>>();
  const kept: NLEdgeInfo[] = [];
  /** True when the box is already joined to others by earlier lines. */
  const joined = (k: string) => nodes.some((n) => n !== k && find(n) === find(k));
  for (const L of lines) {
    for (const e of L.edges) {
      // Two boxes have one arrow each way at most: the second runs back around the outside.
      const pk = [e.tailKey, e.headKey].sort().join('\u0000');
      const ways = seenPair.get(pk) ?? new Map<string, number>();
      const same = ways.get(e.tailKey);
      if (same !== undefined) {
        e.note = `Already on line ${same + 1}: two boxes have one arrow each way at most.`;
        continue;
      }
      ways.set(e.tailKey, L.line);
      seenPair.set(pk, ways);
      const downLoops = reaches(above, e.headKey, e.tailKey);
      const upLoops = reaches(above, e.tailKey, e.headKey);
      let dir: Dir;
      if (e.forced && !(e.forced === 'down' ? downLoops : upLoops)) dir = e.forced;
      else if (downLoops) dir = 'up';
      else if (upLoops) dir = 'down';
      else {
        const rows = layer(nodes, above, fixed);
        // Already higher up than the box it comes from (through other lines,
        // or a row set by hand): point up to it. A box set by hand in the
        // row of the box it comes from stays there, and the arrow points up.
        const placed = find(e.tailKey) === find(e.headKey) || fixed.has(e.tailKey) || fixed.has(e.headKey);
        const tr = rows.get(e.tailKey)!;
        const hr = rows.get(e.headKey)!;
        const pinnedLevel = tr === hr && fixed.has(e.headKey) && !fixed.has(e.tailKey);
        if (placed) dir = tr > hr || pinnedLevel ? 'up' : 'down';
        // A new box pointing at one already in the chart: above it (a cause),
        // or below it with the arrow pointing up (feedback), as set.
        else dir = settings.newBelow && joined(e.headKey) && !joined(e.tailKey) ? 'up' : 'down';
      }
      if (e.forced && e.forced !== dir) e.note = `It cannot point ${e.forced} here: other lines already put these boxes the other way round.`;
      const [u, v] = dir === 'down' ? [e.tailKey, e.headKey] : [e.headKey, e.tailKey];
      if (!above.has(u)) above.set(u, new Set());
      above.get(u)!.add(v);
      comp.set(find(u), find(v));
      e.dir = dir;
      kept.push(e);
    }
  }

  // 2. Rows: constraints plus rows set by hand, then empty rows closed up.
  const raw = layer(nodes, above, fixed);
  const used = [...new Set(raw.values())].sort((a, b) => a - b);
  const rowOf = new Map([...raw].map(([k, r]) => [k, used.indexOf(r)]));
  for (const e of kept) {
    const tr = rowOf.get(e.tailKey)!;
    const hr = rowOf.get(e.headKey)!;
    if (tr === hr) {
      e.dir = null;
      e.note = `Both boxes are in row ${tr + 1}: an arrow joins different rows. Change one box's row.`;
    } else {
      const dir: Dir = tr < hr ? 'down' : 'up';
      if (dir !== e.dir) e.note = `Points ${dir}: the rows set by hand put “${e.tail}” ${dir === 'up' ? 'below' : 'above'} “${e.head}”.`;
      e.dir = dir;
    }
  }
  const result = { lines, rowOf, rowCount: used.length, textOf };
  if (!nodes.length) return { chart: null, ...result };

  // 3. The chart, reusing what the base chart has for the same boxes and arrows.
  const old = normalize(base);
  const oldBoxes = old.rows.flatMap((r) => r.boxes);
  const oldByKey = new Map<string, Box>();
  for (const b of oldBoxes) if (!oldByKey.has(boxKey(b.text))) oldByKey.set(boxKey(b.text), b);
  const oldPos = new Map<string, number>();
  old.rows.forEach((r, ri) => r.boxes.forEach((b, i) => oldPos.set(b.id, ri * 10000 + i)));

  // A box renamed on its line keeps its look: same line, same place, old text gone.
  const renamed = new Map<string, Box>();
  if (prevText !== undefined) {
    const prev = parseNL(prevText);
    const at = (ls: NLLineText[]) => new Map(ls.flatMap((l) => l.boxes.map((t, i) => [`${l.line}:${i}`, boxKey(t)] as const)));
    const before = at(prev);
    const now = at(parsed);
    const stillUsed = new Set(nodes);
    for (const [pos, k] of now) {
      const was = before.get(pos);
      if (!was || was === k || oldByKey.has(k) || stillUsed.has(was) || renamed.has(k)) continue;
      const box = oldByKey.get(was);
      if (box && ![...renamed.values()].includes(box)) renamed.set(k, box);
    }
  }

  const taken = new Set<string>();
  for (const r of old.rows) taken.add(r.id);
  for (const b of oldBoxes) taken.add(b.id);
  for (const a of old.arrows) taken.add(a.id);
  for (const s of old.sideBoxes ?? []) taken.add(s.id);
  const fresh = (prefix: string) => {
    let n = 1;
    while (taken.has(`${prefix}${n}`)) n++;
    taken.add(`${prefix}${n}`);
    return `${prefix}${n}`;
  };

  const idOf = new Map<string, string>();
  const boxes: Box[] = nodes.map((k) => {
    const t = textOf.get(k)!;
    const was = oldByKey.get(k) ?? renamed.get(k);
    if (!was) {
      const box: Box = { id: fresh('n'), text: t, style: {} };
      idOf.set(k, box.id);
      return box;
    }
    idOf.set(k, was.id);
    // Keep the box's own line breaks when only spacing differs.
    return collapse(was.text) === t ? was : { ...was, text: t };
  });
  const rowsOut: Box[][] = Array.from({ length: used.length }, () => []);
  const appear = new Map(nodes.map((k, i) => [k, i]));
  nodes.forEach((k, i) => rowsOut[rowOf.get(k)!].push(boxes[i]));
  for (const list of rowsOut) {
    list.sort((p, q) => (oldPos.get(p.id) ?? 1e9 + appear.get(boxKey(p.text))!) - (oldPos.get(q.id) ?? 1e9 + appear.get(boxKey(q.text))!));
  }

  // An arrow keeps its id (and so its label boxes and line style) when the
  // same two boxes are joined the same way, or failing that either way.
  const oldExact = new Map(old.arrows.map((a) => [arrowKey(a), a]));
  const oldPair = new Map<string, Arrow>();
  for (const a of old.arrows) {
    for (const k of [`${a.from}|${a.to}`, `${a.to}|${a.from}`]) if (!oldPair.has(k)) oldPair.set(k, a);
  }
  const reused = new Set<string>();
  for (const e of kept) {
    if (!e.dir) continue;
    const t = idOf.get(e.tailKey)!;
    const h = idOf.get(e.headKey)!;
    const [from, to] = e.dir === 'down' ? [t, h] : [h, t];
    const was = oldExact.get(arrowKey({ from, to, up: e.dir === 'up' }));
    if (was) reused.add(was.id);
  }
  const pairOf = (p: string, q: string) => [p, q].sort().join('|');
  const oldBeside = new Map([...indexChart(old).placedBy.values()].map((a) => [pairOf(a.from, a.to), a]));
  const oldArrow = (from: string, to: string, up: boolean) => {
    const exact = oldExact.get(arrowKey({ from, to, up }));
    if (exact) return exact;
    const pair = oldPair.get(`${from}|${to}`);
    if (!pair || reused.has(pair.id)) return undefined;
    reused.add(pair.id);
    return pair;
  };
  const arrows: Arrow[] = [];
  for (const e of kept) {
    const t = idOf.get(e.tailKey)!;
    const h = idOf.get(e.headKey)!;
    if (!e.dir) {
      // Two boxes of one row: the arrow that holds one beside the other stays, once.
      const beside = oldBeside.get(pairOf(t, h));
      if (!beside || reused.has(beside.id)) continue;
      reused.add(beside.id);
      const { up: _up, color, ...rest } = beside;
      const kind = e.kind ?? 'default';
      arrows.push({ ...rest, kind, label: e.label ?? '', ...(t === beside.to ? { up: true as const } : {}), ...(color && color !== ARROW_COLORS[kind] ? { color } : {}) });
      e.level = true;
      delete e.note;
      continue;
    }
    const [from, to] = e.dir === 'down' ? [t, h] : [h, t];
    const was = oldArrow(from, to, e.dir === 'up');
    const arrow: Arrow = {
      id: was?.id ?? fresh('e'),
      from,
      to,
      // The line says the type and label: none written means plain, no label.
      kind: e.kind ?? 'default',
      label: e.label ?? '',
    };
    if (e.dir === 'up') arrow.up = true;
    // Dashes, thickness, an own colour and being hidden are set in the chart, not in the lines.
    if (was?.line) arrow.line = was.line;
    if (was?.color && was.color !== ARROW_COLORS[arrow.kind]) arrow.color = was.color;
    if (was?.hidden) arrow.hidden = true;
    // A flow chart beside the arrow is made in the chart, not in the lines.
    if (was?.sideChart) arrow.sideChart = was.sideChart;
    arrows.push(arrow);
  }
  const ids = new Set(arrows.map((a) => a.id));
  const sideBoxes: SideBox[] = (old.sideBoxes ?? []).filter((s) => ids.has(s.arrowId));

  const { sideBoxes: _s, nl: _n, ...rest } = old;
  const built = normalize({
    ...rest,
    rows: rowsOut.map((list, r) => ({ id: `r${r + 1}`, boxes: list })),
    arrows,
    ...(sideBoxes.length ? { sideBoxes } : {}),
  });
  const nl: NaturalText = { text, ...cleanSettings(settings, rowOf, lines), sig: nlSignature(built) };
  return { chart: { ...built, nl }, ...result };
}

/**
 * Builds as buildFromNL does, except where rows set by hand leave an arrow's
 * two boxes level, so it could not be drawn: those boxes lose their set rows
 * and go where their arrows put them. `onLine` limits this to some lines.
 */
export function buildFreeingRows(
  text: string,
  settings: NLSettings,
  base: Chart,
  prevText?: string,
  onLine: (line: number) => boolean = () => true,
): NLBuild {
  const rows = { ...settings.rows };
  for (;;) {
    const res = buildFromNL(text, { ...settings, rows }, base, prevText);
    const unpin = res.lines
      .filter((l) => onLine(l.line))
      .flatMap((l) => l.edges)
      .filter((e) => e.dir === null && !e.level && e.tailKey !== e.headKey && res.rowOf.get(e.tailKey) === res.rowOf.get(e.headKey))
      .flatMap((e) => [e.tailKey, e.headKey])
      .filter((k) => k in rows);
    if (!unpin.length) return res;
    for (const k of unpin) delete rows[k];
  }
}

/**
 * The settings for switching where new boxes go: arrows the switch would
 * turn round get their present direction set by hand, so the chart as drawn
 * stays the same and only lines typed later follow the new choice.
 */
export function withNewBelow(text: string, settings: NLSettings, base: Chart, on: boolean): NLSettings {
  const before = buildFromNL(text, settings, base, text);
  const want = new Map(before.lines.flatMap((l) => l.edges.filter((e) => e.dir).map((e) => [pairKey(e.tail, e.head), e.dir!] as const)));
  const next: NLSettings = { rows: { ...settings.rows }, dirs: { ...settings.dirs }, ...(on ? { newBelow: true } : {}) };
  for (let round = 0; round <= want.size; round++) {
    const res = buildFromNL(text, next, base, text);
    const wrong = res.lines.flatMap((l) => l.edges).find((e) => e.dir && want.get(pairKey(e.tail, e.head)) !== e.dir);
    if (!wrong) break;
    next.dirs![pairKey(wrong.tail, wrong.head)] = want.get(pairKey(wrong.tail, wrong.head))!;
  }
  return next;
}

/** Keeps only the hand settings that still apply to a box or line; rows as they ended up. */
function cleanSettings(settings: NLSettings, rowOf: Map<string, number>, lines: NLLineInfo[]): NLSettings {
  const pairs = new Set(lines.flatMap((l) => l.edges.map((e) => pairKey(e.tail, e.head))));
  const rows = Object.fromEntries(
    Object.keys(settings.rows ?? {})
      .filter((k) => rowOf.has(k))
      .map((k) => [k, rowOf.get(k)!]),
  );
  const dirs = Object.fromEntries(Object.entries(settings.dirs ?? {}).filter(([k]) => pairs.has(k)));
  return {
    ...(Object.keys(rows).length ? { rows } : {}),
    ...(Object.keys(dirs).length ? { dirs } : {}),
    ...(settings.newBelow ? { newBelow: true } : {}),
  };
}

/**
 * What the lines describe of a chart: the boxes of each row, and each arrow's
 * ends, direction, type and label. When it changes, the chart was edited
 * somewhere other than the lines.
 */
export function nlSignature(chart: Chart): string {
  const text = new Map(chart.rows.flatMap((r) => r.boxes).map((b) => [b.id, collapse(b.text)]));
  const rows = chart.rows.map((r) => r.boxes.map((b) => text.get(b.id)!).sort());
  const arrows = chart.arrows
    .map((a) => [text.get(a.from), text.get(a.to), a.up ? 'up' : 'down', a.kind, a.label.trim()].join('\u0001'))
    .sort();
  return JSON.stringify([rows, arrows]);
}

/** True when the chart still is what its lines describe (or it has no lines yet). */
export function nlInSync(chart: Chart): boolean {
  return !chart.nl || chart.nl.sig === nlSignature(normalize(chart));
}

/**
 * The lines that describe the chart now: the typed ones while nothing else
 * has changed the chart, otherwise the chart written as lines. Edits made in
 * another tab so show up in the lines at once, and typing goes on from them.
 */
export function currentLines(chart: Chart): NaturalText {
  if (chart.nl && nlInSync(chart)) return chart.nl;
  return chartToNL(chart, { newBelow: chart.nl?.newBelow }).nl;
}

/* ---------- writing lines from a chart ---------- */

/** A box's text for a line: in double quotes where it would otherwise read differently (an arrow in it, say). */
function writeBox(t: string): string {
  if (t.includes('"')) return t;
  const reads = (line: string, i: number) => parseNL(line)[0]?.boxes[i];
  const plain = reads(t, 0) === t && reads(`${t} → x`, 0) === t && reads(`x → ${t} → x`, 1) === t && reads(`x → ${t}`, 1) === t;
  return plain ? t : `"${t}"`;
}

const MOD_WORD: Record<ArrowKind, string> = { default: 'label', positive: 'stimulate', negative: 'inhibit' };

/** A box on a line of its own, quoted where it would otherwise read differently. */
export const nlBoxLine = (text: string) => writeBox(collapse(text));

/** One connection as a line: `tail → (stimulate: label) head`, boxes quoted where needed. */
export function nlLine(tail: string, head: string, kind: ArrowKind = 'default', label = ''): string {
  const l = collapse(label);
  const mod = kind !== 'default' || l ? `(${MOD_WORD[kind]}${l ? `: ${l}` : ''}) ` : '';
  return `${writeBox(collapse(tail))} → ${mod}${writeBox(collapse(head))}`;
}

/**
 * Writes the chart as lines, with rows set by hand wherever the lines alone
 * would put a box elsewhere, so building from them gives the same chart.
 * Boxes with the same text become one box in the lines; `merged` counts them.
 */
export function chartToNL(input: Chart, opts: { newBelow?: boolean } = {}): { nl: NaturalText; merged: number } {
  const nb = opts.newBelow ? { newBelow: true } : {};
  const chart = normalize(input);
  const boxes = chart.rows.flatMap((r) => r.boxes);
  const text = new Map(boxes.map((b) => [b.id, collapse(b.text) || '(empty box)']));
  const rowOfId = new Map(chart.rows.flatMap((r, ri) => r.boxes.map((b) => [b.id, ri] as const)));
  const posOf = new Map(chart.rows.flatMap((r) => r.boxes.map((b, i) => [b.id, i] as const)));
  const order = (id: string) => rowOfId.get(id)! * 10000 + posOf.get(id)!;
  const tailOf = (a: Arrow) => (a.up ? a.to : a.from);
  const headOf = (a: Arrow) => (a.up ? a.from : a.to);
  const arrows = [...chart.arrows].sort(
    (p, q) => Number(!!p.up) - Number(!!q.up) || order(tailOf(p)) - order(tailOf(q)) || order(headOf(p)) - order(headOf(q)),
  );
  const written = new Map([...text].map(([id, t]) => [id, writeBox(t)]));
  const out: string[] = arrows.map((a) => {
    const label = collapse(a.label);
    const mod = a.kind !== 'default' || label ? `(${MOD_WORD[a.kind]}${label ? `: ${label}` : ''}) ` : '';
    return `${written.get(tailOf(a))} → ${mod}${written.get(headOf(a))}`;
  });
  const linked = new Set(chart.arrows.flatMap((a) => [a.from, a.to]));
  for (const b of boxes) if (!linked.has(b.id)) out.push(written.get(b.id)!);
  const lines = out.join('\n');
  const merged = boxes.length - new Set(boxes.map((b) => boxKey(text.get(b.id)!))).size;

  // Set rows by hand until building from the lines puts every box where it is.
  const want = new Map<string, number>();
  for (const b of boxes) if (!want.has(boxKey(text.get(b.id)!))) want.set(boxKey(text.get(b.id)!), rowOfId.get(b.id)!);
  // First the way arrows point, where the lines alone would turn them round;
  // then rows, one box at a time from the top. When boxes already set still
  // come out wrong (others pushed above them), set every box: then each
  // arrow points the way the rows say.
  // (An arrow between two boxes of one row points neither way: the rows keep it.)
  const wantDir = new Map(arrows.filter((a) => !a.side).map((a) => [pairKey(text.get(tailOf(a))!, text.get(headOf(a))!), a.up ? 'up' : 'down'] as const));
  const dirs: Record<string, Dir> = {};
  for (let round = 0; round <= wantDir.size; round++) {
    const res = buildFromNL(lines, { dirs, ...nb }, chart);
    const wrong = res.lines.flatMap((l) => l.edges).find((e) => {
      const want = wantDir.get(pairKey(e.tail, e.head));
      return want && e.dir && e.dir !== want && !(pairKey(e.tail, e.head) in dirs);
    });
    if (!wrong) break;
    dirs[pairKey(wrong.tail, wrong.head)] = wantDir.get(pairKey(wrong.tail, wrong.head))!;
  }
  const rows: Record<string, number> = {};
  for (let round = 0; round <= want.size; round++) {
    const res = buildFromNL(lines, { rows, dirs, ...nb }, chart);
    const wrong = [...want].filter(([k, r]) => res.rowOf.get(k) !== r);
    if (!wrong.length) break;
    const unset = wrong.filter(([k]) => !(k in rows)).sort((p, q) => p[1] - q[1]);
    if (unset.length) rows[unset[0][0]] = unset[0][1];
    else for (const [k, r] of want) rows[k] = r;
  }
  const res = buildFromNL(lines, { rows, dirs, ...nb }, chart);
  return { nl: res.chart?.nl ?? { text: lines, ...nb, sig: nlSignature(chart) }, merged };
}

/** The saved Natural language lines, or nothing if they are not in the expected shape. */
export function readNaturalText(v: unknown): NaturalText | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.text !== 'string' || typeof o.sig !== 'string') return undefined;
  const rows: Record<string, number> = {};
  if (o.rows && typeof o.rows === 'object') {
    for (const [k, r] of Object.entries(o.rows)) if (typeof r === 'number' && Number.isFinite(r) && r >= 0) rows[k] = Math.floor(r);
  }
  const dirs: Record<string, 'up' | 'down'> = {};
  if (o.dirs && typeof o.dirs === 'object') {
    for (const [k, d] of Object.entries(o.dirs)) if (d === 'up' || d === 'down') dirs[k] = d;
  }
  return {
    text: o.text,
    ...(Object.keys(rows).length ? { rows } : {}),
    ...(Object.keys(dirs).length ? { dirs } : {}),
    ...(o.newBelow === true ? { newBelow: true } : {}),
    sig: o.sig,
  };
}
