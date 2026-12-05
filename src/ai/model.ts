/**
 * The model the app asks, and its price, apart from the API client so the
 * page can name them without loading the SDK.
 */
export const AI_MODEL = 'claude-opus-5-5';
export const AI_MODEL_NAME = 'Claude Opus 5.5';

/** US dollars per million tokens, read and written. */
const PRICE = { input: 4, output: 20 };

/** What one request cost, in US dollars, at the model's list price. */
export function requestCost(inputTokens: number, outputTokens: number): number {
  return (inputTokens * PRICE.input + outputTokens * PRICE.output) / 1e6;
}

/** "$0.04", or "under $0.01". */
export function formatCost(dollars: number): string {
  return dollars < 0.01 ? 'under $0.01' : `$${dollars.toFixed(2)}`;
}
