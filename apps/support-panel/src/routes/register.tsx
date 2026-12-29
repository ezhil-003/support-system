import { Link, createFileRoute, redirect } from '@tanstack/react-router';
import { AuthLayout } from '@/features/auth/AuthLayout';
import { RegisterForm } from '@/features/auth/RegisterForm';
import { getCurrentUser } from '@/features/auth/queries';
import { roleHome } from '@/lib/constants';
import { pageHead } from '@/lib/title';

export const Route = createFileRoute('/register')({
  head: () =>
    pageHead(
      'Create account',
      'Create a customer account to raise support tickets and follow every reply.',
    ),
  beforeLoad: async ({ context }) => {
    const user = await getCurrentUser(context.queryClient);
    if (user) throw redirect({ to: roleHome(user.role) });
  },
  component: RegisterPage,
});

function RegisterPage() {
  return (
    <AuthLayout
      title="Create your account"
      subtitle="Customer accounts can raise and track support tickets."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" search={{}} className="link font-bold">
            Sign in
          </Link>
        </>
      }
    >
      <RegisterForm />
    </AuthLayout>
  );
}
