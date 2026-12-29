import { Link } from '@tanstack/react-router';
import type { PaginationMeta } from '@support-system/contracts';
import { cn } from '@/lib/cn';
import { buttonClass } from './Button';

function pageWindow(page: number, total: number): Array<number | 'gap'> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = [...new Set([1, page - 1, page, page + 1, total])]
    .filter((p) => p >= 1 && p <= total)
    .toSorted((a, b) => a - b);
  return pages.flatMap((p, i) => {
    const previous = pages[i - 1];
    return previous !== undefined && p - previous > 1 ? ['gap', p] : [p];
  });
}

/** Each page is a real link, so hovering it preloads that page's tickets. */
function PageLink({
  page,
  disabled,
  label,
  className,
  current,
  children,
}: {
  page: number;
  disabled?: boolean;
  label?: string;
  className: string;
  current?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Link
      to="."
      search={(prev) => ({ ...prev, page })}
      disabled={disabled}
      aria-label={label}
      aria-current={current ? 'page' : undefined}
      className={cn(className, disabled && 'opacity-60')}
    >
      {children}
    </Link>
  );
}

export function Pagination({ page, limit, total, totalPages }: PaginationMeta) {
  if (total === 0) return null;
  const from = (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);
  const step = buttonClass('secondary', 'sm');

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-col items-center justify-between gap-3 sm:flex-row"
    >
      <p className="text-xs text-ink-soft" aria-live="polite">
        Showing {from} to {to} of {total}
      </p>
      <div className="flex items-center gap-1">
        <PageLink page={page - 1} disabled={page <= 1} className={step}>
          Previous
        </PageLink>
        <ul className="hidden items-center gap-1 sm:flex">
          {pageWindow(page, totalPages).map((p, i) =>
            p === 'gap' ? (
              <li
                key={`gap-${i}`}
                aria-hidden="true"
                className="px-1 text-ink-faint"
              >
                …
              </li>
            ) : (
              <li key={p}>
                <PageLink
                  page={p}
                  label={`Page ${p}`}
                  current={p === page}
                  className={cn(
                    'inline-flex size-9 items-center justify-center border-2 text-xs font-bold',
                    p === page
                      ? 'border-ink bg-accent'
                      : 'border-transparent hover:border-ink hover:bg-sheet',
                  )}
                >
                  {p}
                </PageLink>
              </li>
            ),
          )}
        </ul>
        <PageLink
          page={page + 1}
          disabled={page >= totalPages}
          className={step}
        >
          Next
        </PageLink>
      </div>
    </nav>
  );
}
