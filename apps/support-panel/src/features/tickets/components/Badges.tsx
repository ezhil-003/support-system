import type {
  TicketCategory,
  TicketPriority,
  TicketStatus,
} from '@support-system/contracts';
import { Badge } from '@/components/ui/Badge';
import {
  CATEGORY_LABEL,
  PRIORITY_CLASS,
  PRIORITY_LABEL,
  STATUS_CLASS,
  STATUS_LABEL,
} from '@/lib/constants';
import { cn } from '@/lib/cn';

export function StatusBadge({ status }: { status: TicketStatus }) {
  return (
    <Badge className={cn('whitespace-nowrap', STATUS_CLASS[status])}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

export function PriorityBadge({ priority }: { priority: TicketPriority }) {
  return (
    <Badge className={cn('whitespace-nowrap', PRIORITY_CLASS[priority])}>
      {priority === 'urgent' ? (
        <span
          aria-hidden="true"
          className="size-1.5 rounded-full bg-danger-ink"
        />
      ) : null}
      {PRIORITY_LABEL[priority]}
    </Badge>
  );
}

export function CategoryChip({
  category,
  className,
}: {
  category: TicketCategory;
  className?: string;
}) {
  return (
    <Badge
      className={cn('border-line bg-sheet-muted text-ink-soft', className)}
    >
      {CATEGORY_LABEL[category]}
    </Badge>
  );
}
