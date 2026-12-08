import { indexChart, meetingOf } from '../model/graph';
import { addArrow, addChildBox, addSideBox, addUpArrow, emptyChart, setApart, setJoined, updateArrow, updateBoxText, updateJoin } from '../model/ops';
import type { ArrowKind, Chart } from '../model/types';

// Random charts for tests: the same seed gives the same chart.

export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export const WORDS = 'renin angiotensin aldosterone cortisol increased decreased secretion receptor hepatic renal output via the of and'.split(' ');

export function randomText(rand: () => number, maxWords: number) {
  const n = 1 + Math.floor(rand() * maxWords);
  return Array.from({ length: n }, () => WORDS[Math.floor(rand() * WORDS.length)]).join(' ');
}

/** Random tree (each box has one parent). */
export function randomTree(seed: number): Chart {
  const rand = rng(seed);
  let c = updateBoxText(emptyChart(), 'n1', randomText(rand, 5));
  const total = 2 + Math.floor(rand() * 14);
  for (let i = 0; i < total; i++) {
    const all = c.rows.flatMap((r) => r.boxes);
    const parent = all[Math.floor(rand() * all.length)];
    const res = addChildBox(c, parent.id, randomText(rand, 6));
    c = res.chart;
    const kinds: ArrowKind[] = ['default', 'positive', 'negative'];
    const arrow = c.arrows.find((a) => a.to === res.boxId)!;
    c = updateArrow(c, arrow.id, {
      kind: kinds[Math.floor(rand() * 3)],
      label: rand() < 0.5 ? randomText(rand, 4) : '',
    });
  }
  return c;
}

/** Random layered graph with merges. */
export function randomDag(seed: number): Chart {
  const rand = rng(seed);
  let c = randomTree(seed);
  for (let r = 1; r < c.rows.length; r++) {
    for (const b of c.rows[r].boxes) {
      if (rand() < 0.3) {
        const above = c.rows[r - 1].boxes;
        const p = above[Math.floor(rand() * above.length)];
        c = addArrow(c, p.id, b.id, 'default', rand() < 0.3 ? 'via x' : '');
      }
    }
  }
  return c;
}

/** Random chart with merges, upward arrows, arrows across rows and label boxes. */
export function randomFull(seed: number): Chart {
  const rand = rng(seed * 7919 + 13);
  let c = randomDag(seed);
  const kinds: ArrowKind[] = ['default', 'positive', 'negative'];
  // Turn some arrows round.
  for (const a of c.arrows) if (rand() < 0.15) c = updateArrow(c, a.id, { up: true });
  // Add upward arrows, some of them skipping rows.
  for (let k = 0; k < 3; k++) {
    if (rand() < 0.4 || c.rows.length < 2) continue;
    const r = 1 + Math.floor(rand() * (c.rows.length - 1));
    const lower = c.rows[r].boxes[Math.floor(rand() * c.rows[r].boxes.length)];
    const ur = Math.floor(rand() * r);
    const upper = c.rows[ur].boxes[Math.floor(rand() * c.rows[ur].boxes.length)];
    c = addUpArrow(c, lower.id, upper.id, kinds[Math.floor(rand() * 3)], rand() < 0.5 ? randomText(rand, 3) : '');
  }
  // And downward arrows that skip rows.
  for (let k = 0; k < 2; k++) {
    if (rand() < 0.5 || c.rows.length < 3) continue;
    const r = 2 + Math.floor(rand() * (c.rows.length - 2));
    const lower = c.rows[r].boxes[Math.floor(rand() * c.rows[r].boxes.length)];
    const ur = Math.floor(rand() * (r - 1));
    const upper = c.rows[ur].boxes[Math.floor(rand() * c.rows[ur].boxes.length)];
    c = addArrow(c, upper.id, lower.id);
    const a = c.arrows.find((x) => x.from === upper.id && x.to === lower.id);
    if (a && rand() < 0.5) c = updateArrow(c, a.id, { kind: kinds[Math.floor(rand() * 3)], label: randomText(rand, 3) });
  }
  // Label boxes.
  for (const a of c.arrows) if (rand() < 0.3) c = addSideBox(c, a.id, randomText(rand, 4)).chart;
  // Arrows into one box joined, most with a label on the joined line, or kept apart at a gap of their own.
  const idx = indexChart(c);
  for (const b of c.rows.flatMap((r) => r.boxes)) {
    if (!meetingOf(idx, b.id)) continue;
    const r = rand();
    if (r < 0.2) c = setApart(c, b.id, 8 + Math.floor(rand() * 60));
    if (r < 0.4) continue;
    c = setJoined(c, b.id, true);
    if (rand() < 0.8) c = updateJoin(c, b.id, { kind: kinds[Math.floor(rand() * 3)], label: rand() < 0.8 ? randomText(rand, 4) : '' });
  }
  return c;
}
