import type { ReactNode } from 'react';
import { userMessage } from '@/lib/api/errors';
import { Alert } from './Alert';
import { Button } from './Button';
import { Card } from './Card';

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="border-2 border-dashed border-line-strong bg-sheet px-6 py-12 text-center">
      <p className="text-base font-bold">{title}</p>
      {description ? (
        <p className="mx-auto mt-1 max-w-sm text-sm text-ink-soft">
          {description}
        </p>
      ) : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  title = "We couldn't load this",
}: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}) {
  return (
    <Card className="space-y-3 p-4">
      <Alert
        tone="error"
        action={
          onRetry ? (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              Try again
            </Button>
          ) : undefined
        }
      >
        <strong>{title}.</strong> {userMessage(error)}
      </Alert>
    </Card>
  );
}
