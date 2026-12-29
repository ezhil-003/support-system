import { Link } from '@tanstack/react-router';
import type { TicketListItemDto } from '@support-system/contracts';
import { formatDateTime, formatRelative, shortId } from '@/lib/format';
import { CategoryChip, PriorityBadge, StatusBadge } from './Badges';

/** Customer ticket list: one linked row per ticket, same layout at every width. */
export function TicketRows({ tickets }: { tickets: TicketListItemDto[] }) {
  return (
    <ul className="border-2 border-ink bg-sheet">
      {tickets.map((t) => (
        <li key={t.id} className="border-b border-line last:border-b-0">
          <Link
            to="/customer/tickets/$ticketId"
            params={{ ticketId: t.id }}
            className="block px-4 py-3 hover:bg-accent-soft"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="min-w-0 font-bold break-words">{t.subject}</p>
              <time
                dateTime={t.updatedAt}
                title={formatDateTime(t.updatedAt)}
                className="shrink-0 text-xs text-ink-soft"
              >
                Updated {formatRelative(t.updatedAt)}
              </time>
            </div>
            <p className="mt-1 line-clamp-1 font-prose text-sm text-ink-soft">
              {t.descriptionPreview}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-xs text-ink-faint">{shortId(t.id)}</span>
              <StatusBadge status={t.status} />
              <PriorityBadge priority={t.priority} />
              <CategoryChip category={t.category} />
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
