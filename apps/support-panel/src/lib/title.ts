import { env } from '@/env';

export const APP_NAME = env.VITE_APP_TITLE ?? 'PulseHook Support';

/** A route's `head`: the tab title, and a description where one helps. */
export function pageHead(page: string, description?: string) {
  return {
    meta: [
      { title: `${page} | ${APP_NAME}` },
      ...(description ? [{ name: 'description', content: description }] : []),
    ],
  };
}

/** Same text as the static description in index.html. */
export const APP_DESCRIPTION =
  'The PulseHook help desk. Customers raise tickets and follow every reply. Agents sort, assign and answer them. AI suggests, a person decides and sends.';
