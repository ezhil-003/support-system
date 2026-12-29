import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { trace } from '@opentelemetry/api';
import {
  httpStatusOf,
  toLogPayload,
  type StructuredErrorLog,
} from '@support-system/result';
import pino, { type DestinationStream, type Logger as PinoLogger } from 'pino';

export type LogLevel = 'info' | 'warn' | 'error';
export type EventOutcome = 'success' | 'error' | 'aborted';

/** nginx's code for "the client closed the connection first". */
const CLIENT_CLOSED_REQUEST = 499;
/** Client-supplied ids end up in logs, so only a plain short token is kept. */
const SAFE_REQUEST_ID = /^[\w.:-]{1,64}$/;
const UUID_IN_PATH =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export interface OtelResourceContext {
  serviceName: string;
  serviceVersion?: string;
  environment?: string;
  commitHash?: string;
  region?: string;
  instanceId?: string;
}

export interface LoggerConfig extends Partial<OtelResourceContext> {
  level?: LogLevel;
  pretty?: boolean;
  redactPaths?: string[];
  destination?: DestinationStream;
}

export interface RequestContext {
  id?: string;
  method?: string;
  path?: string;
  userAgent?: string;
  ip?: string;
}

export interface UserContext {
  id: string | number;
  subscription?: string;
  role?: string;
  accountAgeDays?: number;
  [key: string]: unknown;
}

export interface MiddlewareRequest {
  method: string;
  originalUrl?: string;
  url?: string;
  path?: string;
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}

export interface MiddlewareResponse {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  on(event: 'finish' | 'close', listener: () => void): unknown;
}

export type MiddlewareNext = (err?: unknown) => void;

export const DEFAULT_REDACT_PATHS: readonly string[] = [
  'password',
  '*.password',
  'token',
  '*.token',
  'accessToken',
  '*.accessToken',
  'refreshToken',
  '*.refreshToken',
  'secret',
  '*.secret',
  'authorization',
  '*.authorization',
  'cookie',
  '*.cookie',
  'apiKey',
  '*.apiKey',
  'api_key',
  '*.api_key',
  'creditCard',
  '*.creditCard',
  'req.headers.authorization',
  'req.headers.cookie',
];

function getHeaderValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const value = headers[name.toLowerCase()] ?? headers[name];
  if (Array.isArray(value)) return value[0];
  return value;
}

export function getActiveOtelContext(): {
  trace_id?: string;
  span_id?: string;
  trace_flags?: number;
} {
  const spanContext = trace.getActiveSpan()?.spanContext();
  if (!spanContext) return {};
  return {
    trace_id: spanContext.traceId,
    span_id: spanContext.spanId,
    trace_flags: spanContext.traceFlags,
  };
}

function buildBaseAttributes(config: LoggerConfig): Record<string, unknown> {
  return {
    'service.name': config.serviceName ?? 'support-system',
    ...(config.serviceVersion
      ? { 'service.version': config.serviceVersion }
      : {}),
    'deployment.environment': config.environment ?? 'development',
    ...(config.commitHash ? { 'vcs.commit.sha': config.commitHash } : {}),
    ...(config.region ? { 'cloud.region': config.region } : {}),
    ...(config.instanceId ? { 'service.instance.id': config.instanceId } : {}),
    'runtime.name': 'node',
    'runtime.version': process.version,
  };
}

function createPinoInstance(config: LoggerConfig): PinoLogger {
  const usePretty = config.pretty === true && config.destination === undefined;
  const redactPaths = [
    ...new Set([...DEFAULT_REDACT_PATHS, ...(config.redactPaths ?? [])]),
  ];

  const options: pino.LoggerOptions = {
    level: config.level ?? 'info',
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ level: label }),
    },
    base: buildBaseAttributes(config),
    mixin: () => getActiveOtelContext(),
    redact: {
      paths: redactPaths,
      censor: '[REDACTED]',
    },
    ...(usePretty
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
              ignore: 'pid,hostname',
            },
          },
        }
      : {}),
  };

  if (config.destination) {
    return pino(options, config.destination);
  }
  return pino(options);
}

const wideEventStorage = new AsyncLocalStorage<WideEventBuilder>();

let singletonConfig: LoggerConfig = {
  serviceName: 'support-system',
  environment: process.env.NODE_ENV ?? 'development',
  level: 'info',
  pretty: false,
};
let singletonPino: PinoLogger = createPinoInstance(singletonConfig);

/** `error` means "our fault": a 4xx is worth seeing but must not page anyone. */
function levelFor(event: Record<string, unknown>): LogLevel {
  const status = event.status_code;
  if (typeof status === 'number' && status >= 400) {
    return status >= 500 ? 'error' : 'warn';
  }
  return event.outcome === 'error' ? 'error' : 'info';
}

export class WideEventBuilder {
  private readonly startTimeMs: number;
  private readonly fields: Record<string, unknown>;
  private emitted = false;
  private isNoop: boolean;

  constructor(
    eventName: string,
    private readonly pinoInstance: PinoLogger,
    options?: { noop?: boolean },
  ) {
    this.startTimeMs = Date.now();
    this.isNoop = options?.noop === true;
    this.fields = {
      event: eventName,
      timestamp: new Date(this.startTimeMs).toISOString(),
      ...getActiveOtelContext(),
    };
  }

  request(ctx: RequestContext): this {
    if (ctx.id !== undefined) this.fields.request_id = ctx.id;
    if (ctx.method !== undefined)
      this.fields['http.request.method'] = ctx.method;
    if (ctx.path !== undefined) {
      this.fields['url.path'] = ctx.path;
      // Same value for every ticket, so events can be grouped by endpoint.
      this.fields['http.route'] = ctx.path.replace(UUID_IN_PATH, ':id');
    }
    if (ctx.userAgent !== undefined) {
      this.fields['user_agent.original'] = ctx.userAgent;
    }
    if (ctx.ip !== undefined) this.fields['client.address'] = ctx.ip;
    return this;
  }

  user(ctx: UserContext): this {
    const existing =
      typeof this.fields.user === 'object' && this.fields.user !== null
        ? (this.fields.user as Record<string, unknown>)
        : {};
    const { accountAgeDays, ...rest } = ctx;
    this.fields.user = {
      ...existing,
      ...rest,
      ...(accountAgeDays !== undefined
        ? { account_age_days: accountAgeDays }
        : {}),
    };
    return this;
  }

  business(domain: string, data: Record<string, unknown>): this {
    const existing =
      typeof this.fields[domain] === 'object' && this.fields[domain] !== null
        ? (this.fields[domain] as Record<string, unknown>)
        : {};
    this.fields[domain] = { ...existing, ...data };
    return this;
  }

  /** Adds to numeric fields, for work that happens several times per event. */
  increment(domain: string, deltas: Record<string, number>): this {
    const existing = (this.fields[domain] ?? {}) as Record<string, unknown>;
    const totals = Object.fromEntries(
      Object.entries(deltas).map(([key, delta]) => {
        const current = existing[key];
        const total = (typeof current === 'number' ? current : 0) + delta;
        return [key, Math.round(total * 10) / 10];
      }),
    );
    return this.business(domain, totals);
  }

  /** Id of the request this event belongs to, to pass on to background work. */
  requestId(): string | undefined {
    const id = this.fields.request_id;
    return typeof id === 'string' ? id : undefined;
  }

  flags(featureFlags: Record<string, boolean | string | number>): this {
    const existing =
      typeof this.fields.feature_flags === 'object' &&
      this.fields.feature_flags !== null
        ? (this.fields.feature_flags as Record<string, unknown>)
        : {};
    this.fields.feature_flags = { ...existing, ...featureFlags };
    return this;
  }

  set(key: string, value: unknown): this {
    this.fields[key] = value;
    return this;
  }

  merge(fields: Record<string, unknown>): this {
    Object.assign(this.fields, fields);
    return this;
  }

  status(statusCode: number): this {
    this.fields.status_code = statusCode;
    this.fields['http.response.status_code'] = statusCode;
    if (this.fields.outcome === undefined) {
      this.fields.outcome = statusCode < 400 ? 'success' : 'error';
    }
    return this;
  }

  outcome(value: EventOutcome): this {
    this.fields.outcome = value;
    return this;
  }

  /** The client went away before the response was sent. */
  aborted(): this {
    this.fields.outcome = 'aborted';
    this.fields.status_code = CLIENT_CLOSED_REQUEST;
    this.fields['http.response.status_code'] = CLIENT_CLOSED_REQUEST;
    return this;
  }

  error(err: unknown): this {
    const payload: StructuredErrorLog = toLogPayload(err);
    this.fields.error = payload;
    this.fields.outcome = 'error';
    if (this.fields.status_code === undefined) {
      const statusCode = httpStatusOf(err);
      this.fields.status_code = statusCode;
      this.fields['http.response.status_code'] = statusCode;
    }
    return this;
  }

  build(): Record<string, unknown> {
    return {
      ...this.fields,
      duration_ms: Date.now() - this.startTimeMs,
    };
  }

  emit(level?: LogLevel): void {
    if (this.emitted || this.isNoop) return;
    this.emitted = true;

    const payload = this.build();
    this.pinoInstance[level ?? levelFor(payload)](payload);
  }
}

export class OtelHelper {
  spanContext() {
    return trace.getActiveSpan()?.spanContext();
  }

  traceId(): string | undefined {
    return this.spanContext()?.traceId;
  }

  spanId(): string | undefined {
    return this.spanContext()?.spanId;
  }

  contextFields() {
    return getActiveOtelContext();
  }
}

export class LoggerFacade {
  configure(config: LoggerConfig): this {
    singletonConfig = { ...singletonConfig, ...config };
    singletonPino = createPinoInstance(singletonConfig);
    return this;
  }

  instance(): PinoLogger {
    return singletonPino;
  }

  wide(eventName: string): WideEventBuilder {
    return new WideEventBuilder(eventName, singletonPino);
  }

  current(): WideEventBuilder {
    return (
      wideEventStorage.getStore() ??
      new WideEventBuilder('noop', singletonPino, { noop: true })
    );
  }

  info(event: string, data?: Record<string, unknown>): void {
    singletonPino.info({ event, ...data });
  }

  error(event: string, err: unknown, data?: Record<string, unknown>): void {
    singletonPino.error({
      event,
      ...data,
      error: toLogPayload(err),
    });
  }

  otel(): OtelHelper {
    return new OtelHelper();
  }

  runWithEvent<T>(event: WideEventBuilder, fn: () => T): T {
    return wideEventStorage.run(event, fn);
  }

  middleware(options?: {
    eventName?: string;
    requestIdHeader?: string;
  }): (
    req: MiddlewareRequest,
    res: MiddlewareResponse,
    next: MiddlewareNext,
  ) => void {
    const eventName = options?.eventName ?? 'http.request';
    const requestIdHeader = (
      options?.requestIdHeader ?? 'x-request-id'
    ).toLowerCase();

    return (req, res, next) => {
      const suppliedId = getHeaderValue(req.headers, requestIdHeader);
      const requestId =
        suppliedId && SAFE_REQUEST_ID.test(suppliedId)
          ? suppliedId
          : randomUUID();

      res.setHeader('x-request-id', requestId);

      const wideEvent = this.wide(eventName).request({
        id: requestId,
        method: req.method,
        path: req.path ?? req.originalUrl ?? req.url,
        userAgent: getHeaderValue(req.headers, 'user-agent'),
        ip: req.ip,
      });

      // 'close' always follows 'finish'; on its own it means the client left.
      // emit() only works once, so the later call is a no-op.
      res.on('finish', () => wideEvent.status(res.statusCode).emit());
      res.on('close', () => wideEvent.aborted().emit());

      wideEventStorage.run(wideEvent, () => {
        next();
      });
    };
  }
}

export function logger(): LoggerFacade {
  return new LoggerFacade();
}
