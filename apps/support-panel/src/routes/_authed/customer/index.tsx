import { useDeferredValue } from 'react';
import {
  Link,
  createFileRoute,
  stripSearchParams,
} from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { TICKET_STATUSES, ticketStatusSchema } from '@support-system/contracts';
import { PageHeader } from '@/components/layout/PageHeader';
import { AsyncBoundary } from '@/components/ui/AsyncBoundary';
import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Pagination } from '@/components/ui/Pagination';
import { SearchBox } from '@/components/ui/SearchBox';
import { Select } from '@/components/ui/Select';
import { EmptyState } from '@/components/ui/States';
import { ListSkeleton } from '@/features/tickets/components/ListSkeleton';
import { TicketRows } from '@/features/tickets/components/TicketRows';
import { ticketListQuery } from '@/features/tickets/queries';
import {
  customerListDefaults,
  customerListSearch,
  hasFilters,
  toListParams,
  type CustomerListSearch,
} from '@/features/tickets/search';
import { cn } from '@/lib/cn';
import { STATUS_LABEL } from '@/lib/constants';
import { pageHead } from '@/lib/title';

export const Route = createFileRoute('/_authed/customer/')({
  validateSearch: customerListSearch,
  search: { middlewares: [stripSearchParams(customerListDefaults)] },
  loaderDeps: ({ search }) => search,
  // Started, not awaited: the page renders now and the list streams into it.
  loader: ({ context, deps }) => {
    void context.queryClient.prefetchQuery(ticketListQuery(toListParams(deps)));
  },
  head: () => pageHead('My tickets'),
  component: MyTickets,
});

function MyTickets() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // The old rows stay, dimmed, while the next ones load.
  const shown = useDeferredValue(search);

  return (
    <div className="space-y-6">
      <PageHeader
        title="My tickets"
        subtitle="Everything you've raised with support."
        action={
          <Link to="/customer/tickets/new" className={buttonClass('primary')}>
            <Icon name="plus" size={16} />
            New ticket
          </Link>
        }
      />

      <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
        <div>
          <label htmlFor="status-filter" className="sr-only">
            Filter by status
          </label>
          <Select
            id="status-filter"
            value={search.status ?? ''}
            onChange={(e) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  page: 1,
                  status: ticketStatusSchema.safeParse(e.target.value).data,
                }),
              })
            }
          >
            <option value="">All statuses</option>
            {TICKET_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </Select>
        </div>
        <SearchBox
          label="Search your tickets"
          placeholder="Search subject or description"
          value={search.q}
          onCommit={(q) =>
            void navigate({
              search: (prev) => ({ ...prev, page: 1, q }),
              replace: true,
            })
          }
        />
      </div>

      <AsyncBoundary
        fallback={<ListSkeleton />}
        errorTitle="We couldn't load your tickets"
        resetKey={JSON.stringify(shown)}
      >
        <div
          aria-busy={shown !== search}
          className={cn('space-y-6', shown !== search && 'opacity-60')}
        >
          <Results search={shown} />
        </div>
      </AsyncBoundary>
    </div>
  );
}

function Results({ search }: { search: CustomerListSearch }) {
  const { data } = useSuspenseQuery(ticketListQuery(toListParams(search)));

  if (data.data.length > 0) {
    return (
      <>
        <TicketRows tickets={data.data} />
        {data.meta ? <Pagination {...data.meta} /> : null}
      </>
    );
  }
  if (hasFilters(search)) {
    return (
      <EmptyState
        title="No tickets match your filters"
        action={
          <Link to="/customer" className={buttonClass('secondary')}>
            Clear filters
          </Link>
        }
      />
    );
  }
  return (
    <EmptyState
      title="You haven't raised any tickets yet"
      description="A failed webhook delivery, a billing question or an account change: tell us here and an agent will pick it up."
      action={
        <Link to="/customer/tickets/new" className={buttonClass('primary')}>
          Create your first ticket
        </Link>
      }
    />
  );
}
