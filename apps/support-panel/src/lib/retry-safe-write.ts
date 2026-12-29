import { useState } from 'react';
import { isApiError } from '@/lib/api/errors';

export interface WriteAttempt<TState> {
  /** Sent as `Idempotency-Key`. */
  readonly key: string;
  /** Work that a retry can reuse, such as a file that is already uploaded. */
  state?: TState;
}

/** `crypto.randomUUID` is missing on plain-http origins; this is not. */
function newKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/** No answer, or a server failure: the write may still have gone through. */
function outcomeUnknown(error: unknown): boolean {
  return !isApiError(error) || error.status === 0 || error.status >= 500;
}

/**
 * Makes pressing "Send" again safe. While the outcome of a write is unknown,
 * repeating the same content reuses its key, so the API answers with the first
 * result instead of saving twice. Changed content, a success, or a clear
 * refusal (4xx) starts over with a new key.
 */
export class RetrySafeWrite<TState = never> {
  #pending: { content: string; attempt: WriteAttempt<TState> } | null = null;

  async run<TResult>(
    content: unknown,
    send: (attempt: WriteAttempt<TState>) => Promise<TResult>,
  ): Promise<TResult> {
    const serialized = JSON.stringify(content);
    if (this.#pending?.content !== serialized) {
      this.#pending = { content: serialized, attempt: { key: newKey() } };
    }
    try {
      const result = await send(this.#pending.attempt);
      this.#pending = null;
      return result;
    } catch (error) {
      if (!outcomeUnknown(error)) this.#pending = null;
      throw error;
    }
  }
}

export function useRetrySafeWrite<TState = never>(): RetrySafeWrite<TState> {
  return useState(() => new RetrySafeWrite<TState>())[0];
}
