import { describe, expect, it } from 'vitest';
import { sampleChart } from '../model/ops';
import { toMermaid } from './mermaid';
import { readCodeEdit } from './codeEdit';

const named = () => ({ ...sampleChart(), name: 'My axis', notes: 'Stress raises cortisol.' });

describe('code typed in the Mermaid code window', () => {
  it('reads code that is whole into the chart it says', () => {
    const res = readCodeEdit(toMermaid(named()));
    expect(res.error).toBeUndefined();
    expect(res.chart?.name).toBe('My axis');
    expect(res.chart?.notes).toBe('Stress raises cortisol.');
  });

  it('refuses code with no flowchart line first', () => {
    const res = readCodeEdit('hello');
    expect(res.chart).toBeUndefined();
    expect(res.error).toBe('The code must start with “flowchart TD” or “graph TD”.');
  });

  it('refuses a ChartDesign line that cannot be read, so the name and notes are not lost', () => {
    const code = toMermaid(named()).replace(/^(%% cd:chart .*)\}$/m, '$1');
    expect(code).not.toBe(toMermaid(named()));
    const res = readCodeEdit(code);
    expect(res.chart).toBeUndefined();
    expect(res.error).toMatch(/%% cd:/);
  });

  it('refuses a ChartDesign line whose kind is being typed', () => {
    const res = readCodeEdit(toMermaid(named()).replace('%% cd:chart ', '%% cd:char '));
    expect(res.chart).toBeUndefined();
    expect(res.error).toMatch(/%% cd:/);
  });

  it('reads code with no ChartDesign lines, and passes on what was skipped', () => {
    const res = readCodeEdit('flowchart LR\n  a[Stress] --> b[Cortisol]');
    expect(res.chart?.rows.flatMap((r) => r.boxes.map((b) => b.text))).toEqual(['Stress', 'Cortisol']);
    expect(res.warnings.join(' ')).toMatch(/left-to-right/);
  });
});
