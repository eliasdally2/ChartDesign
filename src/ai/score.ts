/**
 * Checks an answer against what a paragraph should give: the boxes that must
 * be there, the cause → effect paths between them with their sign, words that
 * must appear in a box or label, and words that must not (steps the paragraph
 * never mentions). Paths may pass through one box in between, so "Hypothalamus
 * → (CRH) → Pituitary" and "Hypothalamus → CRH → Pituitary" both count.
 */
import type { KnownTerm } from '../model/terms';
import type { Extraction } from './extraction';

export interface Term {
  /** What the check is called. */
  name: string;
  /** Regular expression (case is ignored) that a box's text must match. */
  match: string;
}

export interface PathCheck {
  from: string;
  to: string;
  /** '+': no inhibition on the way (or an even number); '-': an odd number; 'any': either. */
  sign: '+' | '-' | 'any';
  /** Most arrows on the way; 2 by default. */
  maxSteps?: number;
}

export interface Expectation {
  id: string;
  title: string;
  paragraph: string;
  /** Boxes that must be there, by name; paths refer to these names. */
  boxes: Term[];
  paths: PathCheck[];
  /** Words that must appear in a box or an arrow label. */
  mentions?: Term[];
  /** Words that must appear nowhere: steps from outside the paragraph. */
  absent?: Term[];
  /** Terms the chart already uses, sent with the paragraph. */
  terms?: KnownTerm[];
}

export interface CheckResult {
  name: string;
  pass: boolean;
  detail: string;
}

export interface Score {
  id: string;
  title: string;
  checks: CheckResult[];
  passed: number;
  total: number;
  pass: boolean;
}

const re = (src: string) => new RegExp(src, 'i');

export function scoreExtraction(ex: Extraction, exp: Expectation): Score {
  const checks: CheckResult[] = [];
  const textOf = new Map(ex.boxes.map((b) => [b.id, b.text]));
  const boxesMatching = (t: Term) => ex.boxes.filter((b) => re(t.match).test(b.text)).map((b) => b.id);

  for (const t of exp.boxes) {
    const found = boxesMatching(t);
    checks.push({
      name: `Box: ${t.name}`,
      pass: found.length > 0,
      detail: found.length ? found.map((id) => `“${textOf.get(id)}”`).join(', ') : 'no box matches',
    });
  }

  const out = new Map<string, { to: string; neg: boolean; label: string }[]>();
  for (const c of ex.connections) {
    if (!out.has(c.cause)) out.set(c.cause, []);
    out.get(c.cause)!.push({ to: c.effect, neg: c.type === 'inhibits', label: c.label });
  }
  const term = (name: string) => exp.boxes.find((b) => b.name === name)!;
  for (const p of exp.paths) {
    const from = boxesMatching(term(p.from));
    const to = new Set(boxesMatching(term(p.to)));
    const max = p.maxSteps ?? 2;
    const found = findPath(from, to, out, max, p.sign);
    const want = p.sign === '+' ? 'stimulating or plain' : p.sign === '-' ? 'inhibiting' : 'any';
    checks.push({
      name: `${p.from} → ${p.to} (${want})`,
      pass: !!found,
      detail: found ? found.map((id) => textOf.get(id)).join(' → ') : `no path of ${max} arrow${max === 1 ? '' : 's'} or fewer with that sign`,
    });
  }

  const everywhere = [...ex.boxes.map((b) => b.text), ...ex.connections.map((c) => c.label)].filter(Boolean);
  for (const t of exp.mentions ?? []) {
    const hit = everywhere.find((s) => re(t.match).test(s));
    checks.push({ name: `Mentions ${t.name}`, pass: !!hit, detail: hit ? `“${hit}”` : 'in no box or label' });
  }
  for (const t of exp.absent ?? []) {
    const hit = everywhere.find((s) => re(t.match).test(s));
    checks.push({ name: `Leaves out ${t.name}`, pass: !hit, detail: hit ? `found “${hit}”` : 'not there' });
  }

  const long = ex.boxes.filter((b) => b.text.split(/\s+/).length > 8);
  checks.push({
    name: 'Boxes are short (8 words or fewer)',
    pass: !long.length,
    detail: long.length ? long.map((b) => `“${b.text}”`).join(', ') : `${ex.boxes.length} boxes`,
  });
  const linked = new Set(ex.connections.flatMap((c) => [c.cause, c.effect]));
  const alone = ex.boxes.filter((b) => !linked.has(b.id));
  checks.push({
    name: 'Every box is connected',
    pass: ex.boxes.length < 2 || !alone.length,
    detail: alone.length ? alone.map((b) => `“${b.text}”`).join(', ') : 'all connected',
  });

  const passed = checks.filter((c) => c.pass).length;
  return { id: exp.id, title: exp.title, checks, passed, total: checks.length, pass: passed === checks.length };
}

/** A path from one of `from` to one of `to`, at most `max` arrows long, whose sign fits; its box ids, or null. */
function findPath(
  from: string[],
  to: Set<string>,
  out: Map<string, { to: string; neg: boolean }[]>,
  max: number,
  sign: '+' | '-' | 'any',
): string[] | null {
  const fits = (neg: boolean) => sign === 'any' || (sign === '-' ? neg : !neg);
  // Shortest first: breadth-first over (box, sign so far).
  let level: { path: string[]; neg: boolean }[] = from.map((id) => ({ path: [id], neg: false }));
  for (let step = 1; step <= max; step++) {
    const next: { path: string[]; neg: boolean }[] = [];
    for (const { path, neg } of level) {
      for (const e of out.get(path[path.length - 1]) ?? []) {
        if (path.includes(e.to)) continue;
        const n = { path: [...path, e.to], neg: neg !== e.neg };
        if (to.has(e.to) && fits(n.neg)) return n.path;
        next.push(n);
      }
    }
    level = next;
  }
  return null;
}
