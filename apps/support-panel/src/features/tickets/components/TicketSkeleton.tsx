import { Skeleton } from '@/components/ui/Skeleton';

function Panel({ body }: { body: string }) {
  return (
    <div className="border-2 border-ink bg-sheet">
      <div className="border-b-2 border-ink px-4 py-3">
        <Skeleton className="h-5 w-28" />
      </div>
      <div className="p-4">
        <Skeleton className={body} />
      </div>
    </div>
  );
}

/** Same blocks in the same places as the ticket page, so nothing jumps. */
export function TicketSkeleton({ sidePanel }: { sidePanel?: boolean }) {
  return (
    <div className="space-y-6" role="status">
      <span className="sr-only">Loading ticket</span>
      <Skeleton className="h-5 w-40" />
      <div className="space-y-3">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-5 w-1/3" />
      </div>
      {sidePanel ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <div className="space-y-6 lg:order-2">
            <Panel body="h-80 w-full" />
            <Panel body="h-10 w-full" />
          </div>
          <div className="space-y-6 lg:order-1">
            <Panel body="h-64 w-full" />
            <Panel body="h-32 w-full" />
          </div>
        </div>
      ) : (
        <>
          <Panel body="h-48 w-full" />
          <Panel body="h-32 w-full" />
        </>
      )}
    </div>
  );
}
