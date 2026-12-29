import type { TicketDetailDto } from '@support-system/contracts';
import { Avatar } from '@/components/ui/Avatar';
import { Card, CardHeader } from '@/components/ui/Card';

export function CustomerCard({
  customer,
}: {
  customer: TicketDetailDto['customer'];
}) {
  return (
    <Card>
      <CardHeader title="Customer" />
      <div className="flex items-center gap-3 p-4">
        <Avatar name={customer.name} />
        <div className="min-w-0">
          <p className="font-bold break-words">{customer.name}</p>
          {customer.email ? (
            <a
              href={`mailto:${customer.email}`}
              className="link text-xs break-all"
            >
              {customer.email}
            </a>
          ) : null}
        </div>
      </div>
    </Card>
  );
}
