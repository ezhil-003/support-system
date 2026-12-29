import { describe, expect, it, vi } from 'vitest';
import type { TicketDetailDto } from '@support-system/contracts';

vi.mock('@/env', () => ({ env: { VITE_API_URL: 'http://api.test/' } }));
const { applyAgentPatch } = await import('./queries');

describe('applyAgentPatch', () => {
  const ticket = {
    status: 'open',
    priority: 'low',
    assignedAgent: { id: 'a1', name: 'Ana' },
  } as TicketDetailDto;
  const agents = [{ id: 'a2', name: 'Ben' }] as Parameters<
    typeof applyAgentPatch
  >[2];

  it('changes only the patched fields and never mutates the ticket', () => {
    expect(applyAgentPatch(ticket, { priority: 'high' }, agents)).toEqual({
      ...ticket,
      priority: 'high',
    });
    expect(ticket.priority).toBe('low');
  });

  it('separates "unassign" from "leave the assignee alone"', () => {
    const assign = (id: string | null) =>
      applyAgentPatch(ticket, { assignedAgentId: id }, agents).assignedAgent;
    expect(assign('a2')).toEqual({ id: 'a2', name: 'Ben' });
    expect(assign(null)).toBeNull();
  });
});
