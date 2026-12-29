import { Skeleton } from '@/components/ui/Skeleton';
import { APP_NAME } from '@/lib/title';

/** Shown while the session is being checked, before we know whose shell it is. */
export function ShellSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading your account</span>
      <div className="border-b-2 border-ink bg-sheet px-4 py-2 sm:px-6">
        <p className="flex h-11 items-center text-base font-bold tracking-tight">
          {APP_NAME}
        </p>
      </div>
      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    </div>
  );
}
