import { Link, createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { TICKET_STATUSES, ticketStatusSchema } from '@support-system/contracts';
import { z } from 'zod';
import { PageHeader } from '@/components/layout/PageHeader';
import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Pagination } from '@/components/ui/Pagination';
import { SearchBox } from '@/components/ui/SearchBox';
import { Select } from '@/components/ui/Select';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { ListSkeleton } from '@/features/tickets/components/ListSkeleton';
import { TicketRows } from '@/features/tickets/components/TicketRows';
import { ticketListQuery } from '@/features/tickets/queries';
import { STATUS_LABEL } from '@/lib/constants';
import { pageTitle } from '@/lib/title';

const searchSchema = z.object({
  page: z.coerce.number().int().min(1).optional().catch(undefined),
  status: ticketStatusSchema.optional().catch(undefined),
  q: z.string().max(100).optional().catch(undefined),
});

const LIMIT = 10;

export const Route = createFileRoute('/_authed/customer/')({
  validateSearch: searchSchema,
  head: () => ({ meta: [{ title: pageTitle('My tickets') }] }),
  component: MyTickets,
});

function MyTickets() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { page = 1, status, q = '' } = search;

  const query = useQuery(
    ticketListQuery({ page, limit: LIMIT, status, q: q || undefined }),
  );
  const filtered = Boolean(status || q);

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
            value={status ?? ''}
            onChange={(e) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  page: undefined,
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
          value={q}
          onCommit={(value) =>
            void navigate({
              search: (prev) => ({
                ...prev,
                page: undefined,
                q: value || undefined,
              }),
              replace: true,
            })
          }
        />
      </div>

      {query.isPending ? (
        <ListSkeleton />
      ) : query.isError ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          title="We couldn't load your tickets"
        />
      ) : query.data.data.length === 0 ? (
        filtered ? (
          <EmptyState
            title="No tickets match your filters"
            action={
              <Link
                to="/customer"
                search={{}}
                className={buttonClass('secondary')}
              >
                Clear filters
              </Link>
            }
          />
        ) : (
          <EmptyState
            title="You haven't raised any tickets yet"
            description="When something goes wrong, tell us here and an agent will pick it up."
            action={
              <Link
                to="/customer/tickets/new"
                className={buttonClass('primary')}
              >
                Create your first ticket
              </Link>
            }
          />
        )
      ) : (
        <>
          <TicketRows tickets={query.data.data} />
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
        </>
      )}
    </div>
  );
}
