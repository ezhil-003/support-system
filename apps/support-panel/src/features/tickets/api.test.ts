import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/env', () => ({ env: { VITE_API_URL: 'http://api.test/' } }));
vi.mock('@/features/auth/storage', () => ({ getToken: () => 'jwt-token' }));

const putBlobMock = vi.fn();
vi.mock('@vercel/blob/client', () => ({
  put: (...args: unknown[]) => putBlobMock(...args),
}));

const { createTicket } = await import('./api');
const { ApiError } = await import('@/lib/api/errors');

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function sentRequest(
  mock: { mock: { calls: unknown[][] } },
  index = 0,
): Request {
  const req = mock.mock.calls[index]?.[0];
  if (!(req instanceof Request)) {
    throw new Error(`Expected Request at call ${index}`);
  }
  return req;
}

describe('tickets API: Vercel Blob attachment pipeline', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    putBlobMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('posts JSON directly when creating a ticket without an attachment', async () => {
    let sentBody = '';
    fetchMock.mockImplementationOnce(async (input) => {
      sentBody = await (input as Request).text();
      return json(201, {
        success: true,
        data: { ticket: { id: 'tkt-1', subject: 'Login issue' } },
      });
    });

    const ticket = await createTicket(
      {
        subject: 'Login issue',
        description: 'Cannot sign in from my laptop.',
        category: 'account',
        priority: 'medium',
        attachment: null,
      },
      { key: 'key-1' },
    );

    expect(ticket.id).toBe('tkt-1');
    expect(putBlobMock).not.toHaveBeenCalled();
    expect(JSON.parse(sentBody)).toEqual({
      subject: 'Login issue',
      description: 'Cannot sign in from my laptop.',
      category: 'account',
      priority: 'medium',
    });
  });

  it('mints an upload token, uploads directly to Vercel Blob, then creates the ticket with the blob reference', async () => {
    const file = new File(['receipt data'], 'receipt.txt', {
      type: 'text/plain',
    });

    fetchMock
      .mockResolvedValueOnce(
        json(200, {
          success: true,
          data: {
            clientToken: 'vercel_blob_client_token',
            pathname: 'tickets/user-1/uuid-1.txt',
            access: 'private',
            contentType: 'text/plain',
            maxBytes: 5242880,
            expiresAt: '2026-12-30T00:05:00.000Z',
          },
        }),
      )
      .mockImplementationOnce(async (input) => {
        const req = input as Request;
        const body = JSON.parse(await req.text());
        expect(body).toEqual({
          subject: 'Duplicate billing',
          description: 'Charged twice on March statement.',
          category: 'billing',
          priority: 'high',
          attachment: {
            pathname: 'tickets/user-1/uuid-1.txt',
            originalName: 'receipt.txt',
          },
        });
        return json(201, {
          success: true,
          data: { ticket: { id: 'tkt-2', subject: 'Duplicate billing' } },
        });
      });

    putBlobMock.mockResolvedValueOnce({
      pathname: 'tickets/user-1/uuid-1.txt',
      url: 'https://store.private.blob.vercel-storage.com/tickets/user-1/uuid-1.txt',
      contentType: 'text/plain',
    });

    const ticket = await createTicket(
      {
        subject: 'Duplicate billing',
        description: 'Charged twice on March statement.',
        category: 'billing',
        priority: 'high',
        attachment: file,
      },
      { key: 'key-1' },
    );

    expect(ticket.id).toBe('tkt-2');
    expect(putBlobMock).toHaveBeenCalledWith(
      'tickets/user-1/uuid-1.txt',
      file,
      {
        access: 'private',
        token: 'vercel_blob_client_token',
        contentType: 'text/plain',
      },
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sentRequest(fetchMock, 0).url).toBe(
      'http://api.test/api/tickets/attachments/upload-token',
    );
    expect(sentRequest(fetchMock, 1).url).toBe('http://api.test/api/tickets');
  });

  it('surfaces a clean ApiError if the direct Vercel Blob upload fails', async () => {
    const file = new File(['hello'], 'note.txt', { type: 'text/plain' });

    fetchMock.mockResolvedValueOnce(
      json(200, {
        success: true,
        data: {
          clientToken: 'tok',
          pathname: 'tickets/user-1/uuid-2.txt',
          access: 'private',
          contentType: 'text/plain',
          maxBytes: 5242880,
          expiresAt: '2026-12-30T00:05:00.000Z',
        },
      }),
    );
    putBlobMock.mockRejectedValueOnce(new Error('Blob network error'));

    const err = await createTicket(
      {
        subject: 'Upload test',
        description: 'Testing failure handling when blob storage fails.',
        category: 'general',
        priority: 'low',
        attachment: file,
      },
      { key: 'key-1' },
    ).catch((cause: unknown) => cause);

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 502,
      code: 'EXTERNAL_SERVICE_ERROR',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
