import { defineConfig } from 'drizzle-kit';
import { env } from '@support-system/env';

export default defineConfig({
  schema: './src/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: env.DB_URL ?? '',
  },
});
