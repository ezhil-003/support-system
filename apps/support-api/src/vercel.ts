import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Express } from 'express';
import { AppErrors, isAppError } from '@support-system/result';
import { app as defaultApp } from './app.js';
import config from '@/config/environment.js';
import knowledgeService from '@/knowledge/knowledge.service.js';
import database, { initDatabase } from '@/utils/db.js';
import appLogger from '@/utils/logger.js';

export interface CreateVercelHandlerOptions {
  expressApp?: Express;
  init?: () => Promise<void>;
}

let inFlightInit: Promise<void> | undefined;

/**
 * Cold-start initializer for Vercel Functions. Deduplicates concurrent startup
 * requests and clears the in-flight promise so a transient failure retries.
 */
export async function ensureServerlessInitialized(): Promise<void> {
  const needsDb = Boolean(config.databaseUrl) && !database.isConnected();
  const needsKb = !knowledgeService.getBundle();

  if (!needsDb && !needsKb) {
    return;
  }

  if (!inFlightInit) {
    inFlightInit = (async () => {
      if (config.databaseUrl && !database.isConnected()) {
        const dbResult = await initDatabase(config.databaseUrl);
        if (dbResult.isErr()) {
          throw dbResult.error;
        }
      }

      if (!knowledgeService.getBundle()) {
        knowledgeService.load();
      }
    })().finally(() => {
      inFlightInit = undefined;
    });
  }

  await inFlightInit;
}

export function createVercelHandler(options?: CreateVercelHandlerOptions) {
  const expressApp = options?.expressApp ?? defaultApp;
  const init = options?.init ?? ensureServerlessInitialized;

  return async function handler(
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    try {
      await init();
    } catch (cause) {
      appLogger
        .wide('server.bootstrap')
        .business('runtime', { target: 'vercel' })
        .error(
          isAppError(cause)
            ? cause
            : AppErrors.internal('Serverless initialization failed', cause),
        )
        .emit('error');

      if (!res.headersSent) {
        res.statusCode = 503;
        res.setHeader('content-type', 'application/json; charset=utf-8');
        res.end(
          JSON.stringify({
            success: false,
            error: {
              code: 'SERVICE_UNAVAILABLE',
              message: 'Service temporarily unavailable',
            },
          }),
        );
      }
      return;
    }

    await new Promise<void>((resolve) => {
      const done = () => {
        res.off('finish', done);
        res.off('close', done);
        resolve();
      };
      res.once('finish', done);
      res.once('close', done);
      expressApp(req as Parameters<Express>[0], res as Parameters<Express>[1]);
      if (res.writableEnded) {
        done();
      }
    });
  };
}

const handler = createVercelHandler();

export default handler;
