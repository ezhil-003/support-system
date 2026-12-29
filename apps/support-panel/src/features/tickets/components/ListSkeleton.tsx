import { Skeleton } from '@/components/ui/Skeleton';

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" className="border-2 border-ink bg-sheet">
      <span className="sr-only">Loading tickets</span>
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          className="space-y-2 border-b border-line px-4 py-3 last:border-b-0"
        >
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-5 w-1/3" />
        </div>
      ))}
    </div>
  );
}
