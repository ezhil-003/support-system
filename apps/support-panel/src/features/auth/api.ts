import type {
  LoginRequest,
  LoginResponseData,
  ProfileResponseData,
  RegisterRequest,
  RegisterResponseData,
} from '@support-system/contracts';
import { api } from '@/lib/api/client';

export async function login(input: LoginRequest): Promise<LoginResponseData> {
  return (
    await api<LoginResponseData>('/auth/login', {
      method: 'POST',
      body: input,
    })
  ).data;
}

export async function register(
  input: RegisterRequest,
  idempotencyKey: string,
): Promise<RegisterResponseData> {
  return (
    await api<RegisterResponseData>('/auth/register', {
      method: 'POST',
      body: input,
      idempotencyKey,
    })
  ).data;
}

export async function fetchProfile(
  signal?: AbortSignal,
): Promise<ProfileResponseData['user']> {
  return (await api<ProfileResponseData>('/auth/profile', { signal })).data
    .user;
}

export async function logoutRequest(): Promise<void> {
  await api<{ revoked: boolean }>('/auth/logout', { method: 'POST' });
}
