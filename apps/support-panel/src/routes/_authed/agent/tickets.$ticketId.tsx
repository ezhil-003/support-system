import { Link, createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { buttonClass } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { AiAnalysisPanel } from '@/features/agent/AiAnalysisPanel';
import { CustomerCard } from '@/features/agent/CustomerCard';
import { DetailsPanel } from '@/features/agent/DetailsPanel';
import { ReplyComposer } from '@/features/agent/ReplyComposer';
import { useUser } from '@/features/auth/hooks';
import { AttachmentList } from '@/features/tickets/components/AttachmentList';
import {
  CategoryChip,
  PriorityBadge,
  StatusBadge,
} from '@/features/tickets/components/Badges';
import { Conversation } from '@/features/tickets/components/Conversation';
import { ticketDetailQuery } from '@/features/tickets/queries';
import { isNotFound } from '@/lib/api/errors';
import { formatDateTime, formatRelative, shortId } from '@/lib/format';
import { pageTitle } from '@/lib/title';

export const Route = createFileRoute('/_authed/agent/tickets/$ticketId')({
  head: () => ({ meta: [{ title: pageTitle('Ticket') }] }),
  loader: ({ context, params }) =>
    context.queryClient.prefetchQuery(ticketDetailQuery(params.ticketId)),
  component: AgentTicketPage,
});

function BackLink() {
  return (
    <Link
      to="/agent"
      search={{}}
      className="link inline-flex items-center gap-1 text-sm font-bold"
    >
      <Icon name="arrow-left" size={16} />
      Back to dashboard
    </Link>
  );
}

function AgentTicketPage() {
  const { ticketId } = Route.useParams();
  const user = useUser();
  const query = useQuery(ticketDetailQuery(ticketId));

  if (query.isPending) {
    return (
      <div className="space-y-4" role="status">
        <span className="sr-only">Loading ticket</span>
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (query.isError) {
    if (isNotFound(query.error)) {
      return (
        <div className="space-y-4">
          <BackLink />
          <EmptyState
            title="We couldn't find that ticket"
            description="It may have been deleted."
            action={
              <Link to="/agent" search={{}} className={buttonClass('primary')}>
                Back to dashboard
              </Link>
            }
          />
        </div>
      );
    }
    return (
      <ErrorState
        error={query.error}
        onRetry={() => void query.refetch()}
        title="We couldn't load this ticket"
      />
    );
  }

  const ticket = query.data;

  return (
    <div className="space-y-6">
      <BackLink />
      <header className="space-y-3">
        <h1 className="text-2xl font-bold break-words">{ticket.subject}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-ink-faint">{shortId(ticket.id)}</span>
          <StatusBadge status={ticket.status} />
          <PriorityBadge priority={ticket.priority} />
          <CategoryChip category={ticket.category} />
        </div>
        <p className="text-sm text-ink-soft">
          Opened{' '}
          <time
            dateTime={ticket.createdAt}
            title={formatDateTime(ticket.createdAt)}
          >
            {formatRelative(ticket.createdAt)}
          </time>{' '}
          by {ticket.customer.name}
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* Side panel first in the DOM on mobile, right column from lg. */}
        <div className="space-y-6 lg:order-2">
          <DetailsPanel ticket={ticket} />
          <CustomerCard customer={ticket.customer} />
          <AiAnalysisPanel ticket={ticket} />
          <Card>
            <CardHeader title="Attachments" />
            <div className="px-4 py-2">
              <AttachmentList
                ticketId={ticket.id}
                attachments={ticket.attachments}
              />
            </div>
          </Card>
        </div>
        <div className="min-w-0 space-y-6 lg:order-1">
          <Card>
            <CardHeader title="Conversation" />
            <div className="p-4">
              <Conversation
                ticket={ticket}
                viewerId={user.id}
                viewerRole="agent"
              />
            </div>
          </Card>
          <ReplyComposer ticketId={ticket.id} />
        </div>
      </div>
    </div>
  );
}
