import { createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ticketCategorySchema,
  ticketPrioritySchema,
  ticketStatusSchema,
} from '@support-system/contracts';
import { z } from 'zod';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { Pagination } from '@/components/ui/Pagination';
import { Select } from '@/components/ui/Select';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { StatCards } from '@/features/agent/StatCards';
import {
  TicketFilters,
  type AgentFilters,
} from '@/features/agent/TicketFilters';
import { TicketTable, type SortKey } from '@/features/agent/TicketTable';
import { ListSkeleton } from '@/features/tickets/components/ListSkeleton';
import { ticketListQuery } from '@/features/tickets/queries';
import { pageTitle } from '@/lib/title';

const searchSchema = z.object({
  page: z.coerce.number().int().min(1).optional().catch(undefined),
  limit: z.coerce
    .number()
    .int()
    .refine((n) => [10, 25, 50].includes(n))
    .optional()
    .catch(undefined),
  status: ticketStatusSchema.optional().catch(undefined),
  priority: ticketPrioritySchema.optional().catch(undefined),
  category: ticketCategorySchema.optional().catch(undefined),
  assignedTo: z
    .union([z.literal('me'), z.literal('unassigned'), z.uuid()])
    .optional()
    .catch(undefined),
  q: z.string().max(100).optional().catch(undefined),
  sort: z
    .enum(['createdAt', 'updatedAt', 'priority'])
    .optional()
    .catch(undefined),
  order: z.enum(['asc', 'desc']).optional().catch(undefined),
});

export const Route = createFileRoute('/_authed/agent/')({
  validateSearch: searchSchema,
  head: () => ({ meta: [{ title: pageTitle('Dashboard') }] }),
  component: Dashboard,
});

function Dashboard() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { page = 1, limit = 10, sort = 'updatedAt', order = 'desc' } = search;

  const query = useQuery(
    ticketListQuery({
      page,
      limit,
      status: search.status,
      priority: search.priority,
      category: search.category,
      assignedTo: search.assignedTo,
      q: search.q || undefined,
      sort,
      order,
    }),
  );

  const filters: AgentFilters = {
    q: search.q ?? '',
    status: search.status,
    priority: search.priority,
    category: search.category,
    assignedTo: search.assignedTo,
  };
  const filtered = Boolean(
    filters.q ||
    filters.status ||
    filters.priority ||
    filters.category ||
    filters.assignedTo,
  );

  function changeFilters(patch: Partial<AgentFilters>) {
    void navigate({
      search: (prev) => ({
        ...prev,
        ...patch,
        q: 'q' in patch ? patch.q || undefined : prev.q,
        assignedTo:
          'assignedTo' in patch
            ? parseAssignee(patch.assignedTo)
            : prev.assignedTo,
        page: undefined,
      }),
      replace: 'q' in patch,
    });
  }

  function onSort(nextSort: SortKey, nextOrder: 'asc' | 'desc') {
    void navigate({
      search: (prev) => ({
        ...prev,
        page: undefined,
        sort: nextSort,
        order: nextOrder,
      }),
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        subtitle="Every ticket across all customers."
      />
      <StatCards activeStatus={search.status} />
      <TicketFilters
        filters={filters}
        onChange={changeFilters}
        onClear={() => void navigate({ search: {} })}
      />

      {query.isPending ? (
        <ListSkeleton rows={8} />
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          title="We couldn't load tickets"
        />
      ) : query.data.data.length === 0 ? (
        <EmptyState
          title={filtered ? 'No tickets match your filters' : 'No tickets yet'}
          description={
            filtered
              ? undefined
              : 'New tickets from customers will show up here.'
          }
          action={
            filtered ? (
              <Button
                variant="secondary"
                onClick={() => void navigate({ search: {} })}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <TicketTable
            tickets={query.data.data}
            sort={sort}
            order={order}
            onSort={onSort}
          />
          <div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
            <label className="flex items-center gap-2 text-xs font-bold">
              Rows per page
              <Select
                className="w-24"
                value={String(limit)}
                onChange={(e) =>
                  void navigate({
                    search: (prev) => ({
                      ...prev,
                      page: undefined,
                      limit: Number(e.target.value),
                    }),
                  })
                }
              >
                <option value="10">10</option>
                <option value="25">25</option>
                <option value="50">50</option>
              </Select>
            </label>
            {query.data.meta ? (
              <Pagination
                page={query.data.meta.page}
                limit={query.data.meta.limit}
                total={query.data.meta.total}
                totalPages={query.data.meta.totalPages}
                onPage={(p) =>
                  void navigate({ search: (prev) => ({ ...prev, page: p }) })
                }
              />
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}

function parseAssignee(value: string | undefined) {
  const parsed = searchSchema.shape.assignedTo.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}
