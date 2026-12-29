import {
  Result,
  TaggedError,
  Ok,
  Err,
  matchError,
  matchErrorPartial,
} from 'better-result';

const ok = Result.ok;
const err = Result.err;
import {
  AppErrors,
  ConflictError,
  DatabaseError,
  ExternalServiceError,
  ForbiddenError,
  InternalError,
  NotFoundError,
  RateLimitedError,
  UnauthorizedError,
  ValidationError,
  httpStatusOf,
  isAppError,
  toLogPayload,
  type AppError,
  type ErrorCode,
  type StructuredErrorLog,
} from './errors.js';

export type AppResult<T, E extends AppError = AppError> = Result<T, E>;

export class ResultChain<T, E> {
  constructor(private readonly inner: Result<T, E>) {}

  map<U>(fn: (value: T) => U): ResultChain<U, E> {
    return new ResultChain(this.inner.map(fn));
  }

  mapError<F>(fn: (error: E) => F): ResultChain<T, F> {
    return new ResultChain(this.inner.mapError(fn));
  }

  andThen<U, F>(fn: (value: T) => Result<U, F>): ResultChain<U, E | F> {
    return new ResultChain(this.inner.andThen(fn));
  }

  tap(fn: (value: T) => void): this {
    if (this.inner.isOk()) {
      fn(this.inner.value);
    }
    return this;
  }

  tapError(fn: (error: E) => void): this {
    if (this.inner.isErr()) {
      fn(this.inner.error);
    }
    return this;
  }

  match<U>(handlers: { ok: (value: T) => U; err: (error: E) => U }): U {
    return this.inner.match(handlers);
  }

  unwrapOr(fallback: T): T {
    return this.inner.isOk() ? this.inner.value : fallback;
  }

  isOk(): boolean {
    return this.inner.isOk();
  }

  isErr(): boolean {
    return this.inner.isErr();
  }

  toLogPayload(): StructuredErrorLog | undefined {
    return this.inner.isErr() ? toLogPayload(this.inner.error) : undefined;
  }

  httpStatus(): number {
    return this.inner.isErr() ? httpStatusOf(this.inner.error) : 200;
  }

  toResponse():
    | { status: number; body: { success: true; data: T } }
    | {
        status: number;
        body: {
          success: false;
          error: { code: ErrorCode; message: string };
        };
      } {
    if (this.inner.isOk()) {
      return {
        status: 200,
        body: { success: true, data: this.inner.value },
      };
    }
    const payload = toLogPayload(this.inner.error);
    return {
      status: payload.http_status,
      body: {
        success: false,
        error: { code: payload.code, message: payload.message },
      },
    };
  }

  unwrapResult(): Result<T, E> {
    return this.inner;
  }
}

export class ResultBuilder {
  ok<T>(value: T): ResultChain<T, never> {
    return new ResultChain(ok(value));
  }

  err<E>(error: E): ResultChain<never, E> {
    return new ResultChain(err(error));
  }

  from<T, E>(value: Result<T, E>): ResultChain<T, E> {
    return new ResultChain(value);
  }

  try<T, E = InternalError>(
    fn: () => T,
    mapError: (cause: unknown) => E = (cause) =>
      AppErrors.internal(
        cause instanceof Error ? cause.message : 'Operation failed',
        cause,
      ) as E,
  ): ResultChain<T, E> {
    try {
      return new ResultChain(ok(fn()));
    } catch (cause) {
      return new ResultChain(err(mapError(cause)));
    }
  }

  async tryAsync<T, E = InternalError>(
    fn: () => Promise<T>,
    mapError: (cause: unknown) => E = (cause) =>
      AppErrors.internal(
        cause instanceof Error ? cause.message : 'Async operation failed',
        cause,
      ) as E,
  ): Promise<ResultChain<T, E>> {
    try {
      return new ResultChain(ok(await fn()));
    } catch (cause) {
      return new ResultChain(err(mapError(cause)));
    }
  }

  errors() {
    return AppErrors;
  }

  inspect<T, E>(value: Result<T, E>) {
    return {
      isOk: () => value.isOk(),
      isErr: () => value.isErr(),
      httpStatus: () => (value.isErr() ? httpStatusOf(value.error) : 200),
      toLogPayload: () =>
        value.isErr() ? toLogPayload(value.error) : undefined,
    };
  }
}

export function result(): ResultBuilder {
  return new ResultBuilder();
}

export {
  Result,
  Ok,
  Err,
  TaggedError,
  matchError,
  matchErrorPartial,
  ok,
  err,
  AppErrors,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  RateLimitedError,
  DatabaseError,
  ExternalServiceError,
  InternalError,
  isAppError,
  httpStatusOf,
  toLogPayload,
  type AppError,
  type ErrorCode,
  type StructuredErrorLog,
};
