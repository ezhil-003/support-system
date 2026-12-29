import { Link, createFileRoute, notFound } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { uuidSchema } from '@support-system/contracts';
import { buttonClass } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { EmptyState } from '@/components/ui/States';
import { AiAnalysisPanel } from '@/features/agent/AiAnalysisPanel';
import { CustomerCard } from '@/features/agent/CustomerCard';
import { DetailsPanel } from '@/features/agent/DetailsPanel';
import { ReplyComposer } from '@/features/agent/ReplyComposer';
import { SimilarTicketsCard } from '@/features/agent/SimilarTicketsCard';
import { SummaryCard } from '@/features/agent/SummaryCard';
import { useUser } from '@/features/auth/hooks';
import { AttachmentList } from '@/features/tickets/components/AttachmentList';
import {
  CategoryChip,
  PriorityBadge,
  StatusBadge,
} from '@/features/tickets/components/Badges';
import { Conversation } from '@/features/tickets/components/Conversation';
import { TicketSkeleton } from '@/features/tickets/components/TicketSkeleton';
import { loadTicket, ticketDetailQuery } from '@/features/tickets/queries';
import { formatDateTime, formatRelative, shortId } from '@/lib/format';
import { pageHead } from '@/lib/title';

export const Route = createFileRoute('/_authed/agent/tickets/$ticketId')({
  // Not a ticket id at all: no need to ask the API.
  beforeLoad: ({ params }) => {
    if (!uuidSchema.safeParse(params.ticketId).success) throw notFound();
  },
  loader: ({ context, params }) =>
    loadTicket(context.queryClient, params.ticketId),
  head: ({ loaderData }) => pageHead(loaderData?.subject ?? 'Ticket'),
  pendingComponent: () => <TicketSkeleton sidePanel />,
  notFoundComponent: TicketNotFound,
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

function TicketNotFound() {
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

function AgentTicketPage() {
  const { ticketId } = Route.useParams();
  const user = useUser();
  const { data: ticket } = useSuspenseQuery(ticketDetailQuery(ticketId));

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
          <SummaryCard key={`summary-${ticket.id}`} ticketId={ticket.id} />
          <SimilarTicketsCard ticketId={ticket.id} />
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
