import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '@/app.js';
import { createVercelHandler } from '@/vercel.js';

async function withServer(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
  fn: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as AddressInfo;
  try {
    await fn(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('vercel serverless handler', () => {
  it('runs cold-start init and delegates requests to Express', async () => {
    const init = vi.fn().mockResolvedValue(undefined);
    const handler = createVercelHandler({
      expressApp: createApp(),
      init,
    });

    await withServer(
      (req, res) => {
        void handler(req, res);
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/health`);
        expect(res.status).toBe(200);
        const body = (await res.json()) as { status: string };
        expect(body.status).toBe('OK');
        expect(init).toHaveBeenCalledTimes(1);
      },
    );
  });

  it('returns 503 with generic error envelope when initialization fails', async () => {
    const init = vi
      .fn()
      .mockRejectedValue(
        new Error('secret db url postgresql://user:pass@h/db'),
      );
    const handler = createVercelHandler({
      expressApp: createApp(),
      init,
    });

    await withServer(
      (req, res) => {
        void handler(req, res);
      },
      async (baseUrl) => {
        const res = await fetch(`${baseUrl}/api/health`);
        expect(res.status).toBe(503);
        const body = (await res.json()) as {
          success: boolean;
          error: { code: string; message: string };
        };
        expect(body).toEqual({
          success: false,
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'Service temporarily unavailable',
          },
        });
      },
    );
  });
});
