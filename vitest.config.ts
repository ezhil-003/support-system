import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'env',
          root: './packages/env',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'contracts',
          root: './packages/contracts',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'result',
          root: './packages/result',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'logger',
          root: './packages/logger',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'db',
          root: './packages/db',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        resolve: {
          alias: {
            '@': resolve(import.meta.dirname, './apps/support-api/src'),
          },
        },
        test: {
          name: 'support-api',
          root: './apps/support-api',
          include: ['src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        resolve: {
          alias: {
            '@': resolve(import.meta.dirname, './apps/support-panel/src'),
            '#': resolve(import.meta.dirname, './apps/support-panel/src'),
          },
        },
        test: {
          name: 'support-panel',
          root: './apps/support-panel',
          include: ['src/**/*.test.{ts,tsx}'],
          environment: 'node',
        },
      },
    ],
  },
});
