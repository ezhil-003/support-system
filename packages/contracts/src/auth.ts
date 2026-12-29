import { z } from 'zod';
import { isoDateTimeSchema, uuidSchema } from './common.js';
import { userRoleSchema } from './enums.js';

const MAX_BCRYPT_BYTES = 72;

function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(255, 'Email must be at most 255 characters')
  .pipe(z.email('Enter a valid email address'));

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters')
  .refine(
    (value) => utf8ByteLength(value) <= MAX_BCRYPT_BYTES,
    'Password must be at most 72 bytes',
  )
  .refine(
    (value) => /[A-Za-z]/.test(value) && /\d/.test(value),
    'Password must include at least one letter and one number',
  );

export const registerRequestSchema = z
  .strictObject({
    name: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters')
      .max(100, 'Full name must be at most 100 characters'),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string().min(1, 'Confirm password is required'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export const loginRequestSchema = z.strictObject({
  email: emailSchema,
  password: z
    .string()
    .min(1, 'Password is required')
    .max(72, 'Password must be at most 72 characters'),
});

export const publicUserSchema = z.strictObject({
  id: uuidSchema,
  name: z.string().min(1).max(100),
  email: z.email(),
  role: userRoleSchema,
  createdAt: isoDateTimeSchema,
});

export const registerResponseDataSchema = z.strictObject({
  user: publicUserSchema,
});

export const loginResponseDataSchema = z.strictObject({
  token: z.string().min(1),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number().int().positive(),
  user: publicUserSchema,
});

export const profileResponseDataSchema = z.strictObject({
  user: publicUserSchema,
});

export const logoutResponseDataSchema = z.strictObject({
  revoked: z.boolean(),
});

export const logoutAllResponseDataSchema = z.strictObject({
  revokedCount: z.number().int().nonnegative(),
});

export type RegisterRequest = z.infer<typeof registerRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type PublicUser = z.infer<typeof publicUserSchema>;
export type RegisterResponseData = z.infer<typeof registerResponseDataSchema>;
export type LoginResponseData = z.infer<typeof loginResponseDataSchema>;
export type ProfileResponseData = z.infer<typeof profileResponseDataSchema>;
export type LogoutResponseData = z.infer<typeof logoutResponseDataSchema>;
export type LogoutAllResponseData = z.infer<typeof logoutAllResponseDataSchema>;
