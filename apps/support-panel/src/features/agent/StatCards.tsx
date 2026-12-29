import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import type { TicketStatus } from '@support-system/contracts';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { STATUS_LABEL } from '@/lib/constants';
import { statsQuery } from '@/features/tickets/queries';

type StatKey = 'total' | TicketStatus;

const ITEMS: Array<{
  key: StatKey;
  field: 'total' | 'new' | 'open' | 'inProgress' | 'resolved';
}> = [
  { key: 'total', field: 'total' },
  { key: 'new', field: 'new' },
  { key: 'open', field: 'open' },
  { key: 'in_progress', field: 'inProgress' },
  { key: 'resolved', field: 'resolved' },
];

/** Each card is a filter link: clicking applies that status to the table. */
export function StatCards({ activeStatus }: { activeStatus?: TicketStatus }) {
  const query = useQuery(statsQuery());

  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {ITEMS.map(({ key, field }) => {
        const active = key === 'total' ? !activeStatus : activeStatus === key;
        return (
          <li key={key}>
            <Link
              to="/agent"
              search={(prev) => ({
                ...prev,
                page: undefined,
                status: key === 'total' ? undefined : key,
              })}
              aria-current={active ? 'true' : undefined}
              className={cn(
                'block border-2 border-ink px-4 py-3 press shadow-hard-sm',
                active ? 'bg-accent' : 'bg-sheet',
              )}
            >
              <span className="block text-xs font-bold text-ink-soft">
                {key === 'total' ? 'All tickets' : STATUS_LABEL[key]}
              </span>
              {query.isPending ? (
                <Skeleton className="mt-2 h-8 w-12" />
              ) : query.isError ? (
                <span className="mt-1 block text-sm text-ink-soft">
                  Unavailable
                </span>
              ) : (
                <span className="mt-1 block text-3xl font-bold">
                  {query.data[field]}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
