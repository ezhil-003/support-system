import { useSuspenseQuery } from '@tanstack/react-query';
import { Card, CardHeader } from '@/components/ui/Card';
import { CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL } from '@/lib/constants';
import { BarList, DayColumns } from './charts';
import { ticketAnalyticsQuery } from './queries';

/** "14 min", "3.5 h" or "2 days": whichever reads at a glance. */
export function formatDuration(minutes: number | null): string {
  if (minutes === null) return 'No data yet';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 6) / 10} h`;
  return `${Math.round(minutes / (24 * 60))} days`;
}

export function TicketInsights() {
  const { data } = useSuspenseQuery(ticketAnalyticsQuery());
  const figures = [
    {
      label: 'Average first reply',
      value: formatDuration(data.avgFirstResponseMinutes),
    },
    {
      label: 'Average resolution',
      value: formatDuration(data.avgResolutionMinutes),
    },
    {
      label: 'Waiting for a first reply',
      value: data.awaitingFirstResponse.toLocaleString(),
    },
  ];

  return (
    <div className="space-y-6">
      <dl className="grid gap-3 sm:grid-cols-3">
        {figures.map((figure) => (
          <Card as="div" key={figure.label} className="px-4 py-3">
            <dt className="text-xs font-bold text-ink-soft">{figure.label}</dt>
            <dd className="mt-1 text-2xl font-bold">{figure.value}</dd>
          </Card>
        ))}
      </dl>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-3">
          <CardHeader title="Tickets opened, last 14 days" />
          <div className="p-4">
            <DayColumns
              unit="tickets"
              data={data.createdByDay.map((d) => ({
                label: d.date,
                value: d.count,
              }))}
            />
          </div>
        </Card>
        <Card>
          <CardHeader title="By status" />
          <div className="p-4">
            <BarList
              unit="tickets"
              data={data.byStatus.map((d) => ({
                label: STATUS_LABEL[d.status],
                value: d.count,
              }))}
            />
          </div>
        </Card>
        <Card>
          <CardHeader title="By category" />
          <div className="p-4">
            <BarList
              unit="tickets"
              data={data.byCategory.map((d) => ({
                label: CATEGORY_LABEL[d.category],
                value: d.count,
              }))}
            />
          </div>
        </Card>
        <Card>
          <CardHeader title="By priority" />
          <div className="p-4">
            <BarList
              unit="tickets"
              data={data.byPriority.map((d) => ({
                label: PRIORITY_LABEL[d.priority],
                value: d.count,
              }))}
            />
          </div>
        </Card>
      </div>
    </div>
  );
}
