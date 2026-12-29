import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Card, CardHeader } from '@/components/ui/Card';
import { similarTicketsQuery } from '@/features/insights/queries';

/** How tickets like this one were solved. Search only, no model call. */
export function SimilarTicketsCard({ ticketId }: { ticketId: string }) {
  const query = useQuery(similarTicketsQuery(ticketId));

  return (
    <Card>
      <CardHeader title="Similar resolved tickets" />
      <div className="p-4">
        {query.isPending ? (
          <p className="text-xs text-ink-soft">Searching…</p>
        ) : query.isError ? (
          <p className="text-xs text-ink-soft">Unavailable right now.</p>
        ) : query.data.length === 0 ? (
          <p className="text-xs text-ink-soft">None found yet.</p>
        ) : (
          <ul className="space-y-3">
            {query.data.map((item) => (
              <li key={item.ticketId} className="text-xs">
                <Link
                  to="/agent/tickets/$ticketId"
                  params={{ ticketId: item.ticketId }}
                  className="link font-bold break-words"
                >
                  {item.subject}
                </Link>
                <details className="mt-1">
                  <summary className="text-ink-soft">How it was solved</summary>
                  <p className="mt-1 whitespace-pre-wrap break-words">
                    {item.summary}
                  </p>
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
