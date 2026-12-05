/**
 * The live test: real requests to Claude, with the fixture paragraphs, scored
 * against what each chart must show. It runs only with an API key:
 *
 *   ANTHROPIC_API_KEY=sk-ant-… npm run test:ai
 *
 * (Behind an HTTPS proxy, add NODE_USE_ENV_PROXY=1.) Each run costs a few
 * cents. Answers vary a little from run to run, so the test asks for every
 * box and every cause → effect path, and 90% of all checks.
 */
import { describe, expect, it } from 'vitest';
import { FIXTURES } from './fixtures';
import { runSelfTest, selfTestReport } from './selftest';

const KEY = process.env.ANTHROPIC_API_KEY ?? '';

describe.skipIf(!KEY)('live: Claude’s answers for the test paragraphs', () => {
  it(
    'match what each chart must show',
    async () => {
      const runs = await runSelfTest({ apiKey: KEY, ...(process.env.ANTHROPIC_BASE_URL ? { baseURL: process.env.ANTHROPIC_BASE_URL } : {}) });
      console.log(`\n${selfTestReport(runs)}\n`);
      for (const r of runs) {
        expect(r.error, r.fixture.title).toBeUndefined();
        const s = r.score!;
        const core = s.checks.filter((c) => c.name.startsWith('Box:') || c.name.includes(' → '));
        expect(core.filter((c) => !c.pass).map((c) => `${s.title}: ${c.name} (${c.detail})`)).toEqual([]);
        expect(s.passed / s.total, `${s.title}: ${s.passed}/${s.total}`).toBeGreaterThanOrEqual(0.9);
      }
      expect(runs).toHaveLength(FIXTURES.length);
    },
    5 * 60 * 1000,
  );
});
