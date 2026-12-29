import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import type { PublicUser } from '@support-system/contracts';
import { toast } from '@/components/ui/toast-store';
import { roleHome } from '@/lib/constants';
import { safeRedirect } from '@/lib/redirect';
import { login, logoutRequest, register } from './api';
import { authKeys, profileQuery } from './queries';
import { clearToken, setToken } from './storage';

/** Only valid below `_authed`, where the guard has already loaded the profile. */
export function useUser(): PublicUser {
  const { data } = useQuery(profileQuery);
  if (!data) throw new Error('useUser called outside an authenticated route');
  return data;
}

export function useLogin(redirect?: string) {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: login,
    onSuccess: async (result) => {
      setToken(result.token);
      queryClient.setQueryData(authKeys.profile, result.user);
      await router.invalidate();
      const target = safeRedirect(redirect);
      if (target) {
        await navigate({ href: target });
      } else {
        await navigate({ to: roleHome(result.user.role) });
      }
    },
  });
}

export function useRegister() {
  const navigate = useNavigate();

  return useMutation({
    mutationFn: register,
    onSuccess: async () => {
      toast.success('Account created. Please sign in.');
      await navigate({ to: '/login', search: {} });
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  return useMutation({
    mutationFn: logoutRequest,
    // The token is dropped locally even if revocation fails (e.g. already expired).
    onSettled: async () => {
      clearToken();
      queryClient.clear();
      await navigate({ to: '/login', search: {} });
    },
  });
}
