import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/env', () => ({ env: { VITE_API_URL: 'http://api.test/' } }));

let token: string | null = null;
vi.mock('@/features/auth/storage', () => ({ getToken: () => token }));

const { api, readProgress, setUnauthorizedHandler } = await import('./client');
const { ApiError } = await import('./errors');

function json(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/** ky calls `fetch(request)`, so assertions read the Request object. */
function sentRequest(
  mock: { mock: { calls: unknown[][] } },
  index = 0,
): Request {
  return mock.mock.calls[index]?.[0] as Request;
}

describe('api client (ky)', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    token = null;
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    setUnauthorizedHandler(null);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('requests under /api and drops empty or undefined query values', async () => {
    fetchMock.mockResolvedValue(json(200, { success: true, data: [] }));
    await api('/tickets', { query: { page: 2, q: '', status: undefined } });
    expect(sentRequest(fetchMock).url).toBe(
      'http://api.test/api/tickets?page=2',
    );
  });

  it('sends the Bearer token and unwraps data + meta', async () => {
    token = 'abc';
    fetchMock.mockResolvedValue(
      json(200, {
        success: true,
        data: [1],
        meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
      }),
    );
    const result = await api<number[]>('/tickets');
    expect(result.data).toEqual([1]);
    expect(result.meta?.total).toBe(1);
    expect(sentRequest(fetchMock).headers.get('authorization')).toBe(
      'Bearer abc',
    );
  });

  it('sends no Authorization header without a token', async () => {
    fetchMock.mockResolvedValue(json(200, { success: true, data: {} }));
    await api('/health');
    expect(sentRequest(fetchMock).headers.get('authorization')).toBeNull();
  });

  it('sends JSON bodies with a JSON content type', async () => {
    let sentBody = '';
    fetchMock.mockImplementation(async (input) => {
      sentBody = await (input as Request).text();
      return json(200, { success: true, data: {} });
    });
    await api('/auth/login', { method: 'POST', body: { email: 'a@b.co' } });
    expect(sentRequest(fetchMock).headers.get('content-type')).toContain(
      'application/json',
    );
    expect(sentBody).toBe('{"email":"a@b.co"}');
  });

  it('sends an Idempotency-Key only when given one', async () => {
    fetchMock.mockImplementation(async () =>
      json(200, { success: true, data: {} }),
    );
    await api('/tickets', { method: 'POST', body: {}, idempotencyKey: 'k1' });
    await api('/tickets', { method: 'POST', body: {} });
    const sent = [0, 1].map((i) =>
      sentRequest(fetchMock, i).headers.get('idempotency-key'),
    );
    expect(sent).toEqual(['k1', null]);
  });

  it('leaves FormData to the browser (multipart boundary)', async () => {
    fetchMock.mockResolvedValue(json(201, { success: true, data: {} }));
    const form = new FormData();
    form.append('subject', 'x');
    await api('/tickets', { method: 'POST', formData: form });
    expect(sentRequest(fetchMock).headers.get('content-type')).toContain(
      'multipart/form-data',
    );
  });

  it('turns an error envelope into ApiError with details', async () => {
    fetchMock.mockResolvedValue(
      json(400, {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'bad',
          details: [{ path: 'email', message: 'x' }],
        },
      }),
    );
    await expect(
      api('/auth/register', { method: 'POST', body: {} }),
    ).rejects.toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      details: [{ path: 'email', message: 'x' }],
    });
  });

  it('reads Retry-After on a 429', async () => {
    fetchMock.mockResolvedValue(
      json(
        429,
        {
          success: false,
          error: { code: 'RATE_LIMITED', message: 'slow down' },
        },
        { 'retry-after': '12' },
      ),
    );
    await expect(api('/tickets')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
      retryAfterSeconds: 12,
    });
  });

  it('maps a non-JSON error body to UNKNOWN', async () => {
    fetchMock.mockResolvedValue(
      new Response('<html>502</html>', { status: 502 }),
    );
    await expect(api('/tickets')).rejects.toMatchObject({
      code: 'UNKNOWN',
      status: 502,
    });
  });

  it('maps fetch failure to NETWORK_ERROR', async () => {
    fetchMock.mockRejectedValue(new TypeError('failed'));
    await expect(api('/tickets')).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      status: 0,
    });
  });

  it('does not retry (Query owns retry policy)', async () => {
    fetchMock.mockResolvedValue(
      json(500, {
        success: false,
        error: { code: 'INTERNAL_ERROR', message: 'x' },
      }),
    );
    await expect(api('/tickets')).rejects.toBeInstanceOf(ApiError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('calls the unauthorized handler on 401, except for login', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    const unauthorized = () =>
      json(401, {
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'no' },
      });

    fetchMock.mockResolvedValueOnce(unauthorized());
    await expect(api('/tickets')).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(unauthorized());
    await expect(
      api('/auth/login', { method: 'POST', body: {} }),
    ).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('returns undefined data for 204', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    const result = await api<void>('/tickets/1', { method: 'DELETE' });
    expect(result.data).toBeUndefined();
  });
});

describe('readProgress', () => {
  const stream = (chunks: string[]) =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(new TextEncoder().encode(chunk));
        }
        controller.close();
      },
    });

  it('reports stages and returns the result, however it is split', async () => {
    const stages: string[] = [];
    const result = await readProgress<{ answer: string }>(
      stream([
        'event: stage\ndata: {"stage":"search',
        'ing"}\n\nevent: result\ndata: {"answer":"ok"}\n\n',
      ]),
      (stage) => stages.push(stage),
    );
    expect(stages).toEqual(['searching']);
    expect(result).toEqual({ answer: 'ok' });
  });

  it('turns an error event, or a cut connection, into an ApiError', async () => {
    await expect(
      readProgress(
        stream([
          'event: error\ndata: {"code":"RATE_LIMITED","message":"Slow down","retryAfterSeconds":5}\n\n',
        ]),
      ),
    ).rejects.toMatchObject({ status: 429, retryAfterSeconds: 5 });
    await expect(
      readProgress(stream(['event: stage\ndata: {"stage":"writing"}\n\n'])),
    ).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });
});
