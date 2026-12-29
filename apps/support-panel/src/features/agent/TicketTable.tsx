import { Link } from '@tanstack/react-router';
import {
  createColumnHelper,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type SortingState,
} from '@tanstack/react-table';
import type { TicketListItemDto } from '@support-system/contracts';
import { Icon } from '@/components/ui/Icon';
import { cn } from '@/lib/cn';
import { formatDateTime, formatRelative, shortId } from '@/lib/format';
import {
  CategoryChip,
  PriorityBadge,
  StatusBadge,
} from '@/features/tickets/components/Badges';

export type SortKey = 'createdAt' | 'updatedAt' | 'priority';
export type SortOrder = 'asc' | 'desc';

const SORT_KEYS: readonly string[] = ['createdAt', 'updatedAt', 'priority'];

// Module scope on purpose: Table needs stable features and columns.
const features = tableFeatures({ rowSortingFeature });
const helper = createColumnHelper<typeof features, TicketListItemDto>();

function SortHeader({
  label,
  column,
}: {
  label: string;
  /** Only what the button needs, so it works for any column's value type. */
  column: {
    getIsSorted: () => false | 'asc' | 'desc';
    toggleSorting: () => void;
  };
}) {
  const sorted = column.getIsSorted();
  return (
    <button
      type="button"
      onClick={() => column.toggleSorting()}
      className="inline-flex items-center gap-1 hover:underline"
    >
      {label}
      <Icon
        name="chevron"
        size={12}
        className={cn(
          'transition-transform',
          !sorted && 'opacity-30',
          sorted === 'asc' && 'rotate-180',
        )}
      />
    </button>
  );
}

const columns = helper.columns([
  helper.display({
    id: 'ticket',
    header: 'Ticket',
    enableSorting: false,
    cell: ({ row }) => (
      <div className="max-w-xs">
        <Link
          to="/agent/tickets/$ticketId"
          params={{ ticketId: row.original.id }}
          className="link font-bold break-words"
        >
          {row.original.subject}
        </Link>
        <p className="mt-0.5 text-xs text-ink-faint">
          {shortId(row.original.id)}
        </p>
      </div>
    ),
  }),
  helper.display({
    id: 'customer',
    header: 'Customer',
    enableSorting: false,
    cell: ({ row }) => (
      <>
        <p className="font-bold">{row.original.customer.name}</p>
        {row.original.customer.email ? (
          <p className="text-xs break-all text-ink-soft">
            {row.original.customer.email}
          </p>
        ) : null}
      </>
    ),
  }),
  helper.display({
    id: 'category',
    header: 'Category',
    enableSorting: false,
    cell: ({ row }) => <CategoryChip category={row.original.category} />,
  }),
  helper.accessor('priority', {
    id: 'priority',
    header: ({ column }) => <SortHeader label="Priority" column={column} />,
    cell: ({ row }) => <PriorityBadge priority={row.original.priority} />,
  }),
  helper.display({
    id: 'status',
    header: 'Status',
    enableSorting: false,
    cell: ({ row }) => <StatusBadge status={row.original.status} />,
  }),
  helper.display({
    id: 'assignee',
    header: 'Assignee',
    enableSorting: false,
    cell: ({ row }) =>
      row.original.assignedAgent ? (
        row.original.assignedAgent.name
      ) : (
        <span className="text-ink-soft">Unassigned</span>
      ),
  }),
  helper.accessor('updatedAt', {
    id: 'updatedAt',
    header: ({ column }) => <SortHeader label="Updated" column={column} />,
    cell: ({ row }) => (
      <time
        dateTime={row.original.updatedAt}
        title={formatDateTime(row.original.updatedAt)}
        className="text-xs whitespace-nowrap"
      >
        {formatRelative(row.original.updatedAt)}
      </time>
    ),
  }),
  helper.accessor('createdAt', {
    id: 'createdAt',
    header: ({ column }) => <SortHeader label="Created" column={column} />,
    cell: ({ row }) => (
      <time
        dateTime={row.original.createdAt}
        title={formatDateTime(row.original.createdAt)}
        className="text-xs whitespace-nowrap"
      >
        {formatRelative(row.original.createdAt)}
      </time>
    ),
  }),
]);

export function TicketTable({
  tickets,
  sort,
  order,
  onSort,
}: {
  tickets: TicketListItemDto[];
  sort: SortKey;
  order: SortOrder;
  onSort: (sort: SortKey, order: SortOrder) => void;
}) {
  // Sorting happens on the server; Table only tracks which column is active.
  const sorting: SortingState = [{ id: sort, desc: order === 'desc' }];

  const table = useTable({
    features,
    columns,
    data: tickets,
    state: { sorting },
    manualSorting: true,
    sortDescFirst: true,
    enableSortingRemoval: false,
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(sorting) : updater;
      const first = next[0];
      if (first && SORT_KEYS.includes(first.id)) {
        onSort(first.id as SortKey, first.desc ? 'desc' : 'asc');
      }
    },
  });

  return (
    <>
      {/* md+: real table */}
      <div className="hidden overflow-x-auto border-2 border-ink bg-sheet md:block">
        <table className="w-full min-w-[56rem] border-collapse text-sm">
          <caption className="sr-only">Tickets</caption>
          <thead className="border-b-2 border-ink bg-sheet-muted">
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      aria-sort={
                        header.column.getCanSort()
                          ? sorted === 'asc'
                            ? 'ascending'
                            : sorted === 'desc'
                              ? 'descending'
                              : 'none'
                          : undefined
                      }
                      className="px-3 py-2 text-left text-xs font-bold"
                    >
                      {header.isPlaceholder ? null : (
                        <table.FlexRender header={header} />
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr
                key={row.id}
                className="border-b border-line align-top last:border-b-0 hover:bg-accent-soft"
              >
                {row.getAllCells().map((cell) => (
                  <td key={cell.id} className="px-3 py-3">
                    <table.FlexRender cell={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* below md: card list */}
      <ul className="border-2 border-ink bg-sheet md:hidden">
        {tickets.map((t) => (
          <li key={t.id} className="border-b border-line last:border-b-0">
            <Link
              to="/agent/tickets/$ticketId"
              params={{ ticketId: t.id }}
              className="block px-4 py-3 hover:bg-accent-soft"
            >
              <p className="font-bold break-words">{t.subject}</p>
              <p className="mt-0.5 text-xs text-ink-soft">
                {t.customer.name} · {shortId(t.id)} ·{' '}
                {formatRelative(t.updatedAt)}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <StatusBadge status={t.status} />
                <PriorityBadge priority={t.priority} />
                <CategoryChip category={t.category} />
              </div>
              <p className="mt-2 text-xs text-ink-soft">
                {t.assignedAgent
                  ? `Assigned to ${t.assignedAgent.name}`
                  : 'Unassigned'}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
