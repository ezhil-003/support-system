import { Outlet, createFileRoute, redirect } from '@tanstack/react-router';
import { ShellSkeleton } from '@/components/layout/ShellSkeleton';
import { getCurrentUser } from '@/features/auth/queries';
import { safeRedirect } from '@/lib/redirect';

/** Pathless guard: everything below needs a valid session (UX only; the API enforces it). */
export const Route = createFileRoute('/_authed')({
  beforeLoad: async ({ context, location }) => {
    const user = await getCurrentUser(context.queryClient);
    if (!user) {
      throw redirect({
        to: '/login',
        search: { redirect: safeRedirect(location.href) },
      });
    }
    return { user };
  },
  pendingComponent: ShellSkeleton,
  component: Outlet,
});
