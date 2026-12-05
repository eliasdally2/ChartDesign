import { describe, expect, it } from 'vitest';
import { buildFromNL, nlInSync } from '../model/nl';
import { emptyChart, sampleChart } from '../model/ops';
import { AI_MODEL, AIError, extractChart } from './client';
import { applyExtraction, checkExtraction, EXTRACTION_SCHEMA, extractionLines, type Extraction } from './extraction';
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

interface AnswerOpts {
  /** How the response ends. */
  status?: 'completed' | 'incomplete' | 'failed';
  incomplete?: 'max_output_tokens' | 'content_filter';
  /** The model declines instead of answering. */
  refusal?: string;
  model?: string;
}

/** The final response object, as the API sends it in the last event. */
function finalResponse(json: string, opts: AnswerOpts = {}): Record<string, unknown> {
  const content = opts.refusal ? [{ type: 'refusal', refusal: opts.refusal }] : [{ type: 'output_text', text: json, annotations: [] }];
  return {
    id: 'resp_test',
    object: 'response',
    created_at: 1_790_000_000,
    model: opts.model ?? AI_MODEL,
    status: opts.status ?? 'completed',
    error: opts.status === 'failed' ? { code: 'server_error', message: 'The model had a problem.' } : null,
    incomplete_details: opts.incomplete ? { reason: opts.incomplete } : null,
    output: [
      { type: 'reasoning', id: 'rs_test', summary: [] },
      { type: 'message', id: 'msg_test', role: 'assistant', status: opts.status ?? 'completed', content },
    ],
    usage: { input_tokens: 1200, output_tokens: 850, total_tokens: 2050 },
  };
}

/** The events of a streamed answer whose text is `json`, sent in pieces. */
function answerEvents(json: string, opts: AnswerOpts = {}): Record<string, unknown>[] {
  let n = 0;
  const ev: Record<string, unknown>[] = [
    { type: 'response.created', sequence_number: n++, response: { ...finalResponse('', opts), status: 'in_progress', output: [], usage: null } },
    { type: 'response.in_progress', sequence_number: n++, response: { ...finalResponse('', opts), status: 'in_progress', output: [], usage: null } },
  ];
  if (opts.refusal) {
    ev.push({ type: 'response.refusal.delta', sequence_number: n++, item_id: 'msg_test', output_index: 1, content_index: 0, delta: opts.refusal });
  } else {
    for (let k = 0; k < json.length; k += 37) {
      ev.push({
        type: 'response.output_text.delta',
        sequence_number: n++,
        item_id: 'msg_test',
        output_index: 1,
        content_index: 0,
        delta: json.slice(k, k + 37),
        logprobs: [],
      });
    }
  }
  const status = opts.status ?? 'completed';
  ev.push({ type: `response.${status}`, sequence_number: n++, response: finalResponse(json, opts) });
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

const apiError = (status: number, code: string | null, message: string, type = 'invalid_request_error') =>
  new Response(JSON.stringify({ error: { message, type, param: null, code } }), {
    status,
    headers: { 'content-type': 'application/json', 'retry-after-ms': '1' },
  });

const PARAGRAPH = FIXTURES.find((f) => f.id === 'hpa')!.paragraph;

/* ---------- the request and the answer ---------- */

describe('extractChart: the request sent to the API', () => {
  it('asks GPT-6.2 Sol for JSON in the chart shape, from the browser, keeping nothing', async () => {
    const api = fakeApi(() => streamed(answerEvents(JSON.stringify(GOOD_ANSWERS.hpa))));
    await extractChart(PARAGRAPH, { apiKey: ' sk-proj-test ', fetch: api.fetch });
    expect(api.sent).toHaveLength(1);
    const s = api.sent[0];
    expect(s.url).toBe('https://api.openai.com/v1/responses');
    expect(s.headers.authorization).toBe('Bearer sk-proj-test');
    expect(s.body.model).toBe('gpt-6.2-sol');
    expect(s.body.stream).toBe(true);
    expect(s.body.store).toBe(false);
    expect(s.body.max_output_tokens).toBe(16000);
    expect(s.body.reasoning).toEqual({ effort: 'medium' });
    const format = (s.body.text as { format: { type: string; name: string; strict: boolean; schema: Record<string, unknown> } }).format;
    expect(format.type).toBe('json_schema');
    expect(format.name).toBe('flowchart');
    expect(format.strict).toBe(true);
    expect(format.schema.required).toEqual(['title', 'boxes', 'connections']);
    expect(String(s.body.instructions)).toMatch(/cause-and-effect flowchart/);
    expect(String(s.body.input)).toContain('<paragraph>\nStress activates the hypothalamus');
  });

  it('sends a schema that strict mode accepts: every field required, no others allowed', () => {
    const walk = (node: unknown): void => {
      if (!node || typeof node !== 'object') return;
      const n = node as Record<string, unknown>;
      if (n.type === 'object') {
        expect(n.additionalProperties).toBe(false);
        expect([...(n.required as string[])].sort()).toEqual(Object.keys(n.properties as object).sort());
      }
      Object.values(n).forEach(walk);
    };
    walk(EXTRACTION_SCHEMA);
  });

  it('reads the answer streamed in pieces, checked, with the model and token use', async () => {
    const api = fakeApi(() => streamed(answerEvents(JSON.stringify(GOOD_ANSWERS.hpa), { model: 'gpt-6.2-sol-2026-11-12' })));
    const progress: string[] = [];
    const res = await extractChart(PARAGRAPH, { apiKey: 'k', fetch: api.fetch, onProgress: (p) => progress.push(`${p.phase}:${p.connections}`) });
    expect(res.extraction).toEqual(GOOD_ANSWERS.hpa);
    expect(res.problems).toEqual([]);
    expect(res.model).toBe('gpt-6.2-sol-2026-11-12');
    expect(res.inputTokens).toBe(1200);
    expect(res.outputTokens).toBe(850);
    expect(progress[0]).toBe('thinking:0');
    expect(progress.at(-1)).toBe('writing:8');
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
    expect(await run(() => apiError(401, 'invalid_api_key', 'Incorrect API key provided: sk-xx.'))).toEqual([
      'key',
      expect.stringContaining('API key was not accepted'),
    ]);
    expect(await run(() => apiError(429, 'insufficient_quota', 'You exceeded your current quota.', 'insufficient_quota'))).toEqual([
      'credit',
      expect.stringContaining('no credit left'),
    ]);
    expect((await run(() => apiError(429, 'rate_limit_exceeded', 'Rate limit reached', 'requests')))![0]).toBe('limit');
    expect((await run(() => apiError(500, 'server_error', 'The server had an error', 'server_error')))![0]).toBe('busy');
    expect(await run(() => apiError(404, 'model_not_found', 'The model `gpt-6.2-sol` does not exist or you do not have access to it.'))).toEqual([
      'other',
      expect.stringContaining('does not exist or you do not have access'),
    ]);
    expect(await run(() => apiError(400, null, 'Invalid schema for response_format.'))).toEqual(['other', 'The request was refused: Invalid schema for response_format.']);
    expect(await run(() => streamed(answerEvents('', { refusal: 'I can’t help with that.' })))).toEqual(['refusal', expect.stringContaining('declined')]);
    expect((await run(() => streamed(answerEvents('{"title":"x","boxes":[', { status: 'incomplete', incomplete: 'max_output_tokens' }))))![0]).toBe('too-long');
    expect((await run(() => streamed(answerEvents('{"title":"x"', { status: 'incomplete', incomplete: 'content_filter' }))))![0]).toBe('refusal');
    expect((await run(() => streamed(answerEvents('', { status: 'failed' }))))).toEqual(['busy', expect.stringContaining('The model had a problem')]);
    expect((await run(() => streamed(answerEvents('not json'))))![0]).toBe('bad-answer');
    expect((await run(() => streamed(answerEvents('{"title":"x","boxes":[],"connections":[]}'))))![0]).toBe('bad-answer');
    // An error in the middle of the stream.
    const midway = [
      ...answerEvents(JSON.stringify(GOOD_ANSWERS.hpa)).slice(0, 4),
      { type: 'error', sequence_number: 9, code: 'server_error', message: 'Something broke', param: null },
    ];
    expect((await run(() => streamed(midway)))![0]).toBe('busy');
    // A stream that ends with no final response.
    expect((await run(() => streamed(answerEvents(JSON.stringify(GOOD_ANSWERS.hpa)).slice(0, -1))))![0]).toBe('busy');
    // In a browser, OpenAI's error answers can't be read (they carry no CORS
    // header), so a wrong key looks like a failed connection.
    const blocked = (() => Promise.reject(new TypeError('Load failed'))) as unknown as () => Response;
    expect(await run(blocked)).toEqual(['network', expect.stringMatching(/API key is copied in full and that the account has credit/)]);
  });

  it('checks the text and the key before sending anything', async () => {
    const api = fakeApi(() => streamed(answerEvents('{}')));
    await expect(extractChart('   ', { apiKey: 'k', fetch: api.fetch })).rejects.toThrow('Write or paste a paragraph first.');
    await expect(extractChart('Text', { apiKey: ' ', fetch: api.fetch })).rejects.toThrow('Add your OpenAI API key first.');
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
      const f = FIXTURES.find((x) => String(s.body.input).includes(x.paragraph))!;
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
    const down = await runSelfTest({ apiKey: 'k', fetch: fakeApi(() => apiError(401, 'invalid_api_key', 'Incorrect API key provided.')).fetch });
    expect(down.every((r) => r.state === 'failed' && /not accepted/.test(r.error!))).toBe(true);
  });
});

describe('cost of a request', () => {
  it('uses the list price and rounds for display', async () => {
    const { requestCost, formatCost } = await import('./model');
    expect(requestCost(1_000_000, 0)).toBe(2);
    expect(requestCost(0, 1_000_000)).toBe(10);
    expect(formatCost(requestCost(1300, 2500))).toBe('$0.03');
    expect(formatCost(0.004)).toBe('under $0.01');
  });
});
