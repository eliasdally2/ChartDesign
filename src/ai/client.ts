/**
 * The calls to OpenAI: a paragraph in, a checked chart out. They run in the
 * browser with the user's own API key, straight to the OpenAI API (the app has
 * no server). The first request drafts the chart (what the paragraph says, its
 * terms and its steps, then the boxes and arrows); the second checks the draft
 * against the paragraph, puts it right, and adds medical notes. Answers stream
 * in, which keeps Safari from dropping a request that waits a while for the
 * first words.
 */
import OpenAI from 'openai';
import { chartToNL } from '../model/nl';
import { termList, type KnownTerm } from '../model/terms';
import {
  CHECK_SCHEMA,
  DRAFT_SCHEMA,
  mapToTerms,
  readCheck,
  readDraft,
  termsInOwnWords,
  type Checked,
  type Draft,
  type ExtractedTerm,
  type MedicalNote,
} from './extraction';
import { FORMAT_PROMPT, FORMAT_SCHEMA, formatMessage, readFormatAnswer, type FormatFix } from './format';
import { AI_MODEL } from './model';
import { NAME_PROMPT, NAME_SCHEMA, nameMessage, readName } from './naming';
import { PICTURE_MESSAGE, PICTURE_PROMPT, PICTURE_SCHEMA, readPicture, type PictureRead } from './picture';
import type { Chart } from '../model/types';
import { CHANGE_SCHEMA, readChange, type ChartChange } from './change';
import { CHANGE_PROMPT, changeMessage, CHECK_PROMPT, checkMessage, DRAFT_PROMPT, draftMessage } from './prompt';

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
  /** Reading the paragraph (thinking), writing the draft, then checking it. */
  phase: 'thinking' | 'writing' | 'checking';
  /** Connections in the draft so far. */
  connections: number;
}

/** What every request needs. */
export interface RequestOptions {
  apiKey: string;
  signal?: AbortSignal;
  /** A fetch to use instead of the browser's (tests). */
  fetch?: typeof fetch;
  baseURL?: string;
}

export interface ExtractOptions extends RequestOptions {
  onProgress?: (p: Progress) => void;
  /** The chart's terms: the model reuses them for the same things. */
  terms?: KnownTerm[];
  /** The chart the paragraph adds to, written as its lines: the answer keeps what it shows. */
  current?: string;
}

function makeClient(opts: RequestOptions, timeout: number): OpenAI {
  return new OpenAI({
    apiKey: opts.apiKey.trim(),
    // The key is the user's own, kept on their device, and sent only to the API.
    dangerouslyAllowBrowser: true,
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    ...(opts.baseURL ? { baseURL: opts.baseURL } : {}),
    maxRetries: 2,
    timeout,
  });
}

export interface ExtractResult extends Checked {
  /** The model that wrote the answer, as the API names it. */
  model: string;
  /** Both requests together. */
  inputTokens: number;
  /** Both requests together, including the tokens spent thinking. */
  outputTokens: number;
  /** What the paragraph says, from the draft. */
  summary: string;
  /** Its steps in order, from the draft. */
  progression: string[];
  /** The chart's terms, with what each stands for, from the check. */
  terms: ExtractedTerm[];
  /** What the check put right in the draft. */
  fixes: string[];
  /** Medical notes on the paragraph: shown, never applied by themselves. */
  notes: MedicalNote[];
  /** Texts written another way than an existing term, and the term used instead. */
  matched: { from: string; to: string }[];
}

const MAX_PARAGRAPH = 20000;

const NO_CREDIT = 'The OpenAI account behind this key has no credit left. Add credit under Billing at platform.openai.com, then try again.';

/** Drafts a chart from the paragraph, has it checked, and returns the checked chart with what was found. */
export async function extractChart(paragraph: string, opts: ExtractOptions): Promise<ExtractResult> {
  const text = paragraph.trim();
  if (!text) throw new AIError('Write or paste a paragraph first.', 'other');
  if (text.length > MAX_PARAGRAPH) {
    throw new AIError(`The text is ${text.length.toLocaleString()} characters long; split it into parts under ${MAX_PARAGRAPH.toLocaleString()}.`, 'too-long');
  }
  if (!opts.apiKey.trim()) throw new AIError('Add your OpenAI API key first.', 'key');

  const client = makeClient(opts, 5 * 60 * 1000);
  const terms = opts.terms ?? [];

  opts.onProgress?.({ phase: 'thinking', connections: 0 });
  const first = await streamJSON(
    client,
    { name: 'flowchart_draft', schema: DRAFT_SCHEMA, instructions: DRAFT_PROMPT, input: draftMessage(text, terms, opts.current), maxTokens: 16000 },
    opts,
    (soFar) => opts.onProgress?.({ phase: 'writing', connections: (soFar.match(/"cause"/g) ?? []).length }),
  );
  let draft: Draft;
  try {
    draft = readDraft(first.raw).draft;
  } catch (e) {
    throw new AIError(`The answer could not be used: ${(e as Error).message}`, 'bad-answer');
  }

  // An unchecked chart is not used: the check is what holds it to the paragraph.
  const unchecked = (e: unknown) => {
    const err = toAIError(e, opts.signal);
    return err.code === 'aborted' ? err : new AIError(`The chart was written but could not be checked, so it was not used: ${err.message}`, err.code);
  };
  opts.onProgress?.({ phase: 'checking', connections: draft.connections.length });
  let check: ReturnType<typeof readCheck>;
  let second: Streamed;
  try {
    second = await streamJSON(
      client,
      { name: 'flowchart_check', schema: CHECK_SCHEMA, instructions: CHECK_PROMPT, input: checkMessage(text, terms, draft, opts.current), maxTokens: 20000 },
      opts,
    );
  } catch (e) {
    throw unchecked(e);
  }
  try {
    check = readCheck(second.raw, draft);
  } catch (e) {
    throw unchecked(new AIError(`The answer could not be used: ${(e as Error).message}`, 'bad-answer'));
  }

  const mapped = mapToTerms(check.checked.extraction, terms);
  const own = termsInOwnWords(check.terms, check.notes, terms);
  return {
    extraction: mapped.extraction,
    problems: check.checked.problems,
    summary: draft.summary,
    progression: draft.progression,
    terms: own.terms,
    fixes: check.fixes,
    notes: own.notes,
    matched: mapped.matched,
    model: second.model,
    inputTokens: first.inputTokens + second.inputTokens,
    outputTokens: first.outputTokens + second.outputTokens,
  };
}

/** The most texts one formatting check takes. */
export const MAX_FORMAT_TEXTS = 60;

/**
 * Asks which of these short texts have notation typed plainly ("H1 receptor",
 * "CO2") and how each should be written (H₁, CO₂). Only changes of formatting
 * come back: an answer that rewords a text is left out.
 */
export async function checkFormatting(texts: string[], opts: RequestOptions): Promise<{ fixes: FormatFix[]; inputTokens: number; outputTokens: number }> {
  const asked = texts.slice(0, MAX_FORMAT_TEXTS);
  if (!asked.length) return { fixes: [], inputTokens: 0, outputTokens: 0 };
  if (!opts.apiKey.trim()) throw new AIError('Add your OpenAI API key first.', 'key');
  const res = await streamJSON(
    makeClient(opts, 60 * 1000),
    { name: 'text_formatting', schema: FORMAT_SCHEMA, instructions: FORMAT_PROMPT, input: formatMessage(asked), maxTokens: 4000, effort: 'low' },
    opts,
  );
  return { fixes: readFormatAnswer(res.raw, asked), inputTokens: res.inputTokens, outputTokens: res.outputTokens };
}

/** Names the chart after what it shows. The name is empty when the chart gives nothing to name it by. */
export async function nameChart(chart: Chart, opts: RequestOptions): Promise<{ name: string; inputTokens: number; outputTokens: number }> {
  if (!opts.apiKey.trim()) throw new AIError('Add your OpenAI API key first.', 'key');
  const res = await streamJSON(
    makeClient(opts, 60 * 1000),
    { name: 'chart_name', schema: NAME_SCHEMA, instructions: NAME_PROMPT, input: nameMessage(chart), maxTokens: 2000, effort: 'low' },
    opts,
  );
  return { name: readName(res.raw), inputTokens: res.inputTokens, outputTokens: res.outputTokens };
}

/** A change to the chart, asked in a sentence: the answer's list of changes, to be made with `applyChanges`. */
export async function changeChart(
  chart: Chart,
  instruction: string,
  opts: RequestOptions,
): Promise<{ summary: string; changes: ChartChange[]; inputTokens: number; outputTokens: number }> {
  if (!opts.apiKey.trim()) throw new AIError('Add your OpenAI API key first.', 'key');
  const asked = instruction.trim();
  if (!asked) throw new AIError('Say what to change first.', 'other');
  const terms = termList(chart).map(({ text, meaning, other }) => ({ text, meaning, other }));
  const res = await streamJSON(
    makeClient(opts, 2 * 60 * 1000),
    { name: 'chart_change', schema: CHANGE_SCHEMA, instructions: CHANGE_PROMPT, input: changeMessage(chartToNL(chart).nl.text, asked, terms), maxTokens: 8000, effort: 'low' },
    opts,
  );
  try {
    return { ...readChange(res.raw), inputTokens: res.inputTokens, outputTokens: res.outputTokens };
  } catch (e) {
    throw new AIError(`The answer could not be used: ${(e as Error).message}`, 'bad-answer');
  }
}

/**
 * Reads the flowchart in a picture (a data URL): its boxes with their rows,
 * its arrows with their types and labels, its title and its terms.
 */
export async function chartFromImage(
  image: string,
  opts: RequestOptions & { onProgress?: (p: Progress) => void },
): Promise<{ read: PictureRead; model: string; inputTokens: number; outputTokens: number }> {
  if (!opts.apiKey.trim()) throw new AIError('Add your OpenAI API key first.', 'key');
  if (!image) throw new AIError('Choose a picture of a chart first.', 'other');
  opts.onProgress?.({ phase: 'thinking', connections: 0 });
  const res = await streamJSON(
    makeClient(opts, 5 * 60 * 1000),
    {
      name: 'flowchart_picture',
      schema: PICTURE_SCHEMA,
      instructions: PICTURE_PROMPT,
      input: [
        {
          role: 'user',
          content: [
            { type: 'input_text', text: PICTURE_MESSAGE },
            { type: 'input_image', image_url: image, detail: 'high' },
          ],
        },
      ],
      maxTokens: 16000,
    },
    opts,
    (soFar) => opts.onProgress?.({ phase: 'writing', connections: (soFar.match(/"cause"/g) ?? []).length }),
  );
  let read: PictureRead;
  try {
    read = readPicture(res.raw);
  } catch {
    throw new AIError('No chart was found in this picture. Try a clearer photo, taken straight on, with the whole chart in it.', 'bad-answer');
  }
  return { read, model: res.model, inputTokens: res.inputTokens, outputTokens: res.outputTokens };
}

interface Request {
  /** The answer format's name. */
  name: string;
  schema: object;
  instructions: string;
  input: string | OpenAI.Responses.ResponseInput;
  maxTokens: number;
  /** How hard the model thinks before answering; medium when absent. */
  effort?: 'low' | 'medium';
}

interface Streamed {
  /** The answer, parsed. */
  raw: unknown;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/** One request for JSON in the given shape, streamed; `onText` gets the answer's text so far. */
async function streamJSON(client: OpenAI, req: Request, opts: RequestOptions, onText?: (soFar: string) => void): Promise<Streamed> {
  let response: OpenAI.Responses.Response | undefined;
  let streamed = '';
  let refusal = '';
  try {
    const stream = await client.responses.create(
      {
        model: AI_MODEL,
        instructions: req.instructions,
        input: req.input,
        text: { format: { type: 'json_schema', name: req.name, schema: req.schema as Record<string, unknown>, strict: true } },
        reasoning: { effort: req.effort ?? 'medium' },
        max_output_tokens: req.maxTokens,
        // Nothing is kept on OpenAI's side for later requests.
        store: false,
        stream: true,
      },
      { signal: opts.signal },
    );
    for await (const ev of stream) {
      switch (ev.type) {
        case 'response.output_text.delta':
          streamed += ev.delta;
          onText?.(streamed);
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
  const json = parts.some((p) => p.type === 'output_text') ? parts.map((p) => (p.type === 'output_text' ? p.text : '')).join('') : streamed;
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new AIError('The answer could not be read. Try again.', 'bad-answer');
  }
  return { raw, model: response.model, inputTokens: response.usage?.input_tokens ?? 0, outputTokens: response.usage?.output_tokens ?? 0 };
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
