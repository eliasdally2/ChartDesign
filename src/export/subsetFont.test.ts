import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { subsetTtf } from './subsetFont';

const fontPath = (v: string) => new URL(`../../public/fonts/LiberationSans-${v}.ttf`, import.meta.url);

describe('subsetTtf', () => {
  for (const v of ['Regular', 'Bold', 'Italic', 'BoldItalic']) {
    it(`subsets ${v} to a small font`, () => {
      const full = readFileSync(fontPath(v));
      const text = 'Pancreatic β-cells release insulin ↑ ≥ 5 mmol/L — Ångström é ﬁ';
      const sub = subsetTtf(full, text, { family: 'Liberation Sans', style: v });
      expect(sub.length).toBeLessThan(full.length / 10);
      expect(new DataView(sub.buffer).getUint32(0)).toBe(0x00010000);
      if (process.env.SUBSET_OUT) writeFileSync(`${process.env.SUBSET_OUT}/sub-${v}.ttf`, sub);
    });
  }
});
