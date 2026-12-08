/**
 * The AI in the page built for Claude: the same requests as the OpenAI ones
 * (instructions, a message, an answer in a JSON shape), asked of Claude on the
 * viewer's own account. No key is needed; Claude asks the viewer the first time.
 */
import { AIError } from './errors';

/** A part of a message: words, or a picture as a data URL. */
interface Part {
  type: string;
  text?: string;
  image_url?: string;
}

/** The message, as the OpenAI requests write it: text, or turns of text and pictures. */
export type PageInput = string | { role?: string; content: string | Part[] }[];

export interface PageRequest {
  /** The answer format's name. */
  name: string;
  schema: object;
  instructions: string;
  input: PageInput;
  maxTokens: number;
}

export interface SampleOptions {
  signal?: AbortSignal;
  onText?: (update: { text: string; delta: string }) => void;
  images?: Blob[];
  modelTier?: 'quick' | 'default' | 'complex';
  cache?: boolean;
}

/** The page's `sample` capability: `json` asks Claude and parses the answer. */
export interface Sample {
  (input: string, options?: SampleOptions): Promise<{ text: string; truncated: boolean }>;
  json(input: string, options?: SampleOptions): Promise<unknown>;
}

/** Short answers for which the quick model is enough, and which may be replayed for a few minutes. */
const QUICK = new Set(['chart_name', 'text_formatting']);

/** One prompt of the instructions, the message and the answer's shape; the pictures go apart. */
export function pagePrompt(req: PageRequest): { prompt: string; images: string[] } {
  const words: string[] = [];
  const images: string[] = [];
  if (typeof req.input === 'string') words.push(req.input);
  else {
    for (const turn of req.input) {
      if (typeof turn.content === 'string') words.push(turn.content);
      else
        for (const p of turn.content) {
          if (typeof p.text === 'string') words.push(p.text);
          if (typeof p.image_url === 'string') images.push(p.image_url);
        }
    }
  }
  const prompt = [
    req.instructions.trim(),
    words.join('\n\n').trim(),
    `Answer with only the JSON value, and no other text. It follows this JSON Schema, with every property it lists and no others:\n${JSON.stringify(req.schema)}`,
  ].join('\n\n');
  return { prompt, images };
}

/** A data URL's picture as a file. */
export function dataUrlBlob(url: string): Blob {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(url);
  if (!m) throw new AIError('The picture could not be read. Choose it again.', 'other');
  const type = m[1] ?? 'application/octet-stream';
  const text = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
  return new Blob([bytes], { type });
}

const stopped = () => new AIError('Stopped.', 'aborted');

/** What Claude's refusal to answer means for the user. */
export function pageError(e: unknown, signal?: AbortSignal): AIError {
  if (e instanceof AIError) return e;
  const { code, reason } = (e ?? {}) as { code?: string; reason?: string };
  if (code === 'cancelled' || signal?.aborted) return stopped();
  switch (code) {
    case 'not_granted':
      return new AIError('Claude was not allowed for this page. Reload the page, and choose Allow when Claude asks.', 'key');
    case 'sampling_disabled':
      return new AIError('Claude is not available for this account, so the AI cannot run here.', 'key');
    case 'session_expired':
      return new AIError('Sign in to Claude again, then try again.', 'key');
    case 'rate_limited':
      return reason === 'usage_limit'
        ? new AIError('Your Claude usage limit is reached. Try again once it resets.', 'limit')
        : new AIError('Too many requests in a short time. Wait a minute and try again.', 'limit');
    case 'refused':
      return new AIError('Claude declined to answer this. Try rewording it, or build this part by hand.', 'refusal');
    case 'prompt_too_large':
      return new AIError('The text is too long for one request. Split it into parts.', 'too-long');
    case 'invalid_json':
    case 'empty_completion':
      return new AIError('The answer could not be read. Try again.', 'bad-answer');
    case 'image_rejected':
    case 'images_unavailable':
      return new AIError('This picture could not be sent to Claude. Try a JPEG or PNG photo of the chart.', 'other');
    case 'not_declared':
    case 'capability_disabled':
    case 'capability_removed':
    case 'invalid_request':
    case 'transform_error':
      return new AIError('The AI is not available in this view of the page.', 'other');
    default:
      return new AIError('Claude is busy or could not be reached. Try again in a moment.', 'busy');
  }
}

/** Asks Claude for the answer in the request's JSON shape; `onText` gets the answer's text so far. */
export async function askClaude(
  sample: Sample | null,
  req: PageRequest,
  signal?: AbortSignal,
  onText?: (soFar: string) => void,
): Promise<{ raw: unknown; model: string; inputTokens: number; outputTokens: number }> {
  if (!sample) throw new AIError('The AI is not available here: open this page in Claude to use it.', 'other');
  if (signal?.aborted) throw stopped();
  const { prompt, images } = pagePrompt(req);
  const quick = QUICK.has(req.name);
  let raw: unknown;
  try {
    raw = await sample.json(prompt, {
      modelTier: quick ? 'quick' : 'default',
      ...(quick ? {} : { cache: false }),
      ...(signal ? { signal } : {}),
      ...(onText ? { onText: ({ text }: { text: string }) => onText(text) } : {}),
      ...(images.length ? { images: images.map(dataUrlBlob) } : {}),
    });
  } catch (e) {
    throw pageError(e, signal);
  }
  if (signal?.aborted) throw stopped();
  return { raw, model: 'Claude', inputTokens: 0, outputTokens: 0 };
}
