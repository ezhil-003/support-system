import { createRouter as createTanStackRouter } from '@tanstack/react-router';
import { routeTree } from './routeTree.gen';

import type { ReactNode } from 'react';

import { QueryClientProvider } from '@tanstack/react-query';

import { RouteError } from '@/components/layout/RouteError';
import { clearToken, sessionStore } from '@/features/auth/storage';
import { setUnauthorizedHandler } from '@/lib/api/client';
import { safeRedirect } from '@/lib/redirect';
import { getContext } from './integrations/tanstack-query/root-provider';

const PUBLIC_PATHS = new Set(['/', '/login', '/register']);

export function getRouter() {
  const context = getContext();

  const router = createTanStackRouter({
    routeTree,
    context,
    scrollRestoration: true,
    defaultPreload: 'intent',
    // Query decides what is fresh; the router just asks it again.
    defaultPreloadStaleTime: 0,
    // Under 200 ms the old page stays; a skeleton that shows stays 300 ms, so
    // it never flashes.
    defaultPendingMs: 200,
    defaultPendingMinMs: 300,
    defaultErrorComponent: RouteError,

    Wrap: (props: { children: ReactNode }) => {
      return (
        <QueryClientProvider client={context.queryClient}>
          {props.children}
        </QueryClientProvider>
      );
    },
  });

  // One place decides what an ended session means (docs/06 §4).
  function endSession() {
    clearToken();
    const here = router.state.location;
    if (PUBLIC_PATHS.has(here.pathname)) {
      context.queryClient.clear();
      return;
    }
    // Leave first: clearing under an open page would make it fetch again.
    void router
      .navigate({
        to: '/login',
        search: { redirect: safeRedirect(here.href), reason: 'expired' },
      })
      .then(() => context.queryClient.clear());
  }

  setUnauthorizedHandler(endSession);

  // Signing out in another tab removes the token from storage: follow it here.
  sessionStore.subscribe(({ token, source }) => {
    if (!token && source === 'external') endSession();
  });

  return router;
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
