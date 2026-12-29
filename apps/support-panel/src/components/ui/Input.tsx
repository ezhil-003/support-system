import type { InputHTMLAttributes, Ref, TextareaHTMLAttributes } from 'react';
import { cn } from '@/lib/cn';

const CONTROL =
  'block w-full border bg-sheet px-3 text-sm text-ink disabled:bg-sheet-muted disabled:text-ink-faint aria-[invalid=true]:border-2 aria-[invalid=true]:border-danger border-line-strong';

export function Input({
  className,
  ref,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return (
    <input ref={ref} className={cn(CONTROL, 'h-11', className)} {...rest} />
  );
}

export function Textarea({
  className,
  ref,
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & {
  ref?: Ref<HTMLTextAreaElement>;
}) {
  return (
    <textarea
      ref={ref}
      className={cn(CONTROL, 'min-h-28 resize-y py-2 font-prose', className)}
      {...rest}
    />
  );
}
