import { inPage } from '../page';

/** The model that reads paragraphs, and what a request costs. In the page built for Claude, Claude answers, on the viewer's own plan. */
export const AI_PROVIDER = inPage() ? 'Claude' : 'OpenAI';
export const AI_MODEL = 'gpt-6.2-sol';
export const AI_MODEL_NAME = inPage() ? 'Claude' : 'GPT-6.2 Sol';

/** List price in US dollars per million tokens (thinking counts as output). */
const PRICE = { input: 2, output: 10 };

export function requestCost(inputTokens: number, outputTokens: number): number {
  return (inputTokens * PRICE.input + outputTokens * PRICE.output) / 1e6;
}

export function formatCost(dollars: number): string {
  return dollars < 0.01 ? 'under $0.01' : `$${dollars.toFixed(2)}`;
}
