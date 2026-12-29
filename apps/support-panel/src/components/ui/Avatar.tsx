import { cn } from '@/lib/cn';
import { initials } from '@/lib/format';

const FILLS = [
  'bg-avatar-lilac',
  'bg-avatar-mint',
  'bg-avatar-rose',
  'bg-avatar-gold',
] as const;

/** Initials disc. Colour comes from the name so a person keeps one colour. */
export function Avatar({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-9 shrink-0 items-center justify-center rounded-full border-2 border-ink text-xs font-bold',
        FILLS[hash % FILLS.length],
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
