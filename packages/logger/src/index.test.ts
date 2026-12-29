import { Writable } from 'node:stream';
import { AppErrors } from '@support-system/result';
import { describe, expect, it } from 'vitest';
import { logger, type MiddlewareResponse } from './index.js';

function createMemoryStream() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    },
  });
  return {
    stream,
    entries: () =>
      lines
        .join('')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

describe('@support-system/logger', () => {
  it('emits a single structured wide event with business context and redaction', () => {
    const capture = createMemoryStream();
    const log = logger().configure({
      serviceName: 'support-api-test',
      serviceVersion: '1.2.3',
      environment: 'test',
      region: 'us-east-1',
      commitHash: 'abc123',
      destination: capture.stream,
    });

    const event = log
      .wide('ticket.create')
      .request({ id: 'req_1', method: 'POST', path: '/api/v1/tickets' })
      .user({ id: 'usr_1', subscription: 'enterprise', accountAgeDays: 400 })
      .business('ticket', { priority: 'high', password: 'secret-value' })
      .flags({ ai_triage: true })
      .status(201);

    event.emit();
    event.emit(); // idempotent

    const entries = capture.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      level: 'info',
      event: 'ticket.create',
      request_id: 'req_1',
      'service.name': 'support-api-test',
      'service.version': '1.2.3',
      'cloud.region': 'us-east-1',
      'vcs.commit.sha': 'abc123',
      'http.request.method': 'POST',
      'url.path': '/api/v1/tickets',
      status_code: 201,
      outcome: 'success',
      user: {
        id: 'usr_1',
        subscription: 'enterprise',
        account_age_days: 400,
      },
      ticket: {
        priority: 'high',
        password: '[REDACTED]',
      },
      feature_flags: {
        ai_triage: true,
      },
    });
    expect(typeof entries[0].duration_ms).toBe('number');
  });

  it('serializes AppError instances, logging a 4xx as a warning', () => {
    const capture = createMemoryStream();
    const log = logger().configure({
      serviceName: 'support-api-test',
      environment: 'test',
      destination: capture.stream,
    });

    log
      .wide('user.fetch')
      .request({ id: 'req_2' })
      .error(AppErrors.notFound('user', 42))
      .emit();

    const [entry] = capture.entries();
    expect(entry.level).toBe('warn');
    expect(entry.outcome).toBe('error');
    expect(entry.status_code).toBe(404);
    expect(entry.error).toMatchObject({
      type: 'NotFoundError',
      code: 'NOT_FOUND',
      message: 'user (42) not found',
      http_status: 404,
      context: { resource: 'user', resource_id: 42 },
    });
  });

  it('enriches the active request wide event via AsyncLocalStorage middleware', () => {
    const capture = createMemoryStream();
    const log = logger().configure({
      serviceName: 'support-api-test',
      environment: 'test',
      destination: capture.stream,
    });

    const listeners: Record<string, Array<() => void>> = {};
    const headers: Record<string, string> = {};
    const res: MiddlewareResponse = {
      statusCode: 200,
      setHeader(name, value) {
        headers[name] = value;
      },
      on(event, listener) {
        listeners[event] ??= [];
        listeners[event].push(listener);
      },
    };

    const middleware = log.middleware();
    middleware(
      {
        method: 'GET',
        path: '/api/v1/users',
        headers: { 'x-request-id': 'req_mw_1' },
      },
      res,
      () => {
        log.current().business('users', { count: 2 });
        for (const listener of listeners.finish ?? []) listener();
      },
    );

    expect(headers['x-request-id']).toBe('req_mw_1');
    const [entry] = capture.entries();
    expect(entry).toMatchObject({
      event: 'http.request',
      request_id: 'req_mw_1',
      status_code: 200,
      outcome: 'success',
      users: { count: 2 },
    });
  });

  function runMiddleware(
    path: string,
    requestId: string,
    during: (log: ReturnType<typeof logger>) => void,
    end: 'finish' | 'close',
  ) {
    const capture = createMemoryStream();
    const log = logger().configure({
      environment: 'test',
      destination: capture.stream,
    });
    const listeners: Record<string, Array<() => void>> = {};
    const res: MiddlewareResponse = {
      statusCode: 200,
      setHeader: () => undefined,
      on: (event, listener) => (listeners[event] ??= []).push(listener),
    };
    log.middleware()(
      { method: 'GET', path, headers: { 'x-request-id': requestId } },
      res,
      () => during(log),
    );
    for (const listener of listeners[end] ?? []) listener();
    return capture.entries()[0];
  }

  it('logs an abandoned request as aborted, not as a success', () => {
    const entry = runMiddleware('/api/tickets', 'r1', () => {}, 'close');
    expect(entry).toMatchObject({
      level: 'warn',
      outcome: 'aborted',
      status_code: 499,
    });
  });

  it('adds up repeated work, groups by route and rejects unsafe request ids', () => {
    const entry = runMiddleware(
      '/api/tickets/3f2b8f0e-6f0e-4c55-9a4e-0d6a3a1b2c3d/messages',
      'bad id\n{"level":"error"}',
      (log) => {
        log.current().increment('db', { operations: 1, duration_ms: 1.5 });
        log.current().increment('db', { operations: 1, duration_ms: 2.5 });
      },
      'finish',
    );
    expect(entry).toMatchObject({
      'http.route': '/api/tickets/:id/messages',
      db: { operations: 2, duration_ms: 4 },
    });
    expect(entry.request_id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
