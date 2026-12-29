import { describe, expect, it } from 'vitest';
import {
  agentListDefaults,
  agentListSearch,
  hasFilters,
  toListParams,
} from './search';

describe('ticket list search params', () => {
  it('fills defaults and drops values it does not understand', () => {
    expect(agentListSearch.parse({})).toEqual(agentListDefaults);
    expect(
      agentListSearch.parse({
        page: -3,
        limit: 9999,
        sort: 'password',
        assignedTo: 'someone',
        status: 'open',
        extra: 'x',
      }),
    ).toEqual({ ...agentListDefaults, status: 'open' });
  });

  it('counts filters, not sorting or paging', () => {
    const search = agentListSearch.parse({ page: 2, sort: 'priority' });
    expect(hasFilters(search)).toBe(false);
    expect(hasFilters({ ...search, assignedTo: 'me' })).toBe(true);
    expect(toListParams(search)).toMatchObject({ page: 2, limit: 10 });
  });
});
