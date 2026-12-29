import { Link, createFileRoute, notFound } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { uuidSchema } from '@support-system/contracts';
import { Alert } from '@/components/ui/Alert';
import { buttonClass } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { EmptyState } from '@/components/ui/States';
import { useUser } from '@/features/auth/hooks';
import { AttachmentList } from '@/features/tickets/components/AttachmentList';
import {
  CategoryChip,
  PriorityBadge,
  StatusBadge,
} from '@/features/tickets/components/Badges';
import { Conversation } from '@/features/tickets/components/Conversation';
import { CustomerTicketActions } from '@/features/tickets/components/CustomerTicketActions';
import { FollowUpBox } from '@/features/tickets/components/FollowUpBox';
import { TicketSkeleton } from '@/features/tickets/components/TicketSkeleton';
import { loadTicket, ticketDetailQuery } from '@/features/tickets/queries';
import { formatDateTime, formatRelative, shortId } from '@/lib/format';
import { pageHead } from '@/lib/title';

export const Route = createFileRoute('/_authed/customer/tickets/$ticketId')({
  // Not a ticket id at all: no need to ask the API.
  beforeLoad: ({ params }) => {
    if (!uuidSchema.safeParse(params.ticketId).success) throw notFound();
  },
  loader: ({ context, params }) =>
    loadTicket(context.queryClient, params.ticketId),
  head: ({ loaderData }) => pageHead(loaderData?.subject ?? 'Ticket'),
  pendingComponent: () => <TicketSkeleton />,
  notFoundComponent: TicketNotFound,
  component: TicketPage,
});

function BackLink() {
  return (
    <Link
      to="/customer"
      search={{}}
      className="link inline-flex items-center gap-1 text-sm font-bold"
    >
      <Icon name="arrow-left" size={16} />
      Back to tickets
    </Link>
  );
}

function TicketNotFound() {
  return (
    <div className="space-y-4">
      <BackLink />
      <EmptyState
        title="We couldn't find that ticket"
        description="It may have been deleted, or it isn't yours."
        action={
          <Link to="/customer" search={{}} className={buttonClass('primary')}>
            Go to my tickets
          </Link>
        }
      />
    </div>
  );
}

function TicketPage() {
  const { ticketId } = Route.useParams();
  const user = useUser();
  const { data: ticket } = useSuspenseQuery(ticketDetailQuery(ticketId));

  return (
    <div className="space-y-6">
      <BackLink />

      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="min-w-0 text-2xl font-bold break-words">
            {ticket.subject}
          </h1>
          {ticket.status === 'new' ? (
            <CustomerTicketActions ticket={ticket} />
          ) : null}
        </div>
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
          </time>
          {' · '}
          {ticket.assignedAgent
            ? `Assigned to ${ticket.assignedAgent.name}`
            : 'Waiting for an agent'}
        </p>
      </header>

      {ticket.status === 'resolved' ? (
        <Alert tone="info">
          This ticket is resolved. Sending a message will reopen it.
        </Alert>
      ) : null}

      <Card>
        <CardHeader title="Conversation" />
        <div className="p-4">
          <Conversation
            ticket={ticket}
            viewerId={user.id}
            viewerRole="customer"
          />
        </div>
      </Card>

      <Card className="p-4">
        <FollowUpBox ticketId={ticket.id} />
      </Card>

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
  );
}
