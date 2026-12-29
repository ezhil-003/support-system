import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTicketRequestSchema } from '@support-system/contracts';
import { createApp } from '@/app.js';
import config from '@/config/environment.js';
import errorHandler from '@/middlewares/errorHandler.js';
import { optionalTicketAttachment } from '@/middlewares/upload.js';
import { getValidatedBody, validate } from '@/middlewares/validate.js';
import { startServer } from '@/server.js';
import {
  buildPaginationMeta,
  calculateOffset,
  escapeLikePattern,
} from '@/utils/pagination.js';
import {
  resolveSafeUploadPath,
  sanitizeOriginalFilename,
  validateAttachmentType,
} from '@/utils/storage.js';

describe('tickets security, pagination, storage & upload unit tests', () => {
  it('computes pagination offsets, totals, and escapes LIKE wildcards', () => {
    expect(calculateOffset(1, 10)).toBe(0);
    expect(calculateOffset(3, 25)).toBe(50);
    expect(buildPaginationMeta(1, 10, 0)).toEqual({
      page: 1,
      limit: 10,
      total: 0,
      totalPages: 1,
    });
    expect(buildPaginationMeta(2, 10, 42)).toEqual({
      page: 2,
      limit: 10,
      total: 42,
      totalPages: 5,
    });
    expect(escapeLikePattern('100%_off\\deal')).toBe('100\\%\\_off\\\\deal');
  });

  it('sanitizes filenames, validates MIME+extension match, and blocks traversal', () => {
    expect(sanitizeOriginalFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeOriginalFilename('  my\u0000report\n.pdf  ')).toBe(
      'myreport.pdf',
    );
    expect(sanitizeOriginalFilename('   ')).toBe('attachment');

    expect(validateAttachmentType('image/png', 'shot.PNG')).toEqual({
      ok: true,
      extension: '.png',
    });
    expect(validateAttachmentType('application/pdf', 'invoice.pdf')).toEqual({
      ok: true,
      extension: '.pdf',
    });
    expect(validateAttachmentType('application/x-msdownload', 'x.exe').ok).toBe(
      false,
    );
    // Extension mismatch against MIME is rejected
    expect(validateAttachmentType('image/png', 'disguised.pdf').ok).toBe(false);

    expect(() => resolveSafeUploadPath('../outside.txt')).toThrow();
  });

  describe('unauthenticated access across all protected routes', () => {
    const sampleId = randomUUID();
    const protectedEndpoints: ReadonlyArray<{
      method: string;
      path: string;
    }> = [
      { method: 'GET', path: '/api/auth/profile' },
      { method: 'POST', path: '/api/auth/logout' },
      { method: 'POST', path: '/api/auth/logout-all' },
      { method: 'GET', path: '/api/tickets' },
      { method: 'POST', path: '/api/tickets' },
      { method: 'GET', path: '/api/tickets/stats' },
      { method: 'GET', path: `/api/tickets/${sampleId}` },
      { method: 'PUT', path: `/api/tickets/${sampleId}` },
      { method: 'DELETE', path: `/api/tickets/${sampleId}` },
      { method: 'POST', path: `/api/tickets/${sampleId}/messages` },
      {
        method: 'GET',
        path: `/api/tickets/${sampleId}/attachments/${randomUUID()}`,
      },
      { method: 'GET', path: '/api/agents' },
      { method: 'POST', path: '/api/ai/classify-ticket' },
      { method: 'POST', path: '/api/ai/generate-response' },
      { method: 'POST', path: '/api/ai/chat' },
    ];

    it('rejects every protected endpoint with 401 when token is missing or malformed', async () => {
      const app = createApp({
        port: 0,
        host: '127.0.0.1',
        rateLimit: { globalMax: 1000, authMax: 1000 },
      });
      const running = await startServer({
        expressApp: app,
        port: 0,
        host: '127.0.0.1',
        databaseUrl: undefined,
        registerProcessHandlers: false,
        exitOnShutdown: false,
      });

      try {
        for (const ep of protectedEndpoints) {
          const noAuth = await fetch(
            `http://127.0.0.1:${running.port}${ep.path}`,
            { method: ep.method },
          );
          expect(noAuth.status, `${ep.method} ${ep.path} without auth`).toBe(
            401,
          );
          const noAuthBody = (await noAuth.json()) as {
            success: boolean;
            error: { code: string };
          };
          expect(noAuthBody.success).toBe(false);
          expect(noAuthBody.error.code).toBe('UNAUTHORIZED');

          const badAuth = await fetch(
            `http://127.0.0.1:${running.port}${ep.path}`,
            {
              method: ep.method,
              headers: { authorization: 'Bearer not-a-valid-jwt' },
            },
          );
          expect(badAuth.status, `${ep.method} ${ep.path} malformed auth`).toBe(
            401,
          );
        }
      } finally {
        await running.shutdown('test', 0);
      }
    });
  });

  describe('multipart attachment upload & orphan cleanup', () => {
    let tempUploadDir: string;
    const originalUploadDir = config.upload.dir;

    beforeAll(() => {
      tempUploadDir = mkdtempSync(join(tmpdir(), 'support-uploads-test-'));
      (config.upload as { dir: string }).dir = tempUploadDir;
    });

    afterAll(() => {
      (config.upload as { dir: string }).dir = originalUploadDir;
      rmSync(tempUploadDir, { recursive: true, force: true });
    });

    it('accepts valid upload, rejects disallowed types, and cleans up files on body validation failure', async () => {
      const uploadApp = express();
      uploadApp.post(
        '/upload',
        optionalTicketAttachment,
        validate({ body: createTicketRequestSchema }),
        (req, res) => {
          const body = getValidatedBody<{ subject: string }>(req);
          res.status(201).json({
            success: true,
            data: {
              storedName: req.file?.filename ?? null,
              subject: body.subject,
            },
          });
        },
      );
      uploadApp.use(errorHandler);

      const running = await startServer({
        expressApp: uploadApp,
        port: 0,
        host: '127.0.0.1',
        databaseUrl: undefined,
        registerProcessHandlers: false,
        exitOnShutdown: false,
      });

      try {
        // 1. Disallowed type -> 400 and 0 files on disk
        const badTypeForm = new FormData();
        badTypeForm.append('subject', 'Valid ticket subject');
        badTypeForm.append(
          'description',
          'This is a valid description with enough characters.',
        );
        badTypeForm.append(
          'attachment',
          new Blob(['binary'], { type: 'application/octet-stream' }),
          'script.sh',
        );
        const badTypeRes = await fetch(
          `http://127.0.0.1:${running.port}/upload`,
          { method: 'POST', body: badTypeForm },
        );
        expect(badTypeRes.status).toBe(400);
        expect(readdirSync(tempUploadDir)).toHaveLength(0);

        // 2. Valid attachment + invalid body -> 400 and uploaded file cleaned up!
        const badBodyForm = new FormData();
        badBodyForm.append('subject', 'x');
        badBodyForm.append('description', 'short');
        badBodyForm.append(
          'attachment',
          new Blob(['hello log'], { type: 'text/plain' }),
          'debug.txt',
        );
        const badBodyRes = await fetch(
          `http://127.0.0.1:${running.port}/upload`,
          { method: 'POST', body: badBodyForm },
        );
        expect(badBodyRes.status).toBe(400);
        // Allow async best-effort unlink to complete
        await new Promise((r) => setTimeout(r, 50));
        expect(readdirSync(tempUploadDir)).toHaveLength(0);

        // 3. Valid attachment + valid body -> 201 and random UUID filename
        const okForm = new FormData();
        okForm.append('subject', 'Billing receipt attached');
        okForm.append(
          'description',
          'Attached is the receipt showing the duplicate March charge.',
        );
        okForm.append('category', 'billing');
        okForm.append('priority', 'high');
        okForm.append(
          'attachment',
          new Blob(['receipt contents'], { type: 'text/plain' }),
          'receipt.txt',
        );
        const okRes = await fetch(`http://127.0.0.1:${running.port}/upload`, {
          method: 'POST',
          body: okForm,
        });
        expect(okRes.status).toBe(201);
        const okBody = (await okRes.json()) as {
          data: { storedName: string; subject: string };
        };
        expect(okBody.data.storedName).toMatch(/^[0-9a-f-]{36}\.txt$/);
        expect(readdirSync(tempUploadDir)).toContain(okBody.data.storedName);
      } finally {
        await running.shutdown('test', 0);
      }
    });
  });
});
