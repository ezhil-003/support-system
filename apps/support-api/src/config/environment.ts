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
    baseUrl: env.AI_BASE_URL,
    model: env.AI_MODEL,
    apiKey: env.MODEL_API_KEY,
    extraBody: env.AI_EXTRA_BODY,
    /** Switched on and complete: anything less turns AI features off. */
    isConfigured: Boolean(
      env.AI_ENABLED && env.AI_BASE_URL && env.AI_MODEL && env.MODEL_API_KEY,
    ),
    timeoutMs: env.AI_TIMEOUT_MS,
    rateLimitMax: env.AI_RATE_LIMIT_MAX,
    rateLimitWindowMs: env.AI_RATE_LIMIT_WINDOW_MS,
    dailyTokenBudget: env.AI_DAILY_TOKEN_BUDGET,
    /** Off in tests, so one test's answer is never served to another. */
    cacheEnabled: env.AI_CACHE_ENABLED && env.NODE_ENV !== 'test',
  },

  embedding: {
    model: env.EMBEDDING_MODEL,
    baseUrl: env.EMBEDDING_BASE_URL ?? env.AI_BASE_URL,
    apiKey: env.EMBEDDING_API_KEY ?? env.MODEL_API_KEY,
    /** Tests never call a real host; they inject their own embedder. */
    enabled: env.AI_ENABLED && env.EMBEDDING_ENABLED && env.NODE_ENV !== 'test',
  },

  kb: {
    dir: env.KB_DIR,
    strategy: env.KB_STRATEGY,
    contextBudgetTokens: env.KB_CONTEXT_BUDGET_TOKENS,
    minSimilarity: env.KB_MIN_SIMILARITY,
    minCoverage: env.KB_MIN_COVERAGE,
    watch: env.KB_WATCH,
  },

  upload: {
    blobToken: env.BLOB_READ_WRITE_TOKEN,
    blobAccess: env.BLOB_ACCESS,
    maxBytes: env.MAX_UPLOAD_BYTES,
  },

  isDevelopment: env.NODE_ENV === 'development',
  isProduction: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
} as const;

export default config;
