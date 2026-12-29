import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

interface CardProps extends HTMLAttributes<HTMLElement> {
  highlight?: boolean;
  as?: 'section' | 'div' | 'article' | 'aside';
}

export function Card({
  highlight,
  as: Tag = 'section',
  className,
  ...rest
}: CardProps) {
  return (
    <Tag
      className={cn(
        'border-2 border-ink',
        highlight ? 'bg-accent-soft shadow-hard' : 'bg-sheet',
        className,
      )}
      {...rest}
    />
  );
}

export function CardHeader({
  title,
  action,
  as: Heading = 'h2',
}: {
  title: ReactNode;
  action?: ReactNode;
  as?: 'h2' | 'h3';
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b-2 border-ink px-4 py-3">
      <Heading className="text-sm font-bold">{title}</Heading>
      {action}
    </div>
  );
}
