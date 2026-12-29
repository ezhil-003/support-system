import type {
  TicketCategory,
  TicketPriority,
  TicketStatus,
  UserRole,
} from '@support-system/contracts';

export const STATUS_LABEL: Record<TicketStatus, string> = {
  new: 'New',
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
};

export const PRIORITY_LABEL: Record<TicketPriority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  urgent: 'Urgent',
};

export const CATEGORY_LABEL: Record<TicketCategory, string> = {
  technical: 'Technical',
  billing: 'Billing',
  account: 'Account',
  general: 'General',
};

export const ROLE_LABEL: Record<UserRole, string> = {
  customer: 'Customer',
  agent: 'Support agent',
};

/** Full class strings so Tailwind can see them at build time. */
export const STATUS_CLASS: Record<TicketStatus, string> = {
  new: 'bg-status-new text-status-new-ink border-status-new-line',
  open: 'bg-status-open text-status-open-ink border-status-open-line',
  in_progress:
    'bg-status-in-progress text-status-in-progress-ink border-status-in-progress-line',
  resolved:
    'bg-status-resolved text-status-resolved-ink border-status-resolved-line',
};

export const PRIORITY_CLASS: Record<TicketPriority, string> = {
  low: 'bg-priority-low text-priority-low-ink border-priority-low-line',
  medium:
    'bg-priority-medium text-priority-medium-ink border-priority-medium-line',
  high: 'bg-priority-high text-priority-high-ink border-priority-high-line',
  urgent:
    'bg-priority-urgent text-priority-urgent-ink border-priority-urgent-line',
};

export function roleHome(role: UserRole): '/customer' | '/agent' {
  return role === 'agent' ? '/agent' : '/customer';
}

export const ATTACHMENT_ACCEPT =
  'image/png,image/jpeg,image/webp,application/pdf,text/plain';
export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
