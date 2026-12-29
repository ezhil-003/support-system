import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  useNavigate,
  useRouteContext,
  useRouter,
} from '@tanstack/react-router';
import type { PublicUser, RegisterRequest } from '@support-system/contracts';
import { toast } from '@/components/ui/toast-store';
import { roleHome } from '@/lib/constants';
import { safeRedirect } from '@/lib/redirect';
import { useRetrySafeWrite } from '@/lib/retry-safe-write';
import { login, logoutRequest, register } from './api';
import { authKeys } from './queries';
import { clearToken, setToken } from './storage';

/** Only valid below `_authed`, where the guard has already loaded the profile. */
export function useUser(): PublicUser {
  return useRouteContext({ from: '/_authed', select: ({ user }) => user });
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
  const write = useRetrySafeWrite();

  return useMutation({
    mutationFn: (input: RegisterRequest) =>
      write.run(input, ({ key }) => register(input, key)),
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
      // Leave first: clearing under an open page would make it fetch again.
      await navigate({ to: '/login', search: {} });
      queryClient.clear();
    },
  });
}
