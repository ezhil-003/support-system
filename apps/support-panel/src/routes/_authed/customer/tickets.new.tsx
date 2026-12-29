import { createFileRoute } from '@tanstack/react-router';
import { PageHeader } from '@/components/layout/PageHeader';
import { TicketForm } from '@/features/tickets/components/TicketForm';
import { pageTitle } from '@/lib/title';

export const Route = createFileRoute('/_authed/customer/tickets/new')({
  head: () => ({ meta: [{ title: pageTitle('New ticket') }] }),
  component: NewTicket,
});

function NewTicket() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title="New ticket"
        subtitle="The more detail you give, the faster we can help."
      />
      <TicketForm />
    </div>
  );
}
