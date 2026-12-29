import { cn } from '@/lib/cn';

/** Loading placeholder. Hidden from assistive tech; the parent announces loading. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn('animate-pulse bg-paper-deep/60', className)}
    />
  );
}
