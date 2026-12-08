/**
 * Sends the fixture paragraphs to the model and scores each answer against what
 * it should show. Used by the app’s “Check the AI’s answers” and by `npm run test:ai`.
 */
import { extractChart, type ExtractOptions, type ExtractResult } from './client';
import { FIXTURES } from './fixtures';
import { scoreExtraction, type Expectation, type Score } from './score';

export interface FixtureRun {
  fixture: Expectation;
  state: 'waiting' | 'running' | 'done' | 'failed';
  score?: Score;
  result?: ExtractResult;
  error?: string;
  seconds?: number;
}

/** Runs every fixture at once; `onUpdate` gets the list each time one changes. */
export async function runSelfTest(
  opts: Omit<ExtractOptions, 'onProgress'> & { onUpdate?: (runs: FixtureRun[]) => void; fixtures?: Expectation[] },
): Promise<FixtureRun[]> {
  const fixtures = opts.fixtures ?? FIXTURES;
  const runs: FixtureRun[] = fixtures.map((fixture) => ({ fixture, state: 'running' }));
  const update = () => opts.onUpdate?.(runs.map((r) => ({ ...r })));
  update();
  await Promise.all(
    fixtures.map(async (f, i) => {
      const t0 = Date.now();
      try {
        const result = await extractChart(f.paragraph, { ...opts, ...(f.terms ? { terms: f.terms } : {}) });
        runs[i] = { fixture: f, state: 'done', result, score: scoreExtraction(result.extraction, f), seconds: (Date.now() - t0) / 1000 };
      } catch (e) {
        runs[i] = { fixture: f, state: 'failed', error: (e as Error).message, seconds: (Date.now() - t0) / 1000 };
      }
      update();
    }),
  );
  return runs;
}

/** The runs as plain text: one block per paragraph, a line per check. */
export function selfTestReport(runs: FixtureRun[]): string {
  const out: string[] = [];
  for (const r of runs) {
    if (r.state === 'failed') {
      out.push(`✗ ${r.fixture.title}: ${r.error}`);
      continue;
    }
    if (!r.score) continue;
    const s = r.score;
    out.push(`${s.pass ? '✓' : '✗'} ${s.title}: ${s.passed}/${s.total} checks (${r.seconds?.toFixed(0)} s, ${r.result?.model})`);
    for (const c of s.checks) out.push(`    ${c.pass ? '✓' : '✗'} ${c.name} — ${c.detail}`);
    if (r.result?.problems.length) out.push(...r.result.problems.map((p) => `    ! ${p}`));
    for (const m of r.result?.matched ?? []) out.push(`    = used the term ${m.to} for “${m.from}”`);
    for (const f of r.result?.fixes ?? []) out.push(`    ~ fixed: ${f}`);
    for (const n of r.result?.notes ?? []) out.push(`    ? ${n.kind}: ${n.text}`);
  }
  return out.join('\n');
}
