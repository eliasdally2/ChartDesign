/**
 * The call to Claude: a paragraph in, a checked extraction out. It runs in
 * the browser with the user's own API key, straight to the Anthropic API
 * (the app has no server). The answer streams in, which keeps Safari from
 * dropping a request that waits a while for the first words.
 */
import Anthropic from '@anthropic-ai/sdk';
import { checkExtraction, EXTRACTION_SCHEMA, type Checked } from './extraction';
import { SYSTEM_PROMPT, userMessage } from './prompt';

export const AI_MODEL = 'claude-opus-5-5';
export const AI_MODEL_NAME = 'Claude Opus 5.5';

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
  /** The model that wrote the answer (another one when the request fell back). */
  model: string;
  inputTokens: number;
  outputTokens: number;
}

const MAX_PARAGRAPH = 20000;

/** Sends the paragraph to Claude and returns the boxes and connections it found, checked. */
export async function extractChart(paragraph: string, opts: ExtractOptions): Promise<ExtractResult> {
  const text = paragraph.trim();
  if (!text) throw new AIError('Write or paste a paragraph first.', 'other');
  if (text.length > MAX_PARAGRAPH) {
    throw new AIError(`The text is ${text.length.toLocaleString()} characters long; split it into parts under ${MAX_PARAGRAPH.toLocaleString()}.`, 'too-long');
  }
  if (!opts.apiKey.trim()) throw new AIError('Add your Anthropic API key first.', 'key');

  const client = new Anthropic({
    apiKey: opts.apiKey.trim(),
    // The key is the user's own, kept on their device, and sent only to the API.
    dangerouslyAllowBrowser: true,
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    ...(opts.baseURL ? { baseURL: opts.baseURL } : {}),
    maxRetries: 2,
    timeout: 5 * 60 * 1000,
  });

  let message: Anthropic.Beta.BetaMessage;
  try {
    const stream = client.beta.messages.stream(
      {
        model: AI_MODEL,
        max_tokens: 16000,
        // If the model declines, the API runs the request again on a fallback model.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: EXTRACTION_SCHEMA } },
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userMessage(text) }],
      },
      { signal: opts.signal },
    );
    opts.onProgress?.({ phase: 'thinking', connections: 0 });
    stream.on('text', (_delta, snapshot) => {
      opts.onProgress?.({ phase: 'writing', connections: (snapshot.match(/"cause"/g) ?? []).length });
    });
    message = await stream.finalMessage();
  } catch (e) {
    throw toAIError(e, opts.signal);
  }

  if (message.stop_reason === 'refusal') {
    throw new AIError('Claude declined to make a chart from this text. Try rewording it, or build this part by hand.', 'refusal');
  }
  if (message.stop_reason === 'max_tokens') {
    throw new AIError('The answer was cut off because it ran too long. Try a shorter paragraph.', 'too-long');
  }
  // Text blocks in order; a fallback block (where another model took over) holds no text.
  const json = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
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
    model: message.model,
    inputTokens: message.usage.input_tokens,
    outputTokens: message.usage.output_tokens,
  };
}

/** Turns what the SDK throws into a message for the user. */
export function toAIError(e: unknown, signal?: AbortSignal): AIError {
  if (e instanceof AIError) return e;
  if (e instanceof Anthropic.APIUserAbortError || signal?.aborted) return new AIError('Stopped.', 'aborted');
  if (e instanceof Anthropic.AuthenticationError) {
    return new AIError('The API key was not accepted. Check that it is copied in full, or make a new one.', 'key');
  }
  if (e instanceof Anthropic.PermissionDeniedError) {
    return new AIError('This API key may not use this model. Check the key’s workspace and permissions.', 'key');
  }
  if (e instanceof Anthropic.PaymentRequiredError) {
    return new AIError('The account behind this key has no credit left. Add credit in the Claude Console.', 'credit');
  }
  if (e instanceof Anthropic.RateLimitError) {
    return new AIError('Too many requests in a short time. Wait a minute and try again.', 'limit');
  }
  if (e instanceof Anthropic.ContentTooLargeError) return new AIError('The text is too long for one request. Split it into parts.', 'too-long');
  if (e instanceof Anthropic.BadRequestError) {
    // Out of credit comes back as a 400 with a message saying so.
    if (/credit balance/i.test(e.message)) return new AIError('The account behind this key has no credit left. Add credit in the Claude Console.', 'credit');
    return new AIError(`The request was refused: ${apiMessage(e)}`, 'other');
  }
  if (e instanceof Anthropic.InternalServerError) {
    return new AIError('The Anthropic API is busy or having trouble. Try again in a moment.', 'busy');
  }
  if (e instanceof Anthropic.APIConnectionError) {
    return new AIError('Could not reach the Anthropic API. Check the internet connection and try again.', 'network');
  }
  if (e instanceof Anthropic.APIError) return new AIError(`The Anthropic API answered with an error: ${apiMessage(e)}`, 'other');
  return new AIError(`Something went wrong: ${(e as Error)?.message ?? String(e)}`, 'other');
}

function apiMessage(e: InstanceType<typeof Anthropic.APIError>): string {
  const body = e.error as { error?: { message?: string } } | undefined;
  return body?.error?.message ?? e.message;
}
