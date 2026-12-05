/**
 * A stand-in for the API in tests: it records what was sent and replies with
 * a recorded event stream, as the Responses API streams an answer.
 */
import { AI_MODEL } from './model';

export interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export function sse(events: Record<string, unknown>[]): string {
  return events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

export interface AnswerOpts {
  /** How the response ends. */
  status?: 'completed' | 'incomplete' | 'failed';
  incomplete?: 'max_output_tokens' | 'content_filter';
  /** The model declines instead of answering. */
  refusal?: string;
  model?: string;
}

/** The final response object, as the API sends it in the last event. */
export function finalResponse(json: string, opts: AnswerOpts = {}): Record<string, unknown> {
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
export function answerEvents(json: string, opts: AnswerOpts = {}): Record<string, unknown>[] {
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

export function fakeApi(reply: (sent: Sent) => Response): { fetch: typeof fetch; sent: Sent[] } {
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

export const streamed = (events: Record<string, unknown>[]) =>
  new Response(sse(events), { status: 200, headers: { 'content-type': 'text/event-stream' } });

export const apiError = (status: number, code: string | null, message: string, type = 'invalid_request_error') =>
  new Response(JSON.stringify({ error: { message, type, param: null, code } }), {
    status,
    headers: { 'content-type': 'application/json', 'retry-after-ms': '1' },
  });
