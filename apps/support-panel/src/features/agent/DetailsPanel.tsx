import { useQuery } from '@tanstack/react-query';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  agentTicketStatusSchema,
  ticketCategorySchema,
  ticketPrioritySchema,
  type TicketDetailDto,
} from '@support-system/contracts';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/toast-store';
import { assigneeSuggestionsQuery } from '@/features/insights/queries';
import { agentsQuery, useAgentUpdateTicket } from '@/features/tickets/queries';
import { userMessage } from '@/lib/api/errors';
import { CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL } from '@/lib/constants';
import { formatDateTime } from '@/lib/format';

const AGENT_STATUSES = agentTicketStatusSchema.options;

/** Status, priority, category and assignee. Each change is one PUT. */
export function DetailsPanel({ ticket }: { ticket: TicketDetailDto }) {
  const update = useAgentUpdateTicket(ticket.id);
  const agents = useQuery(agentsQuery());
  // A proposal: the agent still chooses.
  const suggestions = useQuery({
    ...assigneeSuggestionsQuery(ticket.id),
    enabled: !ticket.assignedAgent,
  });
  const suggested = ticket.assignedAgent ? undefined : suggestions.data?.[0];

  function save(patch: Parameters<typeof update.mutate>[0], success: string) {
    update.mutate(patch, {
      onSuccess: () => toast.success(success),
      onError: (error) =>
        toast.error(userMessage(error, "We couldn't save that change.")),
    });
  }

  return (
    <Card>
      <CardHeader title="Details" />
      <div className="space-y-4 p-4">
        <Field label="Status">
          {(control) => (
            <Select
              {...control}
              value={ticket.status}
              onChange={(e) => {
                const status = agentTicketStatusSchema.safeParse(
                  e.target.value,
                );
                if (status.success)
                  save({ status: status.data }, 'Status updated');
              }}
            >
              {ticket.status === 'new' ? (
                <option value="new" disabled>
                  {STATUS_LABEL.new}
                </option>
              ) : null}
              {AGENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Priority">
          {(control) => (
            <Select
              {...control}
              value={ticket.priority}
              onChange={(e) => {
                const priority = ticketPrioritySchema.safeParse(e.target.value);
                if (priority.success)
                  save({ priority: priority.data }, 'Priority updated');
              }}
            >
              {TICKET_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Category">
          {(control) => (
            <Select
              {...control}
              value={ticket.category}
              onChange={(e) => {
                const category = ticketCategorySchema.safeParse(e.target.value);
                if (category.success)
                  save({ category: category.data }, 'Category updated');
              }}
            >
              {TICKET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="Assigned to"
          hint={
            agents.isError
              ? "The agent list didn't load. Reload to retry."
              : undefined
          }
        >
          {(control) => (
            <Select
              {...control}
              disabled={agents.isPending || agents.isError}
              value={ticket.assignedAgent?.id ?? ''}
              onChange={(e) =>
                save(
                  { assignedAgentId: e.target.value || null },
                  e.target.value ? 'Ticket assigned' : 'Ticket unassigned',
                )
              }
            >
              <option value="">Unassigned</option>
              {agents.data?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {suggested ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-ink-soft">
              Suggested: {suggested.name} ({suggested.openTickets} open)
            </p>
            <Button
              variant="secondary"
              size="sm"
              loading={update.isPending}
              onClick={() =>
                save({ assignedAgentId: suggested.id }, 'Ticket assigned')
              }
            >
              Assign
            </Button>
          </div>
        ) : null}
        <dl className="space-y-1 border-t border-line pt-3 text-xs text-ink-soft">
          <div className="flex justify-between gap-3">
            <dt>Created</dt>
            <dd>{formatDateTime(ticket.createdAt)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt>Updated</dt>
            <dd>{formatDateTime(ticket.updatedAt)}</dd>
          </div>
          {ticket.firstResponseAt ? (
            <div className="flex justify-between gap-3">
              <dt>First reply</dt>
              <dd>{formatDateTime(ticket.firstResponseAt)}</dd>
            </div>
          ) : null}
          {ticket.resolvedAt ? (
            <div className="flex justify-between gap-3">
              <dt>Resolved</dt>
              <dd>{formatDateTime(ticket.resolvedAt)}</dd>
            </div>
          ) : null}
        </dl>
      </div>
    </Card>
  );
}
