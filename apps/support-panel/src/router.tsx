import { createRouter as createTanStackRouter } from '@tanstack/react-router';
import { routeTree } from './routeTree.gen';

import type { ReactNode } from 'react';

import { QueryClientProvider } from '@tanstack/react-query';

import { clearToken, sessionStore } from '@/features/auth/storage';
import { setUnauthorizedHandler } from '@/lib/api/client';
import { safeRedirect } from '@/lib/redirect';
import { getContext } from './integrations/tanstack-query/root-provider';

export function getRouter() {
  const context = getContext();

  const router = createTanStackRouter({
    routeTree,
    context,
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,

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
    context.queryClient.clear();
    const here = router.state.location;
    if (here.pathname === '/login' || here.pathname === '/register') return;
    void router.navigate({
      to: '/login',
      search: { redirect: safeRedirect(here.href), reason: 'expired' },
    });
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
