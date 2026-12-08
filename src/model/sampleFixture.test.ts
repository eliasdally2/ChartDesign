import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sampleChart } from './ops';

describe('the sample chart the browser tests start from', () => {
  it('is the sample chart, as it is saved', () => {
    const file = JSON.parse(readFileSync(new URL('../../e2e/sample-chart.json', import.meta.url), 'utf8'));
    expect(file).toEqual(JSON.parse(JSON.stringify(sampleChart())));
  });
});
