/** The model that reads paragraphs, and what a request costs. */
export const AI_PROVIDER = 'OpenAI';
export const AI_MODEL = 'gpt-6.2-sol';
export const AI_MODEL_NAME = 'GPT-6.2 Sol';

/** List price in US dollars per million tokens (thinking counts as output). */
const PRICE = { input: 2, output: 10 };

export function requestCost(inputTokens: number, outputTokens: number): number {
  return (inputTokens * PRICE.input + outputTokens * PRICE.output) / 1e6;
}

export function formatCost(dollars: number): string {
  return dollars < 0.01 ? 'under $0.01' : `$${dollars.toFixed(2)}`;
}
