import { randomUUID } from 'node:crypto';
import express from 'express';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createTicketRequestSchema } from '@support-system/contracts';
import { createApp } from '@/app.js';
import errorHandler from '@/middlewares/errorHandler.js';
import { optionalTicketAttachment } from '@/middlewares/upload.js';
import { validate, validated } from '@/middlewares/validate.js';
import { startServer } from '@/server.js';
import {
  buildPaginationMeta,
  calculateOffset,
  escapeLikePattern,
} from '@/utils/pagination.js';
import {
  buildAttachmentPathname,
  InMemoryBlobStorage,
  isOwnedAttachmentPathname,
  isSafeStoredPathname,
  resetBlobStorage,
  sanitizeOriginalFilename,
  setBlobStorage,
  validateAttachmentType,
} from '@/utils/storage.js';

describe('tickets security, pagination, blob storage & upload unit tests', () => {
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

  it('sanitizes filenames, validates MIME+extension match, and enforces scoped blob pathnames', () => {
    expect(sanitizeOriginalFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeOriginalFilename('  my\u0000report\n.pdf  ')).toBe(
      'myreport.pdf',
    );
    expect(sanitizeOriginalFilename('   ')).toBe('attachment');

    expect(validateAttachmentType('image/png', 'shot.PNG')).toEqual({
      ok: true,
      extension: '.png',
      mimeType: 'image/png',
    });
    expect(
      validateAttachmentType('text/plain; charset=utf-8', 'notes.txt'),
    ).toEqual({
      ok: true,
      extension: '.txt',
      mimeType: 'text/plain',
    });
    expect(validateAttachmentType('application/pdf', 'invoice.pdf')).toEqual({
      ok: true,
      extension: '.pdf',
      mimeType: 'application/pdf',
    });
    expect(validateAttachmentType('application/x-msdownload', 'x.exe').ok).toBe(
      false,
    );
    // Extension mismatch against MIME is rejected
    expect(validateAttachmentType('image/png', 'disguised.pdf').ok).toBe(false);

    const customerA = randomUUID();
    const customerB = randomUUID();
    const ownedPath = buildAttachmentPathname(customerA, '.pdf');
    expect(isOwnedAttachmentPathname(customerA, ownedPath)).toBe(true);
    expect(isOwnedAttachmentPathname(customerB, ownedPath)).toBe(false);
    expect(
      isOwnedAttachmentPathname(customerA, `tickets/${customerA}/../evil.pdf`),
    ).toBe(false);
    expect(
      isOwnedAttachmentPathname(customerA, `tickets/${customerA}/custom.exe`),
    ).toBe(false);

    expect(isSafeStoredPathname(ownedPath)).toBe(true);
    expect(isSafeStoredPathname('../outside.txt')).toBe(false);
    expect(isSafeStoredPathname('/leading/slash.txt')).toBe(false);
    expect(isSafeStoredPathname('https://evil.example/file.txt')).toBe(false);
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
      { method: 'POST', path: '/api/tickets/attachments/upload-token' },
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

  describe('in-memory multipart attachment parsing without disk writes', () => {
    const memoryStorage = new InMemoryBlobStorage('private');

    beforeEach(() => {
      memoryStorage.clear();
      setBlobStorage(memoryStorage);
    });

    afterAll(() => {
      resetBlobStorage();
    });

    it('accepts valid multipart uploads in memory and rejects invalid types, empty files, extra files, and invalid bodies without storing blobs', async () => {
      const uploadApp = express();
      uploadApp.post(
        '/upload',
        optionalTicketAttachment,
        validate({ body: createTicketRequestSchema }),
        async (req, res) => {
          const body = validated(req, createTicketRequestSchema);
          let storedPathname: string | null = null;
          if (req.uploadedAttachment) {
            const pathname = buildAttachmentPathname(
              '00000000-0000-0000-0000-000000000001',
              '.txt',
            );
            const stored = await memoryStorage.put({
              pathname,
              body: req.uploadedAttachment.buffer,
              contentType: req.uploadedAttachment.mimeType,
            });
            storedPathname = stored.pathname;
          }
          res.status(201).json({
            success: true,
            data: {
              storedPathname,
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
        // 1. Disallowed type -> 400 and 0 blobs stored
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
        expect(memoryStorage.listPathnames()).toHaveLength(0);

        // 2. Empty file -> 400 and 0 blobs stored
        const emptyFileForm = new FormData();
        emptyFileForm.append('subject', 'Valid ticket subject');
        emptyFileForm.append(
          'description',
          'This is a valid description with enough characters.',
        );
        emptyFileForm.append(
          'attachment',
          new Blob([], { type: 'text/plain' }),
          'empty.txt',
        );
        const emptyRes = await fetch(
          `http://127.0.0.1:${running.port}/upload`,
          { method: 'POST', body: emptyFileForm },
        );
        expect(emptyRes.status).toBe(400);
        expect(memoryStorage.listPathnames()).toHaveLength(0);

        // 3. Valid attachment + invalid body -> 400 and 0 blobs stored (never uploaded!)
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
        expect(memoryStorage.listPathnames()).toHaveLength(0);

        // 4. Valid attachment + valid body -> 201 and scoped UUID pathname in blob storage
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
          data: { storedPathname: string; subject: string };
        };
        expect(okBody.data.storedPathname).toMatch(
          /^tickets\/00000000-0000-0000-0000-000000000001\/[0-9a-f-]{36}\.txt$/,
        );
        expect(memoryStorage.listPathnames()).toContain(
          okBody.data.storedPathname,
        );
      } finally {
        await running.shutdown('test', 0);
      }
    });
  });
});
