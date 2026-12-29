import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Icon, type IconName } from './Icon';

type Tone = 'info' | 'success' | 'warning' | 'error';

const TONES: Record<Tone, { box: string; icon: IconName; label: string }> = {
  info: {
    box: 'bg-sky border-sky-line text-sky-ink',
    icon: 'alert',
    label: 'Note',
  },
  success: {
    box: 'bg-mint border-mint-line text-mint-ink',
    icon: 'check',
    label: 'Success',
  },
  warning: {
    box: 'bg-accent-soft border-accent text-accent-ink',
    icon: 'alert',
    label: 'Heads up',
  },
  error: {
    box: 'bg-rose border-rose-line text-danger-ink',
    icon: 'alert',
    label: 'Error',
  },
};

export function Alert({
  tone = 'info',
  children,
  action,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const t = TONES[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex flex-wrap items-start gap-3 border px-3 py-2.5 text-sm',
        t.box,
        className,
      )}
    >
      <Icon name={t.icon} className="mt-0.5 shrink-0" />
      <p className="min-w-0 flex-1 break-words">
        <span className="sr-only">{t.label}: </span>
        {children}
      </p>
      {action}
    </div>
  );
}
