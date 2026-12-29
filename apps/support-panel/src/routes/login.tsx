import { Link, createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';
import { Alert } from '@/components/ui/Alert';
import { AuthLayout } from '@/features/auth/AuthLayout';
import { LoginForm } from '@/features/auth/LoginForm';
import { getCurrentUser } from '@/features/auth/queries';
import { roleHome } from '@/lib/constants';
import { safeRedirect } from '@/lib/redirect';
import { pageHead } from '@/lib/title';

const searchSchema = z.object({
  redirect: z.string().optional().catch(undefined),
  reason: z.literal('expired').optional().catch(undefined),
});

export const Route = createFileRoute('/login')({
  validateSearch: searchSchema,
  head: () =>
    pageHead(
      'Sign in',
      'Sign in to follow your support tickets or answer them as an agent.',
    ),
  beforeLoad: async ({ context }) => {
    const user = await getCurrentUser(context.queryClient);
    if (user) throw redirect({ to: roleHome(user.role) });
  },
  component: LoginPage,
});

function LoginPage() {
  const { redirect: target, reason } = Route.useSearch();
  return (
    <AuthLayout
      title="Sign in"
      subtitle="Use the email and password you registered with."
      footer={
        <>
          New here?{' '}
          <Link to="/register" className="link font-bold">
            Create an account
          </Link>
        </>
      }
    >
      {reason === 'expired' ? (
        <Alert tone="warning" className="mb-4">
          Your session expired. Please sign in again.
        </Alert>
      ) : null}
      <LoginForm redirect={safeRedirect(target)} />
    </AuthLayout>
  );
}
