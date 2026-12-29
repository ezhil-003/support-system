import { createFileRoute, redirect } from '@tanstack/react-router';
import { getCurrentUser } from '@/features/auth/queries';
import { roleHome } from '@/lib/constants';

export const Route = createFileRoute('/')({
  beforeLoad: async ({ context }) => {
    const user = await getCurrentUser(context.queryClient);
    if (!user) throw redirect({ to: '/login', search: {} });
    throw redirect({ to: roleHome(user.role) });
  },
});
