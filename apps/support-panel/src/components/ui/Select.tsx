import type { Ref, SelectHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';
import { Icon } from './Icon';

/** Native select (free keyboard + mobile pickers) with a hard-shadow frame. */
export function Select({
  className,
  children,
  ref,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & {
  ref?: Ref<HTMLSelectElement>;
}) {
  return (
    <span className={cn('relative block', className)}>
      <select
        ref={ref}
        className="block h-11 w-full appearance-none border-2 border-ink bg-sheet py-0 pr-9 pl-3 text-sm font-bold text-ink shadow-hard-sm disabled:bg-sheet-muted disabled:text-ink-faint disabled:shadow-none aria-[invalid=true]:border-danger"
        {...rest}
      >
        {children}
      </select>
      <Icon
        name="chevron"
        size={16}
        className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2"
      />
    </span>
  );
}
