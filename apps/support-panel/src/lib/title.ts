import { env } from '@/env';

export function pageTitle(page: string): string {
  return `${page} | ${env.VITE_APP_TITLE ?? 'Support Portal'}`;
}
