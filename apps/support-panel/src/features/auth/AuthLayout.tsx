import type { ReactNode } from 'react';
import { env } from '@/env';

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-10">
      <p className="mb-6 text-center text-base font-bold">
        {env.VITE_APP_TITLE ?? 'PulseHook Support'}
      </p>
      <div className="border-2 border-ink bg-sheet p-6 shadow-hard sm:p-8">
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="mt-1 mb-6 text-sm text-ink-soft">{subtitle}</p>
        {children}
      </div>
      <p className="mt-6 text-center text-sm">{footer}</p>
    </main>
  );
}
