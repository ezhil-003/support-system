import { useState } from 'react';
import type { TicketDetailDto } from '@support-system/contracts';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { toast } from '@/components/ui/toast-store';
import { formatAiErrorMessage, useClassifyTicket } from '@/features/ai/queries';
import {
  CategoryChip,
  PriorityBadge,
} from '@/features/tickets/components/Badges';
import { useAgentUpdateTicket } from '@/features/tickets/queries';
import { formatDateTime, formatRelative } from '@/lib/format';

export function AiAnalysisPanel({ ticket }: { ticket: TicketDetailDto }) {
  const classify = useClassifyTicket(ticket.id);
  const update = useAgentUpdateTicket(ticket.id);
  const [aiError, setAiError] = useState<string | null>(null);

  const analysis = ticket.aiAnalysis ?? null;
  const alreadyMatches =
    analysis !== null &&
    analysis.category === ticket.category &&
    analysis.priority === ticket.priority;

  async function handleRunAnalysis() {
    setAiError(null);
    try {
      await classify.mutateAsync({ ticketId: ticket.id });
      toast.success('AI analysis updated');
    } catch (error) {
      setAiError(formatAiErrorMessage(error));
    }
  }

  async function handleApplySuggestion() {
    if (!analysis) return;
    setAiError(null);
    try {
      await update.mutateAsync({
        category: analysis.category,
        priority: analysis.priority,
      });
      toast.success('Suggested category and priority applied');
    } catch (error) {
      toast.error(formatAiErrorMessage(error));
    }
  }

  async function handleCopyResolution() {
    if (!analysis) return;
    try {
      await navigator.clipboard.writeText(analysis.suggestedResolution);
      toast.success('Suggested resolution copied');
    } catch {
      toast.error("Couldn't access clipboard");
    }
  }

  return (
    <Card>
      <CardHeader
        title="AI analysis"
        action={
          <span className="text-[11px] font-bold text-ink-faint">
            AI suggestion, review before use
          </span>
        }
      />
      <div className="space-y-4 p-4">
        {aiError ? <Alert tone="error">{aiError}</Alert> : null}

        {!analysis ? (
          <div className="space-y-3">
            <p className="text-xs text-ink-soft">
              No AI triage analysis is stored for this ticket yet. Run analysis
              to generate a suggested category, priority, summary, and next
              steps.
            </p>
            <Button
              variant="secondary"
              size="sm"
              loading={classify.isPending}
              onClick={() => void handleRunAnalysis()}
            >
              <Icon name="sparkle" size={14} />
              Run analysis
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-faint">
                Summary
              </p>
              <p className="text-xs whitespace-pre-wrap break-words text-ink">
                {analysis.summary}
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-faint">
                Suggested classification
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <CategoryChip category={analysis.category} />
                <PriorityBadge priority={analysis.priority} />
                {analysis.sentiment ? (
                  <span className="text-[11px] font-bold text-ink-soft">
                    Customer sounds {analysis.sentiment}
                  </span>
                ) : null}
                <Button
                  variant="primary"
                  size="sm"
                  loading={update.isPending}
                  disabled={alreadyMatches}
                  onClick={() => void handleApplySuggestion()}
                >
                  <Icon name="check" size={14} />
                  {alreadyMatches ? 'Applied' : 'Apply suggestion'}
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-faint">
                  Suggested resolution
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleCopyResolution()}
                >
                  <Icon name="copy" size={14} />
                  Copy
                </Button>
              </div>
              <p className="border-2 border-line bg-paper p-2.5 text-xs whitespace-pre-wrap break-words text-ink">
                {analysis.suggestedResolution}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
              <span className="text-[11px] text-ink-faint">
                {analysis.model} ·{' '}
                <time
                  dateTime={analysis.createdAt}
                  title={formatDateTime(analysis.createdAt)}
                >
                  {formatRelative(analysis.createdAt)}
                </time>
              </span>
              <Button
                variant="secondary"
                size="sm"
                loading={classify.isPending}
                onClick={() => void handleRunAnalysis()}
              >
                <Icon name="refresh" size={14} />
                Re-run analysis
              </Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
