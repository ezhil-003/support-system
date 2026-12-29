import type { ButtonHTMLAttributes, Ref } from 'react';
import { cn } from '@/lib/cn';
import { Spinner } from './Spinner';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

const BASE =
  'inline-flex items-center justify-center gap-2 border-2 border-ink font-bold text-sm leading-none select-none disabled:opacity-60';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-ink shadow-hard-sm press',
  secondary: 'bg-sheet text-ink shadow-hard-sm press',
  danger: 'bg-danger text-white shadow-hard-sm press',
  ghost:
    'border-transparent bg-transparent text-ink hover:bg-paper-deep disabled:hover:bg-transparent',
};

const SIZES: Record<ButtonSize, string> = {
  md: 'min-h-11 px-5 py-2',
  sm: 'min-h-11 px-3 py-1.5 text-xs sm:min-h-9',
};

/** Same look for `<Link>`: `className={buttonClass('primary')}`. */
export function buttonClass(
  variant: ButtonVariant = 'primary',
  size: ButtonSize = 'md',
  className?: string,
): string {
  return cn(BASE, VARIANTS[variant], SIZES[size], className);
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className,
  children,
  type = 'button',
  ref,
  ...rest
}: ButtonProps) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass(variant, size, className)}
      {...rest}
    >
      {loading ? <Spinner size={14} /> : null}
      {children}
    </button>
  );
}

/** Round, icon-only. `label` is required so it always has an accessible name. */
export function IconButton({
  label,
  className,
  children,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex size-11 items-center justify-center rounded-full border-2 border-transparent text-ink hover:border-ink hover:bg-sheet disabled:opacity-60 sm:size-9',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
