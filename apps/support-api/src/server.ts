import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express } from 'express';
import { AppErrors } from '@support-system/result';

import { app as defaultApp } from './app.js';
import config from '@/config/environment.js';
import knowledgeService from '@/knowledge/knowledge.service.js';
import database, { initDatabase } from '@/utils/db.js';
import appLogger from '@/utils/logger.js';
import { startMaintenance } from '@/utils/maintenance.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;
const KEEP_ALIVE_TIMEOUT_MS = 65_000;
const HEADERS_TIMEOUT_MS = 66_000;
const REQUEST_TIMEOUT_MS = 30_000;

export function formatBind(
  address: string | AddressInfo | null,
  fallbackPort: number | string,
): string {
  if (typeof address === 'string') {
    return `pipe ${address}`;
  }
  if (address && typeof address === 'object') {
    return `port ${address.port}`;
  }
  return typeof fallbackPort === 'string'
    ? `pipe ${fallbackPort}`
    : `port ${fallbackPort}`;
}

export function describeListenError(
  error: NodeJS.ErrnoException,
  port: number | string,
): { code: string; message: string; fatal: boolean } {
  const bind = typeof port === 'string' ? `Pipe ${port}` : `Port ${port}`;

  if (error.syscall !== 'listen') {
    return {
      code: error.code ?? 'SERVER_ERROR',
      message: error.message || 'Unexpected server error',
      fatal: true,
    };
  }

  switch (error.code) {
    case 'EACCES':
      return {
        code: 'EACCES',
        message: `${bind} requires elevated privileges`,
        fatal: true,
      };
    case 'EADDRINUSE':
      return {
        code: 'EADDRINUSE',
        message: `${bind} is already in use`,
        fatal: true,
      };
    case 'EADDRNOTAVAIL':
      return {
        code: 'EADDRNOTAVAIL',
        message: `Bind address for ${bind} is not available`,
        fatal: true,
      };
    default:
      return {
        code: error.code ?? 'LISTEN_ERROR',
        message: error.message || `Failed to listen on ${bind}`,
        fatal: true,
      };
  }
}

export interface RunningServer {
  server: Server;
  bind: string;
  port: number;
  shutdown: (signal: string, exitCode?: number) => Promise<void>;
}

export interface StartServerOptions {
  expressApp?: Express;
  port?: number;
  host?: string;
  databaseUrl?: string;
  registerProcessHandlers?: boolean;
  exitOnShutdown?: boolean;
  shutdownTimeoutMs?: number;
}

function closeHttpServer(server: Server): Promise<void> {
  return new Promise((resolveClose, rejectClose) => {
    if (!server.listening) {
      resolveClose();
      return;
    }

    server.close((err) => {
      if (err) {
        rejectClose(err);
        return;
      }
      resolveClose();
    });

    if (typeof server.closeIdleConnections === 'function') {
      server.closeIdleConnections();
    }
  });
}

export async function startServer(
  options?: StartServerOptions,
): Promise<RunningServer> {
  const expressApp = options?.expressApp ?? defaultApp;
  const port: number = options?.port ?? (expressApp.get('port') as number);
  const host: string = options?.host ?? (expressApp.get('host') as string);
  const registerProcessHandlers = options?.registerProcessHandlers ?? true;
  const exitOnShutdown = options?.exitOnShutdown ?? true;
  const shutdownTimeoutMs = options?.shutdownTimeoutMs ?? SHUTDOWN_TIMEOUT_MS;

  const bootstrapEvent = appLogger.wide('server.bootstrap').business('config', {
    env: config.env,
    host,
    port,
    log_level: config.logLevel,
    client_url: config.clientUrl,
    pid: process.pid,
  });

  // 1. Load and verify database before opening HTTP listener
  const dbResult = await initDatabase(
    options && 'databaseUrl' in options
      ? options.databaseUrl
      : config.databaseUrl,
  );

  if (dbResult.isErr()) {
    bootstrapEvent
      .business('db', { status: 'failed' })
      .error(dbResult.error)
      .emit('error');
    await database.close();
    throw dbResult.error;
  }

  bootstrapEvent.business('db', {
    status: dbResult.value.status,
    ...(dbResult.value.status === 'connected'
      ? { latency_ms: dbResult.value.latencyMs }
      : {}),
  });

  // 1b. Load OKF knowledge bundle into memory (failure logs & degrades gracefully)
  if (!knowledgeService.getBundle()) {
    const loadedKb = knowledgeService.load();
    bootstrapEvent.business('knowledge', {
      status: loadedKb ? 'loaded' : 'empty',
      concepts: loadedKb?.activeConcepts.length ?? 0,
      strategy: knowledgeService.getStrategy(),
    });
  }

  // 2. Create HTTP server with safe keep-alive and request timeouts
  const server = http.createServer(expressApp);
  server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = HEADERS_TIMEOUT_MS;
  server.requestTimeout = REQUEST_TIMEOUT_MS;

  let shuttingDown = false;
  let stopMaintenance: (() => void) | undefined;

  const shutdown = async (signal: string, exitCode = 0): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    expressApp.set('shuttingDown', true);

    const shutdownEvent = appLogger
      .wide('server.shutdown')
      .business('shutdown', { signal, exit_code: exitCode });

    const forceTimer = setTimeout(() => {
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
      shutdownEvent
        .error(
          AppErrors.internal(
            `Graceful shutdown timed out after ${shutdownTimeoutMs}ms`,
          ),
        )
        .emit('error');
      if (exitOnShutdown) {
        process.exit(1);
      }
    }, shutdownTimeoutMs);
    forceTimer.unref();

    let finalExitCode = exitCode;
    stopMaintenance?.();

    try {
      await closeHttpServer(server);
      shutdownEvent.business('server', { closed: true });
    } catch (cause) {
      finalExitCode = 1;
      shutdownEvent
        .business('server', { closed: false })
        .error(
          AppErrors.internal('Failed to close HTTP server cleanly', cause),
        );
    }

    const dbCloseResult = await database.close();
    if (dbCloseResult.isErr()) {
      finalExitCode = 1;
      shutdownEvent
        .business('db', { closed: false })
        .error(dbCloseResult.error);
    } else {
      shutdownEvent.business('db', { closed: true });
    }

    clearTimeout(forceTimer);

    if (finalExitCode === 0) {
      shutdownEvent.outcome('success').emit('info');
    } else {
      shutdownEvent.outcome('error').emit('error');
    }

    if (exitOnShutdown) {
      process.exit(finalExitCode);
    }
  };

  // 3. Bind HTTP server and handle listen errors cleanly
  try {
    await new Promise<void>((resolveListen, rejectListen) => {
      const onStartupError = (error: NodeJS.ErrnoException) => {
        server.off('listening', onStartupListening);
        const info = describeListenError(error, port);
        bootstrapEvent.business('server', {
          listening: false,
          error_code: info.code,
          syscall: error.syscall,
        });
        rejectListen(AppErrors.internal(info.message, error));
      };

      const onStartupListening = () => {
        server.off('error', onStartupError);
        resolveListen();
      };

      server.once('error', onStartupError);
      server.once('listening', onStartupListening);
      server.listen(port, host);
    });
  } catch (error) {
    bootstrapEvent.error(error).emit('error');
    await database.close();
    throw error;
  }

  // Runtime server errors after startup
  server.on('error', (error: NodeJS.ErrnoException) => {
    const info = describeListenError(error, port);
    appLogger
      .wide('server.error')
      .business('server', { code: info.code, syscall: error.syscall })
      .error(AppErrors.internal(info.message, error))
      .emit('error');

    if (info.fatal) {
      void shutdown('SERVER_ERROR', 1);
    }
  });

  const addr = server.address();
  const actualPort =
    addr && typeof addr === 'object' ? addr.port : Number(port);
  const bind = formatBind(addr, port);

  bootstrapEvent
    .business('server', {
      listening: true,
      bind,
      host,
      port: actualPort,
      url: `http://${host}:${actualPort}`,
    })
    .outcome('success')
    .emit('info');

  if (dbResult.value.status === 'connected') {
    stopMaintenance = startMaintenance();
  }

  // 4. Register process lifecycle & fatal error handlers
  if (registerProcessHandlers) {
    process.once('SIGINT', () => {
      void shutdown('SIGINT', 0);
    });
    process.once('SIGTERM', () => {
      void shutdown('SIGTERM', 0);
    });
    // `on`, not `once`: a second error while draining would otherwise kill the
    // process before the shutdown finishes. shutdown() itself only runs once.
    process.on('unhandledRejection', (reason) => {
      appLogger
        .wide('process.unhandled_rejection')
        .error(AppErrors.internal('Unhandled promise rejection', reason))
        .emit('error');
      void shutdown('unhandledRejection', 1);
    });
    process.on('uncaughtException', (error) => {
      appLogger
        .wide('process.uncaught_exception')
        .error(AppErrors.internal('Uncaught exception', error))
        .emit('error');
      void shutdown('uncaughtException', 1);
    });
  }

  return {
    server,
    bind,
    port: actualPort,
    shutdown,
  };
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  startServer().catch(() => {
    process.exit(1);
  });
}

export default startServer;
