import { Outlet, createFileRoute, redirect } from '@tanstack/react-router';
import { AgentShell, type NavItem } from '@/components/layout/AppShell';

const NAV: NavItem[] = [
  {
    label: 'Dashboard',
    link: {
      to: '/agent',
      search: {},
      activeOptions: { exact: true, includeSearch: true },
    },
  },
  {
    label: 'My tickets',
    link: {
      to: '/agent',
      search: { assignedTo: 'me' },
      activeOptions: { exact: true, includeSearch: true },
    },
  },
  {
    label: 'Unassigned',
    link: {
      to: '/agent',
      search: { assignedTo: 'unassigned' },
      activeOptions: { exact: true, includeSearch: true },
    },
  },
  { label: 'Insights', link: { to: '/agent/insights' } },
];

export const Route = createFileRoute('/_authed/agent')({
  beforeLoad: ({ context }) => {
    if (context.user.role !== 'agent') throw redirect({ to: '/customer' });
  },
  component: AgentLayout,
});

function AgentLayout() {
  return (
    <AgentShell nav={NAV}>
      <Outlet />
    </AgentShell>
  );
}
