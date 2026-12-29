import { queryOptions, type QueryClient } from '@tanstack/react-query';
import type { PublicUser } from '@support-system/contracts';
import { isApiError } from '@/lib/api/errors';
import { fetchProfile } from './api';
import { clearToken, getToken } from './storage';

export const authKeys = {
  profile: ['auth', 'profile'] as const,
};

export const profileQuery = queryOptions({
  queryKey: authKeys.profile,
  queryFn: ({ signal }) => fetchProfile(signal),
  staleTime: 5 * 60_000,
});

/**
 * Route guards call this before rendering. A stored token that the server
 * rejects is dropped here so the guard sends the person to /login.
 */
export async function getCurrentUser(
  queryClient: QueryClient,
): Promise<PublicUser | null> {
  if (!getToken()) return null;
  try {
    return await queryClient.ensureQueryData(profileQuery);
  } catch (error) {
    if (isApiError(error) && error.status === 401) {
      clearToken();
      queryClient.clear();
      return null;
    }
    throw error;
  }
}
