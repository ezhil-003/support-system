import {
  Link,
  Outlet,
  createRootRouteWithContext,
  useRouterState,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { useEffect } from 'react';
import type { QueryClient } from '@tanstack/react-query';

import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools';
import { TanStackDevtools } from '@tanstack/react-devtools';

import { Button, buttonClass } from '@/components/ui/Button';
import { Toaster } from '@/components/ui/Toast';
import { pageTitle } from '@/lib/title';

import '../styles.css';

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    head: () => ({ meta: [{ title: pageTitle('Help desk') }] }),
    component: RootComponent,
    errorComponent: RootError,
    notFoundComponent: NotFound,
  },
);

/** Deepest matched route's `head` title wins; the static index.html title is the fallback. */
function useDocumentTitle() {
  const title = useRouterState({
    select: (state) =>
      state.matches
        .flatMap((match) => match.meta ?? [])
        .filter((tag): tag is { title: string } =>
          Boolean(tag && 'title' in tag && tag.title),
        )
        .map((tag) => tag.title)
        .at(-1),
  });
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}

function RootComponent() {
  useDocumentTitle();
  return (
    <>
      <Outlet />
      <Toaster />
      {import.meta.env.DEV ? (
        <TanStackDevtools
          config={{ position: 'bottom-left' }}
          plugins={[
            {
              name: 'TanStack Router',
              render: <TanStackRouterDevtoolsPanel />,
            },
          ]}
        />
      ) : null}
    </>
  );
}

function Screen({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div className="border-2 border-ink bg-sheet p-6 shadow-hard">
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="mt-2 mb-6 text-sm text-ink-soft">{body}</p>
        {children}
      </div>
    </main>
  );
}

function RootError({ reset }: ErrorComponentProps) {
  return (
    <Screen
      title="Something went wrong"
      body="The page hit an unexpected problem. Reloading usually fixes it."
    >
      <div className="flex gap-3">
        <Button onClick={() => window.location.reload()}>Reload page</Button>
        <Button variant="secondary" onClick={reset}>
          Try again
        </Button>
      </div>
    </Screen>
  );
}

function NotFound() {
  return (
    <Screen
      title="Page not found"
      body="That address doesn't match any page here."
    >
      <Link to="/" className={buttonClass('primary')}>
        Go to my tickets
      </Link>
    </Screen>
  );
}
