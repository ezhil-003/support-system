import { Link, type LinkProps } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { IconButton } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { useLogout, useUser } from '@/features/auth/hooks';
import { env } from '@/env';
import { cn } from '@/lib/cn';
import { ROLE_LABEL } from '@/lib/constants';

export interface NavItem {
  label: string;
  link: Pick<LinkProps, 'to' | 'search' | 'activeOptions'>;
}

const NAV_LINK =
  'border-2 border-transparent px-3 py-2 text-sm font-bold whitespace-nowrap hover:border-ink hover:bg-sheet';
const NAV_ACTIVE = 'border-ink bg-accent hover:bg-accent';

function NavLinks({ items }: { items: NavItem[] }) {
  return items.map((item) => (
    <Link
      key={item.label}
      {...item.link}
      className={NAV_LINK}
      activeProps={{ className: NAV_ACTIVE, 'aria-current': 'page' }}
    >
      {item.label}
    </Link>
  ));
}

function UserMenu() {
  const user = useUser();
  const logout = useLogout();
  return (
    <div className="flex items-center gap-2">
      <Avatar name={user.name} />
      <div className="hidden min-w-0 leading-tight sm:block">
        <p className="max-w-40 truncate text-sm font-bold">{user.name}</p>
        <p className="text-xs text-ink-soft">{ROLE_LABEL[user.role]}</p>
      </div>
      <IconButton
        label="Log out"
        disabled={logout.isPending}
        onClick={() => logout.mutate()}
      >
        <Icon name="logout" />
      </IconButton>
    </div>
  );
}

function Brand({ to }: { to: '/customer' | '/agent' }) {
  return (
    <Link to={to} className="text-base font-bold tracking-tight">
      {env.VITE_APP_TITLE ?? 'Support Portal'}
    </Link>
  );
}

function SkipLink() {
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[70] focus:border-2 focus:border-ink focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:font-bold"
    >
      Skip to content
    </a>
  );
}

/** Customer: top bar only, narrow content column. */
export function CustomerShell({
  nav,
  children,
}: {
  nav: NavItem[];
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="border-b-2 border-ink bg-sheet">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-2 sm:px-6">
          <div className="flex items-center gap-6">
            <Brand to="/customer" />
            <nav
              aria-label="Main"
              className="hidden items-center gap-1 sm:flex"
            >
              <NavLinks items={nav} />
            </nav>
          </div>
          <UserMenu />
        </div>
        <nav
          aria-label="Main"
          className="flex gap-1 overflow-x-auto border-t border-line px-4 py-1 sm:hidden"
        >
          <NavLinks items={nav} />
        </nav>
      </header>
      <main
        id="main"
        className="mx-auto w-full max-w-5xl flex-1 p-4 sm:p-6 lg:p-8"
      >
        {children}
      </main>
    </div>
  );
}

/** Agent: fixed sidebar from `lg`, a scrolling tab row below it. */
export function AgentShell({
  nav,
  children,
}: {
  nav: NavItem[];
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[14rem_1fr]">
      <SkipLink />
      <aside className="hidden border-r-2 border-ink bg-sheet lg:block">
        <div className="sticky top-0 flex h-dvh flex-col gap-6 p-4">
          <Brand to="/agent" />
          <nav aria-label="Main" className="flex flex-col gap-1">
            <NavLinks items={nav} />
          </nav>
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="border-b-2 border-ink bg-sheet">
          <div className="flex items-center justify-between gap-4 px-4 py-2 sm:px-6 lg:justify-end lg:px-8">
            <div className="lg:hidden">
              <Brand to="/agent" />
            </div>
            <UserMenu />
          </div>
          <nav
            aria-label="Main"
            className={cn(
              'flex gap-1 overflow-x-auto border-t border-line px-4 py-1 lg:hidden',
            )}
          >
            <NavLinks items={nav} />
          </nav>
        </header>
        <main
          id="main"
          className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8"
        >
          {children}
        </main>
      </div>
    </div>
  );
}
