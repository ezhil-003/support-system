import { env } from '@support-system/env';

export { env };

const config = {
  env: env.NODE_ENV,
  port: env.PORT,
  host: env.HOST,
  clientUrl: env.CLIENT_URL,
  logLevel: env.LOG_LEVEL,
  serviceName: env.SERVICE_NAME,
  serviceVersion: env.SERVICE_VERSION,
  commitHash: env.COMMIT_SHA,
  region: env.REGION,
  instanceId: env.INSTANCE_ID,
  databaseUrl: env.DB_URL,
  testDatabaseUrl: env.TEST_DB_URL,

  jwt: {
    secret: env.JWT_SECRET,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    expiresIn: env.JWT_EXPIRES_IN,
  },
  bcryptRounds: env.BCRYPT_ROUNDS,

  ai: {
    enabled: env.AI_ENABLED,
    provider: env.AI_PROVIDER,
    geminiApiKey: env.GEMINI_API_KEY,
    model: env.AI_MODEL,
    baseUrl: env.AI_BASE_URL,
    timeoutMs: env.AI_TIMEOUT_MS,
    rateLimitMax: env.AI_RATE_LIMIT_MAX,
    rateLimitWindowMs: env.AI_RATE_LIMIT_WINDOW_MS,
  },

  kb: {
    dir: env.KB_DIR,
    strategy: env.KB_STRATEGY,
    contextBudgetTokens: env.KB_CONTEXT_BUDGET_TOKENS,
    watch: env.KB_WATCH,
  },

  upload: {
    dir: env.UPLOAD_DIR,
    maxBytes: env.MAX_UPLOAD_BYTES,
  },

  isDevelopment: env.NODE_ENV === 'development',
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
} as const;

export default config;
