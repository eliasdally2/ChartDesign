/** Why an AI request did not give an answer, in words for the user. */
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
