import { useDeferredValue } from 'react';
import {
  Link,
  createFileRoute,
  stripSearchParams,
} from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { PageHeader } from '@/components/layout/PageHeader';
import { AsyncBoundary } from '@/components/ui/AsyncBoundary';
import { buttonClass } from '@/components/ui/Button';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { EmptyState } from '@/components/ui/States';
import { StatCards } from '@/features/agent/StatCards';
import { TicketFilters } from '@/features/agent/TicketFilters';
import { TicketTable } from '@/features/agent/TicketTable';
import { ListSkeleton } from '@/features/tickets/components/ListSkeleton';
import {
  agentsQuery,
  statsQuery,
  ticketListQuery,
} from '@/features/tickets/queries';
import {
  PAGE_SIZES,
  agentListDefaults,
  agentListSearch,
  hasFilters,
  toListParams,
  type AgentListSearch,
} from '@/features/tickets/search';
import { cn } from '@/lib/cn';
import { pageHead } from '@/lib/title';

export const Route = createFileRoute('/_authed/agent/')({
  validateSearch: agentListSearch,
  search: { middlewares: [stripSearchParams(agentListDefaults)] },
  loaderDeps: ({ search }) => search,
  // Started together, not awaited: the page renders now and each part fills in.
  loader: ({ context: { queryClient }, deps }) => {
    void queryClient.prefetchQuery(ticketListQuery(toListParams(deps)));
    void queryClient.prefetchQuery(statsQuery());
    void queryClient.prefetchQuery(agentsQuery());
  },
  head: () => pageHead('Dashboard'),
  component: Dashboard,
});

function Dashboard() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  // The old rows stay, dimmed, while the next ones load.
  const shown = useDeferredValue(search);

  const change = (patch: Partial<AgentListSearch>) =>
    void navigate({
      search: (prev) => ({ ...prev, ...patch, page: 1 }),
      // Each pause in typing would otherwise be a stop for the back button.
      replace: 'q' in patch,
    });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle="Every ticket across all customers."
      />
      <StatCards activeStatus={search.status} />
      <TicketFilters
        filters={search}
        onChange={change}
        onClear={() => void navigate({ search: {} })}
      />

      <AsyncBoundary
        fallback={<ListSkeleton rows={8} />}
        errorTitle="We couldn't load tickets"
        resetKey={JSON.stringify(shown)}
      >
        <div
          aria-busy={shown !== search}
          className={cn('space-y-6', shown !== search && 'opacity-60')}
        >
          <Results search={shown} onChange={change} />
        </div>
      </AsyncBoundary>
    </div>
  );
}

function Results({
  search,
  onChange,
}: {
  search: AgentListSearch;
  onChange: (patch: Partial<AgentListSearch>) => void;
}) {
  const { data } = useSuspenseQuery(ticketListQuery(toListParams(search)));

  if (data.data.length === 0) {
    return hasFilters(search) ? (
      <EmptyState
        title="No tickets match your filters"
        action={
          <Link to="/agent" className={buttonClass('secondary')}>
            Clear filters
          </Link>
        }
      />
    ) : (
      <EmptyState
        title="No tickets yet"
        description="New tickets from customers will show up here."
      />
    );
  }

  return (
    <>
      <TicketTable
        tickets={data.data}
        sort={search.sort}
        order={search.order}
        onSort={(sort, order) => onChange({ sort, order })}
      />
      <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
        <label className="flex items-center gap-2 text-xs font-bold">
          Rows per page
          <Select
            className="w-24"
            value={search.limit}
            onChange={(e) =>
              onChange({
                limit: PAGE_SIZES.find((n) => n === Number(e.target.value)),
              })
            }
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </Select>
        </label>
        {data.meta ? <Pagination {...data.meta} /> : null}
      </div>
    </>
  );
}
