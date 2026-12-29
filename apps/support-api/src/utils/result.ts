import type { Result } from '@support-system/result';

export function unwrapOrThrow<T, E>(result: Result<T, E>): T {
  if (result.isErr()) {
    throw result.error;
  }
  return result.value;
}
