import { Suspense, type ReactNode } from 'react';
import { QueryErrorResetBoundary } from '@tanstack/react-query';
import { CatchBoundary } from '@tanstack/react-router';
import { ErrorState } from './States';

/**
 * Loading and error states for one part of a page that reads its data with
 * `useSuspenseQuery`. The rest of the page stays usable in both.
 */
export function AsyncBoundary({
  fallback,
  errorTitle,
  resetKey,
  children,
}: {
  fallback: ReactNode;
  errorTitle: string;
  /** Changing it (new filters, new page) clears an earlier error. */
  resetKey: string;
  children: ReactNode;
}) {
  return (
    <QueryErrorResetBoundary>
      {({ reset: resetQueries }) => (
        <CatchBoundary
          getResetKey={() => resetKey}
          errorComponent={({ error, reset }) => (
            <ErrorState
              error={error}
              title={errorTitle}
              onRetry={() => {
                resetQueries();
                reset();
              }}
            />
          )}
        >
          <Suspense fallback={fallback}>{children}</Suspense>
        </CatchBoundary>
      )}
    </QueryErrorResetBoundary>
  );
}
