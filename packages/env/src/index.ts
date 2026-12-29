import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createEnv } from '@t3-oss/env-core';
import { z } from 'zod';

const TEST_FALLBACK_JWT_SECRET =
  'test-only-jwt-secret-must-be-at-least-32-characters-long';

function findWorkspaceRoot(startDir: string): string {
  let current = resolve(startDir);
  while (true) {
    if (existsSync(resolve(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      return resolve(startDir);
    }
    current = parent;
  }
}

export const workspaceRoot = findWorkspaceRoot(
  dirname(fileURLToPath(import.meta.url)),
);

export const rootEnvPath = resolve(workspaceRoot, '.env');

export function loadRootEnv(override = false): {
  loaded: boolean;
  path: string;
} {
  if (!existsSync(rootEnvPath)) {
    return { loaded: false, path: rootEnvPath };
  }
  const result = dotenv.config({ path: rootEnvPath, override, quiet: true });
  return { loaded: !result.error, path: rootEnvPath };
}

// Load the single monorepo root .env once before validating process.env.
loadRootEnv(false);

const booleanString = (defaultValue: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(defaultValue)
    .transform((value) => value === 'true');

const jsonObject = z.string().transform((value, ctx) => {
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Reported below.
  }
  ctx.addIssue({ code: 'custom', message: 'must be a JSON object' });
  return z.NEVER;
});

export function createServerEnv(
  runtimeEnv: Record<string, string | undefined> = process.env,
) {
  const isTest = runtimeEnv.NODE_ENV === 'test';

  return createEnv({
    server: {
      NODE_ENV: z
        .enum(['development', 'production', 'test'])
        .default('development'),
      PORT: z.coerce.number().int().min(1).max(65535).default(4000),
      HOST: z.string().min(1).default('localhost'),
      CLIENT_URL: z.url().default('http://localhost:3000'),
      LOG_LEVEL: z.enum(['info', 'error']).default('info'),
      SERVICE_NAME: z.string().min(1).default('support-api'),
      SERVICE_VERSION: z.string().min(1).default('1.0.0'),
      COMMIT_SHA: z.string().min(1).optional(),
      REGION: z.string().min(1).optional(),
      INSTANCE_ID: z.string().min(1).optional(),

      // Database (single canonical DB_URL from root .env)
      DB_URL: isTest ? z.url().optional() : z.url(),
      TEST_DB_URL: z.url().optional(),

      // Auth & Sessions
      JWT_SECRET: isTest
        ? z.string().min(32).default(TEST_FALLBACK_JWT_SECRET)
        : z.string().min(32),
      JWT_ISSUER: z.string().min(1).default('support-api'),
      JWT_AUDIENCE: z.string().min(1).default('support-panel'),
      JWT_EXPIRES_IN: z.string().min(1).default('8h'),
      BCRYPT_ROUNDS: z.coerce
        .number()
        .int()
        .min(4)
        .max(14)
        .default(isTest ? 4 : 12),

      // AI
      AI_ENABLED: booleanString('true'),
      // Any OpenAI-compatible host; all three are needed for AI features.
      AI_BASE_URL: z.url().optional(),
      AI_MODEL: z.string().min(1).optional(),
      MODEL_API_KEY: z.string().min(1).optional(),
      AI_EXTRA_BODY: jsonObject.optional(),
      AI_TIMEOUT_MS: z.coerce
        .number()
        .int()
        .min(1000)
        .max(120_000)
        .default(30_000),
      AI_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(20),
      AI_RATE_LIMIT_WINDOW_MS: z.coerce
        .number()
        .int()
        .min(1000)
        .default(300_000),

      // OKF Knowledge Bundle
      KB_DIR: z.string().min(1).default('./knowledge'),
      KB_STRATEGY: z.enum(['auto', 'full', 'index']).default('auto'),
      KB_CONTEXT_BUDGET_TOKENS: z.coerce
        .number()
        .int()
        .min(1000)
        .default(16_000),
      KB_WATCH: booleanString('false'),

      // Uploads
      UPLOAD_DIR: z.string().min(1).default('./uploads'),
      MAX_UPLOAD_BYTES: z.coerce.number().int().min(1024).default(5_242_880),
    },
    runtimeEnv,
    emptyStringAsUndefined: true,
  });
}

export type ServerEnv = ReturnType<typeof createServerEnv>;

export const env: ServerEnv = createServerEnv(process.env);
