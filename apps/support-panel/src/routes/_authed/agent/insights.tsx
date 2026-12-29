import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '@/components/layout/PageHeader';
import { AsyncBoundary } from '@/components/ui/AsyncBoundary';
import { AiInsights } from '@/features/insights/AiInsights';
import {
  aiAnalyticsQuery,
  ticketAnalyticsQuery,
} from '@/features/insights/queries';
import { TicketInsights } from '@/features/insights/TicketInsights';
import { ListSkeleton } from '@/features/tickets/components/ListSkeleton';
import { pageHead } from '@/lib/title';

export const Route = createFileRoute('/_authed/agent/insights')({
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(ticketAnalyticsQuery());
    void queryClient.prefetchQuery(aiAnalyticsQuery());
  },
  head: () => pageHead('Insights'),
  component: Insights,
});

function Insights() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Insights"
        subtitle="Response times, ticket volume and what the AI costs."
      />
      <AsyncBoundary
        fallback={<ListSkeleton rows={4} />}
        errorTitle="We couldn't load ticket figures"
        resetKey="tickets"
      >
        <TicketInsights />
      </AsyncBoundary>
      <AsyncBoundary
        fallback={<ListSkeleton rows={4} />}
        errorTitle="We couldn't load AI figures"
        resetKey="ai"
      >
        <AiInsights />
      </AsyncBoundary>
    </div>
  );
}
