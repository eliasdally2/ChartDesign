/**
 * The call to OpenAI: a paragraph in, a checked extraction out. It runs in
 * the browser with the user's own API key, straight to the OpenAI API (the
 * app has no server). The answer streams in, which keeps Safari from
 * dropping a request that waits a while for the first words.
 */
import OpenAI from 'openai';
import { checkExtraction, EXTRACTION_SCHEMA, type Checked } from './extraction';
import { AI_MODEL } from './model';
import { SYSTEM_PROMPT, userMessage } from './prompt';

export { AI_MODEL, AI_MODEL_NAME, AI_PROVIDER } from './model';

export type AIErrorCode = 'key' | 'credit' | 'refusal' | 'network' | 'busy' | 'limit' | 'too-long' | 'bad-answer' | 'aborted' | 'other';

export class AIError extends Error {
  constructor(
    message: string,
    readonly code: AIErrorCode,
  ) {
    super(message);
    this.name = 'AIError';
  }
}

export interface Progress {
  /** Thinking before writing, then writing the answer. */
  phase: 'thinking' | 'writing';
  /** Connections written so far. */
  connections: number;
}

export interface ExtractOptions {
  apiKey: string;
  signal?: AbortSignal;
  onProgress?: (p: Progress) => void;
  /** A fetch to use instead of the browser's (tests). */
  fetch?: typeof fetch;
  baseURL?: string;
}

export interface ExtractResult extends Checked {
  /** The model that wrote the answer, as the API names it. */
  model: string;
  inputTokens: number;
  /** Includes the tokens spent thinking. */
  outputTokens: number;
}

const MAX_PARAGRAPH = 20000;

const NO_CREDIT = 'The OpenAI account behind this key has no credit left. Add credit under Billing at platform.openai.com, then try again.';

/** Sends the paragraph to OpenAI and returns the boxes and connections it found, checked. */
export async function extractChart(paragraph: string, opts: ExtractOptions): Promise<ExtractResult> {
  const text = paragraph.trim();
  if (!text) throw new AIError('Write or paste a paragraph first.', 'other');
  if (text.length > MAX_PARAGRAPH) {
    throw new AIError(`The text is ${text.length.toLocaleString()} characters long; split it into parts under ${MAX_PARAGRAPH.toLocaleString()}.`, 'too-long');
  }
  if (!opts.apiKey.trim()) throw new AIError('Add your OpenAI API key first.', 'key');

  const client = new OpenAI({
    apiKey: opts.apiKey.trim(),
    // The key is the user's own, kept on their device, and sent only to the API.
    dangerouslyAllowBrowser: true,
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    ...(opts.baseURL ? { baseURL: opts.baseURL } : {}),
    maxRetries: 2,
    timeout: 5 * 60 * 1000,
  });

  let response: OpenAI.Responses.Response | undefined;
  let streamed = '';
  let refusal = '';
  try {
    const stream = await client.responses.create(
      {
        model: AI_MODEL,
        instructions: SYSTEM_PROMPT,
        input: userMessage(text),
        text: {
          format: {
            type: 'json_schema',
            name: 'flowchart',
            schema: EXTRACTION_SCHEMA as unknown as Record<string, unknown>,
            strict: true,
          },
        },
        reasoning: { effort: 'medium' },
        max_output_tokens: 16000,
        // Nothing is kept on OpenAI's side for later requests.
        store: false,
        stream: true,
      },
      { signal: opts.signal },
    );
    opts.onProgress?.({ phase: 'thinking', connections: 0 });
    for await (const ev of stream) {
      switch (ev.type) {
        case 'response.output_text.delta':
          streamed += ev.delta;
          opts.onProgress?.({ phase: 'writing', connections: (streamed.match(/"cause"/g) ?? []).length });
          break;
        case 'response.refusal.delta':
          refusal += ev.delta;
          break;
        case 'response.completed':
        case 'response.incomplete':
        case 'response.failed':
          response = ev.response;
          break;
        case 'error':
          throw streamError(ev.code, ev.message);
      }
    }
  } catch (e) {
    throw toAIError(e, opts.signal);
  }

  // Stopping can end the stream quietly, without an error.
  if (opts.signal?.aborted) throw new AIError('Stopped.', 'aborted');
  if (!response) throw new AIError('The answer stopped before it was finished. Try again.', 'busy');
  if (response.status === 'failed') {
    const err = response.error;
    throw new AIError(`OpenAI could not finish the answer${err?.message ? `: ${err.message}` : ''}. Try again in a moment.`, 'busy');
  }
  const parts = response.output.flatMap((item) => (item.type === 'message' ? item.content : []));
  if (refusal || parts.some((p) => p.type === 'refusal')) {
    throw new AIError('OpenAI declined to make a chart from this text. Try rewording it, or build this part by hand.', 'refusal');
  }
  if (response.status === 'incomplete') {
    const why = response.incomplete_details?.reason;
    if (why === 'content_filter') {
      throw new AIError('OpenAI stopped the answer because of its content rules. Try rewording the text, or build this part by hand.', 'refusal');
    }
    throw new AIError('The answer was cut off because it ran too long. Try a shorter paragraph.', 'too-long');
  }
  const json = parts.some((p) => p.type === 'output_text')
    ? parts.map((p) => (p.type === 'output_text' ? p.text : '')).join('')
    : streamed;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new AIError('The answer could not be read. Try again.', 'bad-answer');
  }
  let checked: Checked;
  try {
    checked = checkExtraction(raw);
  } catch (e) {
    throw new AIError(`The answer could not be used: ${(e as Error).message}`, 'bad-answer');
  }
  return {
    ...checked,
    model: response.model,
    inputTokens: response.usage?.input_tokens ?? 0,
    outputTokens: response.usage?.output_tokens ?? 0,
  };
}

/** An error the API sent in the middle of the answer. */
function streamError(code: string | null, message: string): AIError {
  if (code === 'insufficient_quota') return new AIError(NO_CREDIT, 'credit');
  if (code === 'rate_limit_exceeded') return new AIError('Too many requests in a short time. Wait a minute and try again.', 'limit');
  if (code === 'server_error') return new AIError('OpenAI is busy or having trouble. Try again in a moment.', 'busy');
  return new AIError(`OpenAI stopped with an error: ${message}`, 'other');
}

/** Turns what the SDK throws into a message for the user. */
export function toAIError(e: unknown, signal?: AbortSignal): AIError {
  if (e instanceof AIError) return e;
  if (e instanceof OpenAI.APIUserAbortError || signal?.aborted) return new AIError('Stopped.', 'aborted');
  if (e instanceof OpenAI.AuthenticationError) {
    return new AIError('The API key was not accepted. Check that it is copied in full, or make a new one.', 'key');
  }
  if (e instanceof OpenAI.PermissionDeniedError) {
    return new AIError(`This API key may not be used for this: ${apiMessage(e)}`, 'key');
  }
  if (e instanceof OpenAI.NotFoundError) {
    return new AIError(`The model was not found for this key: ${apiMessage(e)}`, 'other');
  }
  if (e instanceof OpenAI.RateLimitError) {
    if (e.code === 'insufficient_quota') return new AIError(NO_CREDIT, 'credit');
    return new AIError('Too many requests in a short time. Wait a minute and try again.', 'limit');
  }
  if (e instanceof OpenAI.BadRequestError) {
    if (e.code === 'context_length_exceeded') return new AIError('The text is too long for one request. Split it into parts.', 'too-long');
    return new AIError(`The request was refused: ${apiMessage(e)}`, 'other');
  }
  if (e instanceof OpenAI.InternalServerError) {
    return new AIError('OpenAI is busy or having trouble. Try again in a moment.', 'busy');
  }
  if (e instanceof OpenAI.APIConnectionError) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return new AIError('This device is offline. Connect to the internet and try again.', 'network');
    }
    // A browser hides why OpenAI turned a request away: a wrong key or an
    // account with no credit looks the same here as a dropped connection.
    return new AIError(
      'Could not get an answer from OpenAI. Check that the API key is copied in full and that the account has credit, then check the internet connection and try again.',
      'network',
    );
  }
  if (e instanceof OpenAI.APIError) {
    // No status: an error event in the middle of the answer.
    if (e.status === undefined) return streamError(e.code ?? null, apiMessage(e));
    if (e.code === 'insufficient_quota') return new AIError(NO_CREDIT, 'credit');
    return new AIError(`OpenAI answered with an error: ${apiMessage(e)}`, 'other');
  }
  return new AIError(`Something went wrong: ${(e as Error)?.message ?? String(e)}`, 'other');
}

function apiMessage(e: InstanceType<typeof OpenAI.APIError>): string {
  const body = e.error as { message?: string } | undefined;
  return body?.message ?? e.message;
}
