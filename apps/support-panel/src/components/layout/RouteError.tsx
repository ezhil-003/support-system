import { useQueryErrorResetBoundary } from '@tanstack/react-query';
import { useRouter, type ErrorComponentProps } from '@tanstack/react-router';
import { ErrorState } from '@/components/ui/States';

/** A loader or page failed: say so inside the shell, and let people retry. */
export function RouteError({ error }: ErrorComponentProps) {
  const router = useRouter();
  const { reset } = useQueryErrorResetBoundary();
  return (
    <ErrorState
      error={error}
      title="We couldn't load this page"
      onRetry={() => {
        reset();
        void router.invalidate();
      }}
    />
  );
}
