/**
 * Facts that are arithmetic, so the model is never asked to work them out: it
 * passes the input in and quotes the result.
 */

export type RefundReason = 'duplicate' | 'after_cancellation' | 'other';

export interface RefundEligibility {
  result: 'eligible' | 'needs_agent_review' | 'invalid_date';
  daysSinceCharge?: number;
  rule: string;
}

const DAY_MS = 24 * 60 * 60_000;

export function refundEligibility(
  chargeDate: string,
  reason: RefundReason,
  windowDays: number,
  now: Date,
): RefundEligibility {
  const charged = Date.parse(`${chargeDate}T00:00:00Z`);
  const days = Math.floor((now.getTime() - charged) / DAY_MS);
  if (Number.isNaN(charged) || days < 0) {
    return { result: 'invalid_date', rule: 'Ask for the date of the charge.' };
  }
  if (reason !== 'other') {
    return {
      result: 'eligible',
      daysSinceCharge: days,
      rule: 'Duplicate charges and charges after a cancellation are always refunded.',
    };
  }
  return days <= windowDays
    ? {
        result: 'eligible',
        daysSinceCharge: days,
        rule: `Within the ${windowDays}-day refund window.`,
      }
    : {
        result: 'needs_agent_review',
        daysSinceCharge: days,
        rule: `Older than ${windowDays} days: reviewed case by case.`,
      };
}

/** Support hours from the contact article: weekdays, 9:00 to 17:00 UTC. */
const OPENS = 9;
const CLOSES = 17;
/** "Usually within one business day." */
export const FIRST_RESPONSE_TARGET_HOURS = CLOSES - OPENS;

export function businessHoursBetween(from: Date, to: Date): number {
  let total = 0;
  for (
    let day = Date.UTC(
      from.getUTCFullYear(),
      from.getUTCMonth(),
      from.getUTCDate(),
    );
    day < to.getTime();
    day += DAY_MS
  ) {
    const weekday = new Date(day).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const start = Math.max(from.getTime(), day + OPENS * 60 * 60_000);
    const end = Math.min(to.getTime(), day + CLOSES * 60 * 60_000);
    total += Math.max(0, end - start);
  }
  return Math.round((total / (60 * 60_000)) * 10) / 10;
}

export function slaStatus(
  createdAt: Date,
  firstResponseAt: Date | null,
  now: Date,
) {
  const waited = businessHoursBetween(createdAt, firstResponseAt ?? now);
  return {
    firstResponse: firstResponseAt ? 'sent' : 'not_sent',
    businessHoursWaited: waited,
    targetBusinessHours: FIRST_RESPONSE_TARGET_HOURS,
    overdue: waited > FIRST_RESPONSE_TARGET_HOURS,
  };
}
