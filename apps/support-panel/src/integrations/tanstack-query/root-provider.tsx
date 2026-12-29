import { QueryClient } from '@tanstack/react-query';
import { isApiError } from '@/lib/api/errors';

/** Never retry a 4xx: it would fail the same way. One retry for the rest. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (isApiError(error) && error.status >= 400 && error.status < 500) {
    return false;
  }
  return failureCount < 1;
}

export function getContext() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: shouldRetry,
        refetchOnWindowFocus: true,
      },
      mutations: { retry: false },
    },
  });

  return { queryClient };
}
