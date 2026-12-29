import { useState } from 'react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import {
  formatAiErrorMessage,
  useSummarizeTicket,
} from '@/features/ai/queries';

/** On request only: a summary nobody reads is tokens spent for nothing. */
export function SummaryCard({ ticketId }: { ticketId: string }) {
  const summarize = useSummarizeTicket();
  const [error, setError] = useState<string | null>(null);
  const result = summarize.data;

  function run() {
    setError(null);
    summarize.mutate(
      { ticketId },
      { onError: (cause) => setError(formatAiErrorMessage(cause)) },
    );
  }

  return (
    <Card>
      <CardHeader
        title="Summary"
        action={
          <span className="text-[11px] font-bold text-ink-faint">
            AI suggestion, review before use
          </span>
        }
      />
      <div className="space-y-3 p-4">
        {error ? <Alert tone="error">{error}</Alert> : null}
        {result ? (
          <>
            <p className="text-xs whitespace-pre-wrap break-words">
              {result.summary}
            </p>
            <p className="text-[11px] text-ink-faint">
              {result.newMessages === 0
                ? 'Nothing new since this was written.'
                : `Includes ${result.messageCount} message${result.messageCount === 1 ? '' : 's'}.`}
            </p>
          </>
        ) : null}
        <Button
          variant="secondary"
          size="sm"
          loading={summarize.isPending}
          onClick={run}
        >
          <Icon name="sparkle" size={14} />
          {result ? 'Update summary' : 'Summarize conversation'}
        </Button>
      </div>
    </Card>
  );
}
