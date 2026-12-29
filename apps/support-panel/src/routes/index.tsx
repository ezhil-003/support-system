import { createFileRoute, redirect } from '@tanstack/react-router';
import { getCurrentUser } from '@/features/auth/queries';
import { LandingPage } from '@/features/landing/LandingPage';
import { roleHome } from '@/lib/constants';
import { APP_DESCRIPTION, APP_NAME } from '@/lib/title';

export const Route = createFileRoute('/')({
  beforeLoad: async ({ context }) => {
    // Signed-out visitors have no token, so nothing is requested for them. If
    // the check itself fails, the public page is still the right thing to show.
    const user = await getCurrentUser(context.queryClient).catch(() => null);
    if (user) throw redirect({ to: roleHome(user.role) });
  },
  head: () => ({
    meta: [
      { title: `${APP_NAME}: support tickets with a person on every reply` },
      { name: 'description', content: APP_DESCRIPTION },
    ],
  }),
  component: LandingPage,
});
