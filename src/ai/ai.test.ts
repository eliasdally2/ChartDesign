import { describe, expect, it } from 'vitest';
import { buildFromNL, nlInSync } from '../model/nl';
import { emptyChart, sampleChart } from '../model/ops';
import { AI_MODEL, AIError, extractChart } from './client';
import { applyExtraction, checkExtraction, extractionLines, type Extraction } from './extraction';
import { FIXTURES } from './fixtures';
import { GOOD_ANSWERS, POOR_HPA_ANSWER } from './samples';
import { scoreExtraction } from './score';
import { runSelfTest, selfTestReport } from './selftest';

/* ---------- a stand-in for the API: a recorded event stream ---------- */

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

function sse(events: Record<string, unknown>[]): string {
  return events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

/** The events of a streamed answer whose text is `json`, sent in pieces. */
function answerEvents(json: string, opts: { stop?: string; model?: string; fallback?: boolean } = {}): Record<string, unknown>[] {
  const model = opts.model ?? AI_MODEL;
  const ev: Record<string, unknown>[] = [
    {
      type: 'message_start',
      message: {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1200, output_tokens: 1 },
      },
    },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } },
    { type: 'content_block_stop', index: 0 },
  ];
  let i = 1;
  if (opts.fallback) {
    ev.push(
      { type: 'content_block_start', index: i, content_block: { type: 'fallback', from: { model: AI_MODEL }, to: { model } } },
      { type: 'content_block_stop', index: i },
    );
    i++;
  }
  ev.push({ type: 'content_block_start', index: i, content_block: { type: 'text', text: '' } });
  for (let k = 0; k < json.length; k += 37) {
    ev.push({ type: 'content_block_delta', index: i, delta: { type: 'text_delta', text: json.slice(k, k + 37) } });
  }
  ev.push(
    { type: 'content_block_stop', index: i },
    { type: 'message_delta', delta: { stop_reason: opts.stop ?? 'end_turn', stop_sequence: null }, usage: { output_tokens: 850 } },
    { type: 'message_stop' },
  );
  return ev;
}

function fakeApi(reply: (sent: Sent) => Response): { fetch: typeof fetch; sent: Sent[] } {
  const sent: Sent[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    const s: Sent = { url: String(input), headers, body: JSON.parse(String(init?.body ?? '{}')) };
    sent.push(s);
    return reply(s);
  }) as typeof fetch;
  return { fetch: f, sent };
}

const streamed = (events: Record<string, unknown>[]) =>
  new Response(sse(events), { status: 200, headers: { 'content-type': 'text/event-stream' } });

const apiError = (status: number, type: string, message: string) =>
  new Response(JSON.stringify({ type: 'error', error: { type, message } }), {
    status,
    headers: { 'content-type': 'application/json', 'retry-after-ms': '1' },
  });

const PARAGRAPH = FIXTURES.find((f) => f.id === 'hpa')!.paragraph;

/* ---------- the request and the answer ---------- */

describe('extractChart: the request sent to the API', () => {
  it('asks Claude Opus 5.5 for JSON in the chart shape, from the browser, with a fallback', async () => {
    const api = fakeApi(() => streamed(answerEvents(JSON.stringify(GOOD_ANSWERS.hpa))));
    await extractChart(PARAGRAPH, { apiKey: ' sk-ant-test ', fetch: api.fetch });
    expect(api.sent).toHaveLength(1);
    const s = api.sent[0];
    expect(s.url).toBe('https://api.anthropic.com/v1/messages');
    // This SDK sends the API key as a bearer token; the API reads it as the key.
    expect(s.headers.authorization).toBe('Bearer sk-ant-test');
    expect(s.headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(s.headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
    expect(s.body.model).toBe('claude-opus-5-5');
    expect(s.body.stream).toBe(true);
    expect(s.body.fallbacks).toBe('default');
    expect(s.body.max_tokens).toBe(16000);
    expect(s.body).not.toHaveProperty('thinking');
    const oc = s.body.output_config as { effort: string; format: { type: string; schema: Record<string, unknown> } };
    expect(oc.effort).toBe('medium');
    expect(oc.format.type).toBe('json_schema');
    expect(oc.format.schema.required).toEqual(['title', 'boxes', 'connections']);
    expect(String(s.body.system)).toMatch(/cause-and-effect flowchart/);
    const msgs = s.body.messages as { role: string; content: string }[];
    expect(msgs).toHaveLength(1);
    expect(msgs[0].role).toBe('user');
    expect(msgs[0].content).toContain('<paragraph>\nStress activates the hypothalamus');
  });

  it('reads the answer streamed in pieces, checked, with the model and token use', async () => {
    const api = fakeApi(() => streamed(answerEvents(JSON.stringify(GOOD_ANSWERS.hpa))));
    const progress: string[] = [];
    const res = await extractChart(PARAGRAPH, { apiKey: 'k', fetch: api.fetch, onProgress: (p) => progress.push(`${p.phase}:${p.connections}`) });
    expect(res.extraction).toEqual(GOOD_ANSWERS.hpa);
    expect(res.problems).toEqual([]);
    expect(res.model).toBe('claude-opus-5-5');
    expect(res.inputTokens).toBe(1200);
    expect(res.outputTokens).toBe(850);
    expect(progress[0]).toBe('thinking:0');
    expect(progress.at(-1)).toBe('writing:8');
  });

  it('reads an answer that another model finished after a fallback', async () => {
    const api = fakeApi(() => streamed(answerEvents(JSON.stringify(GOOD_ANSWERS.insulin), { fallback: true, model: 'claude-opus-5' })));
    const res = await extractChart('Insulin…', { apiKey: 'k', fetch: api.fetch });
    expect(res.extraction).toEqual(GOOD_ANSWERS.insulin);
    expect(res.model).toBe('claude-opus-5');
  });

  it('says what went wrong in plain words', async () => {
    const run = async (reply: () => Response) => {
      try {
        await extractChart(PARAGRAPH, { apiKey: 'k', fetch: fakeApi(reply).fetch });
      } catch (e) {
        expect(e).toBeInstanceOf(AIError);
        return [(e as AIError).code, (e as AIError).message];
      }
      return null;
    };
    expect(await run(() => apiError(401, 'authentication_error', 'invalid x-api-key'))).toEqual([
      'key',
      expect.stringContaining('API key was not accepted'),
    ]);
    expect((await run(() => apiError(429, 'rate_limit_error', 'slow down')))![0]).toBe('limit');
    expect((await run(() => apiError(529, 'overloaded_error', 'Overloaded')))![0]).toBe('busy');
    expect(await run(() => apiError(400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.'))).toEqual([
      'credit',
      expect.stringContaining('no credit left'),
    ]);
    expect(await run(() => streamed(answerEvents('', { stop: 'refusal' })))).toEqual(['refusal', expect.stringContaining('declined')]);
    expect((await run(() => streamed(answerEvents('{"title":"x","boxes":[', { stop: 'max_tokens' }))))![0]).toBe('too-long');
    expect((await run(() => streamed(answerEvents('not json'))))![0]).toBe('bad-answer');
    expect((await run(() => streamed(answerEvents('{"title":"x","boxes":[],"connections":[]}'))))![0]).toBe('bad-answer');
    const offline = (() => Promise.reject(new TypeError('Load failed'))) as unknown as () => Response;
    expect((await run(offline))![0]).toBe('network');
  });

  it('checks the text and the key before sending anything', async () => {
    const api = fakeApi(() => streamed(answerEvents('{}')));
    await expect(extractChart('   ', { apiKey: 'k', fetch: api.fetch })).rejects.toThrow('Write or paste a paragraph first.');
    await expect(extractChart('Text', { apiKey: ' ', fetch: api.fetch })).rejects.toThrow('Add your Anthropic API key first.');
    await expect(extractChart('x'.repeat(20001), { apiKey: 'k', fetch: api.fetch })).rejects.toThrow(/split it into parts/);
    expect(api.sent).toHaveLength(0);
  });

  it('stops when asked', async () => {
    const ctl = new AbortController();
    const api = fakeApi(() => {
      ctl.abort();
      return streamed(answerEvents(JSON.stringify(GOOD_ANSWERS.hpa)));
    });
    await expect(extractChart(PARAGRAPH, { apiKey: 'k', fetch: api.fetch, signal: ctl.signal })).rejects.toMatchObject({ code: 'aborted' });
  });
});

/* ---------- checking and tidying an answer ---------- */

describe('checkExtraction', () => {
  it('keeps a good answer as it is', () => {
    for (const a of Object.values(GOOD_ANSWERS)) expect(checkExtraction(a)).toEqual({ extraction: a, problems: [] });
  });

  it('tidies what it can and says what it changed', () => {
    const { extraction, problems } = checkExtraction({
      title: '  Glucose  ',
      boxes: [
        { id: 'b1', text: ' Insulin\n release. ' },
        { id: 'b2', text: '' },
        { id: 'b1', text: 'Again' },
        { id: 'b3', text: 'insulin release' },
        { id: 'b4', text: 'Glucose "uptake"' },
      ],
      connections: [
        { cause: 'b1', effect: 'b4', type: 'stimulates', label: 'Stimulates' },
        { cause: 'b3', effect: 'b4', type: 'inhibits', label: '' },
        { cause: 'b1', effect: 'b3', type: 'plain', label: '' },
        { cause: 'b1', effect: 'b9', type: 'plain', label: '' },
        { cause: 'b4', effect: 'b1', type: 'odd', label: 'via (GLUT4 (fast)' },
      ],
    });
    expect(extraction.title).toBe('Glucose');
    expect(extraction.boxes).toEqual([
      { id: 'b1', text: 'Insulin release' },
      { id: 'b4', text: 'Glucose ”uptake”' },
    ]);
    expect(extraction.connections).toEqual([
      { cause: 'b1', effect: 'b4', type: 'stimulates', label: '' },
      { cause: 'b4', effect: 'b1', type: 'plain', label: 'via GLUT4 fast' },
    ]);
    expect(problems).toHaveLength(6);
  });

  it('refuses an answer in another shape', () => {
    expect(() => checkExtraction('text')).toThrow();
    expect(() => checkExtraction({ boxes: [] })).toThrow();
    expect(() => checkExtraction({ title: '', boxes: [{ id: 'a', text: '' }], connections: [] })).toThrow('no boxes');
  });
});

/* ---------- into the chart ---------- */

const boxTexts = (c: { rows: { boxes: { text: string }[] }[] }) => c.rows.map((r) => r.boxes.map((b) => b.text));

describe('the answer as chart lines', () => {
  it('writes one line per connection, with type and label', () => {
    expect(extractionLines(GOOD_ANSWERS.hpa).split('\n')).toEqual([
      'Stress → (stimulate) Hypothalamus',
      'Hypothalamus → (stimulate: CRH) Anterior pituitary',
      'Anterior pituitary → (stimulate: ACTH) Adrenal cortex',
      'Adrenal cortex → (stimulate) Cortisol',
      'Cortisol → (stimulate) Blood glucose',
      'Cortisol → (inhibit) Immune response',
      'Cortisol → (inhibit: negative feedback) Hypothalamus',
      'Cortisol → (inhibit: negative feedback) Anterior pituitary',
    ]);
    const lines = extractionLines({
      title: '',
      boxes: [
        { id: 'a', text: 'A → B' },
        { id: 'b', text: 'Plain' },
        { id: 'c', text: 'On its own' },
      ],
      connections: [{ cause: 'a', effect: 'b', type: 'plain', label: 'via x' }],
    });
    expect(lines).toBe('"A → B" → (label: via x) Plain\nOn its own');
  });

  it('builds a new chart: causes above effects, feedback pointing up', () => {
    const res = applyExtraction(emptyChart(), GOOD_ANSWERS.hpa, 'add');
    const c = res.chart;
    expect(c.name).toBe('Stress and cortisol');
    expect(boxTexts(c)).toEqual([
      ['Stress'],
      ['Hypothalamus'],
      ['Anterior pituitary'],
      ['Adrenal cortex'],
      ['Cortisol'],
      ['Blood glucose', 'Immune response'],
    ]);
    expect(res).toMatchObject({ newBoxes: 7, newArrows: 8, sharedBoxes: 0 });
    const text = new Map(c.rows.flatMap((r) => r.boxes).map((b) => [b.id, b.text]));
    const arrows = c.arrows.map((a) => [text.get(a.from), text.get(a.to), a.kind, a.label, !!a.up]);
    expect(arrows).toContainEqual(['Hypothalamus', 'Anterior pituitary', 'positive', 'CRH', false]);
    expect(arrows).toContainEqual(['Cortisol', 'Immune response', 'negative', '', false]);
    // Feedback: cortisol is lower down, so its arrows to the top point up.
    expect(arrows).toContainEqual(['Hypothalamus', 'Cortisol', 'negative', 'negative feedback', true]);
    expect(arrows).toContainEqual(['Anterior pituitary', 'Cortisol', 'negative', 'negative feedback', true]);
    // The lines are there to edit, and in step with the chart.
    expect(c.nl!.text).toBe(extractionLines(GOOD_ANSWERS.hpa));
    expect(nlInSync(c)).toBe(true);
  });

  it('adds to a chart: what was there stays, the same text is the same box', () => {
    const before = sampleChart();
    const res = applyExtraction(before, GOOD_ANSWERS.insulin, 'add');
    const c = res.chart;
    expect(c.name).toBe('Insulin response');
    const ids = new Set(c.rows.flatMap((r) => r.boxes.map((b) => b.id)));
    for (const b of before.rows.flatMap((r) => r.boxes)) expect(ids.has(b.id)).toBe(true);
    for (const a of before.arrows) expect(c.arrows.find((x) => x.id === a.id)).toMatchObject({ from: a.from, to: a.to, kind: a.kind, label: a.label });
    // "Glucose uptake into muscle and fat" and "Blood glucose falls" were there already.
    expect(res.sharedBoxes).toBe(2);
    expect(res.newBoxes).toBe(4);
    expect(c.rows.flatMap((r) => r.boxes).filter((b) => b.text === 'Blood glucose falls')).toHaveLength(1);
    // Looks set on the chart are kept.
    expect(c.rows.flatMap((r) => r.boxes).find((b) => b.text === 'High blood glucose')!.style.bold).toBe(true);
    expect(nlInSync(c)).toBe(true);
    // Building again from the lines gives the same chart.
    const again = buildFromNL(c.nl!.text, c.nl!, c, c.nl!.text).chart!;
    expect(boxTexts(again)).toEqual(boxTexts(c));
  });

  it('replaces a chart, keeping its settings', () => {
    const before = { ...sampleChart(), settings: { ...sampleChart().settings, labelFontSize: 15 } };
    const c = applyExtraction(before, GOOD_ANSWERS.raas, 'replace').chart;
    expect(c.name).toBe('Renin–angiotensin–aldosterone system');
    expect(c.rows.flatMap((r) => r.boxes)).toHaveLength(10);
    expect(c.rows.flatMap((r) => r.boxes).some((b) => b.text === 'High blood glucose')).toBe(false);
    expect(c.settings.labelFontSize).toBe(15);
    // Both arrows into blood pressure end at one box at the bottom.
    expect(boxTexts(c).at(-1)).toEqual(['Blood pressure']);
  });

  it('puts every cause above its effect, where chains of different lengths meet too; only feedback points up', () => {
    for (const [id, a] of Object.entries(GOOD_ANSWERS)) {
      const c = applyExtraction(emptyChart(), a, 'replace').chart;
      const up = c.arrows.filter((x) => x.up).length;
      expect([id, up]).toEqual([id, id === 'hpa' ? 2 : 0]);
      expect(c.arrows).toHaveLength(a.connections.length);
    }
  });

  it('keeps the setting for where new boxes go, without it turning the answer upside down', () => {
    const below = { ...emptyChart(), nl: { text: '', newBelow: true, sig: '' } };
    const c = applyExtraction(below, GOOD_ANSWERS.histamine, 'replace').chart;
    expect(c.nl!.newBelow).toBe(true);
    expect(c.arrows.filter((x) => x.up)).toHaveLength(0);
    expect(boxTexts(c)).toEqual(boxTexts(applyExtraction(emptyChart(), GOOD_ANSWERS.histamine, 'replace').chart));
    // Lines typed later follow the setting: a new box pointing at one in the chart goes below it.
    const typed = buildFromNL(`${c.nl!.text}\nHeat → Swelling`, c.nl!, c, c.nl!.text).chart!;
    expect(boxTexts(typed).at(-1)).toEqual(['Heat']);
  });

  it('adds to lines typed by hand, keeping them as typed', () => {
    const typed = buildFromNL('Stress → Hypothalamus\nHypothalamus → (stimulate) Pituitary', {}, emptyChart()).chart!;
    const c = applyExtraction(typed, GOOD_ANSWERS.hpa, 'add').chart;
    expect(c.nl!.text.startsWith('Stress → Hypothalamus\nHypothalamus → (stimulate) Pituitary\n')).toBe(true);
    expect(nlInSync(c)).toBe(true);
  });
});

/* ---------- scoring answers against what each paragraph should give ---------- */

describe('scoring answers', () => {
  for (const f of FIXTURES) {
    it(`a good answer for “${f.title}” passes every check`, () => {
      const s = scoreExtraction(checkExtraction(GOOD_ANSWERS[f.id]).extraction, f);
      expect(s.checks.filter((c) => !c.pass)).toEqual([]);
      expect(s.pass).toBe(true);
    });
  }

  it('a poor answer fails the right checks', () => {
    const s = scoreExtraction(POOR_HPA_ANSWER, FIXTURES[0]);
    expect(s.pass).toBe(false);
    expect(s.checks.filter((c) => !c.pass).map((c) => c.name)).toEqual([
      'Box: immune response',
      'cortisol → immune response (inhibiting)',
      'cortisol → hypothalamus (inhibiting)',
      'cortisol → pituitary (inhibiting)',
      'Leaves out aldosterone (not in the text)',
      'Boxes are short (8 words or fewer)',
    ]);
  });

  it('accepts a step written as a box instead of a label', () => {
    const viaBox: Extraction = {
      title: '',
      boxes: [
        { id: 'h', text: 'Hypothalamus' },
        { id: 'c', text: 'CRH' },
        { id: 'p', text: 'Anterior pituitary' },
      ],
      connections: [
        { cause: 'h', effect: 'c', type: 'stimulates', label: '' },
        { cause: 'c', effect: 'p', type: 'stimulates', label: '' },
      ],
    };
    const s = scoreExtraction(viaBox, FIXTURES[0]);
    expect(s.checks.find((c) => c.name.startsWith('hypothalamus → pituitary'))).toMatchObject({
      pass: true,
      detail: 'Hypothalamus → CRH → Anterior pituitary',
    });
    expect(s.checks.find((c) => c.name === 'Mentions CRH')!.pass).toBe(true);
  });
});

/* ---------- the self-test, as the app and npm run test:ai run it ---------- */

describe('runSelfTest', () => {
  /** Answers each fixture paragraph with its saved answer; the stress one with `hpa`. */
  const byParagraph = (hpa: Extraction) =>
    fakeApi((s) => {
      const content = (s.body.messages as { content: string }[])[0].content;
      const f = FIXTURES.find((x) => content.includes(x.paragraph))!;
      return streamed(answerEvents(JSON.stringify(f.id === 'hpa' ? hpa : GOOD_ANSWERS[f.id])));
    });

  it('sends every paragraph and scores each answer', async () => {
    const api = byParagraph(GOOD_ANSWERS.hpa);
    const updates: string[] = [];
    const runs = await runSelfTest({ apiKey: 'k', fetch: api.fetch, onUpdate: (rs) => updates.push(rs.map((r) => r.state[0]).join('')) });
    expect(api.sent).toHaveLength(FIXTURES.length);
    expect(runs.map((r) => [r.fixture.id, r.state, r.score!.pass])).toEqual(FIXTURES.map((f) => [f.id, 'done', true]));
    expect(updates[0]).toBe('rrrr');
    expect(updates.at(-1)).toBe('dddd');
    const report = selfTestReport(runs);
    expect(report).toMatch(/^✓ Stress and cortisol \(HPA axis\): 22\/22 checks/);
    expect(report).toContain('✓ hypothalamus → pituitary (stimulating or plain) — Hypothalamus → Anterior pituitary');
  });

  it('reports a poor answer and a failed request', async () => {
    const poor = await runSelfTest({ apiKey: 'k', fetch: byParagraph(POOR_HPA_ANSWER).fetch });
    expect(poor.map((r) => r.score!.pass)).toEqual([false, true, true, true]);
    expect(selfTestReport(poor)).toContain('✗ Leaves out aldosterone (not in the text) — found “Aldosterone”');
    const down = await runSelfTest({ apiKey: 'k', fetch: fakeApi(() => apiError(401, 'authentication_error', 'invalid x-api-key')).fetch });
    expect(down.every((r) => r.state === 'failed' && /not accepted/.test(r.error!))).toBe(true);
  });
});

describe('cost of a request', () => {
  it('uses the list price and rounds for display', async () => {
    const { requestCost, formatCost } = await import('./model');
    expect(requestCost(1_000_000, 0)).toBe(4);
    expect(requestCost(0, 1_000_000)).toBe(20);
    expect(formatCost(requestCost(1300, 1900))).toBe('$0.04');
    expect(formatCost(0.004)).toBe('under $0.01');
  });
});
