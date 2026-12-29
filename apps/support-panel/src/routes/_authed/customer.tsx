import { Outlet, createFileRoute, redirect } from '@tanstack/react-router';
import { CustomerShell, type NavItem } from '@/components/layout/AppShell';
import { ChatWidget } from '@/features/ai/ChatWidget';

const NAV: NavItem[] = [
  {
    label: 'My tickets',
    link: { to: '/customer', activeOptions: { exact: true } },
  },
  { label: 'New ticket', link: { to: '/customer/tickets/new' } },
];

export const Route = createFileRoute('/_authed/customer')({
  beforeLoad: ({ context }) => {
    if (context.user.role !== 'customer') throw redirect({ to: '/agent' });
  },
  component: CustomerLayout,
});

function CustomerLayout() {
  return (
    <CustomerShell nav={NAV}>
      <Outlet />
      <ChatWidget />
    </CustomerShell>
  );
}
