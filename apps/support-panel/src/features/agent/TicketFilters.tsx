import { useQuery } from '@tanstack/react-query';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  ticketCategorySchema,
  ticketPrioritySchema,
  ticketStatusSchema,
  type TicketCategory,
  type TicketPriority,
  type TicketStatus,
} from '@support-system/contracts';
import { Button } from '@/components/ui/Button';
import { SearchBox } from '@/components/ui/SearchBox';
import { Select } from '@/components/ui/Select';
import { agentsQuery } from '@/features/tickets/queries';
import { CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL } from '@/lib/constants';

export interface AgentFilters {
  q: string;
  status?: TicketStatus;
  priority?: TicketPriority;
  category?: TicketCategory;
  assignedTo?: string;
}

function LabeledSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 block text-xs font-bold text-ink-soft">
        {label}
      </span>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {children}
      </Select>
    </label>
  );
}

export function TicketFilters({
  filters,
  onChange,
  onClear,
}: {
  filters: AgentFilters;
  onChange: (patch: Partial<AgentFilters>) => void;
  onClear: () => void;
}) {
  const agents = useQuery(agentsQuery());
  const active = Boolean(
    filters.q ||
    filters.status ||
    filters.priority ||
    filters.category ||
    filters.assignedTo,
  );

  return (
    <div className="space-y-3 border-2 border-ink bg-sheet p-4">
      <SearchBox
        label="Search tickets"
        placeholder="Search subject, description, customer name or email"
        value={filters.q}
        onCommit={(q) => onChange({ q })}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <LabeledSelect
          label="Status"
          value={filters.status ?? ''}
          onChange={(v) =>
            onChange({ status: ticketStatusSchema.safeParse(v).data })
          }
        >
          <option value="">Any status</option>
          {TICKET_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </LabeledSelect>
        <LabeledSelect
          label="Priority"
          value={filters.priority ?? ''}
          onChange={(v) =>
            onChange({ priority: ticketPrioritySchema.safeParse(v).data })
          }
        >
          <option value="">Any priority</option>
          {TICKET_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABEL[p]}
            </option>
          ))}
        </LabeledSelect>
        <LabeledSelect
          label="Category"
          value={filters.category ?? ''}
          onChange={(v) =>
            onChange({ category: ticketCategorySchema.safeParse(v).data })
          }
        >
          <option value="">Any category</option>
          {TICKET_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </LabeledSelect>
        <LabeledSelect
          label="Assigned to"
          value={filters.assignedTo ?? ''}
          onChange={(v) => onChange({ assignedTo: v || undefined })}
        >
          <option value="">Anyone</option>
          <option value="me">Me</option>
          <option value="unassigned">Unassigned</option>
          {agents.data?.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </LabeledSelect>
      </div>
      {active ? (
        <div className="flex justify-end">
          <Button size="sm" variant="ghost" onClick={onClear}>
            Clear filters
          </Button>
        </div>
      ) : null}
    </div>
  );
}
