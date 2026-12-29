import { describe, expect, it } from 'vitest';
import {
  USER_ROLES,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  registerRequestSchema,
  loginRequestSchema,
  publicUserSchema,
  jsonRequestHeadersSchema,
  authenticatedHeadersSchema,
  paginationQuerySchema,
  createAttachmentUploadTokenRequestSchema,
  createTicketRequestSchema,
} from './index.js';

describe('@support-system/contracts', () => {
  it('exports canonical enum tuples', () => {
    expect(USER_ROLES).toEqual(['customer', 'agent']);
    expect(TICKET_CATEGORIES).toEqual([
      'technical',
      'billing',
      'account',
      'general',
    ]);
    expect(TICKET_PRIORITIES).toEqual(['low', 'medium', 'high', 'urgent']);
    expect(TICKET_STATUSES).toEqual(['new', 'open', 'in_progress', 'resolved']);
  });

  it('normalizes email and rejects unknown keys like role on registration', () => {
    const ok = registerRequestSchema.safeParse({
      name: '  Chris Customer  ',
      email: '  CHRIS@Example.com ',
      password: 'Password1',
      confirmPassword: 'Password1',
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.name).toBe('Chris Customer');
      expect(ok.data.email).toBe('chris@example.com');
    }

    const withRole = registerRequestSchema.safeParse({
      name: 'Evil User',
      email: 'evil@example.com',
      password: 'Password1',
      confirmPassword: 'Password1',
      role: 'agent',
    });
    expect(withRole.success).toBe(false);

    const mismatch = registerRequestSchema.safeParse({
      name: 'Chris Customer',
      email: 'chris@example.com',
      password: 'Password1',
      confirmPassword: 'Password2',
    });
    expect(mismatch.success).toBe(false);
    if (!mismatch.success) {
      expect(mismatch.error.issues[0]?.path).toEqual(['confirmPassword']);
    }
  });

  it('rejects passwordHash in strict publicUserSchema responses', () => {
    const leaked = publicUserSchema.safeParse({
      id: '550e8400-e29b-41d4-a716-446655440000',
      name: 'Chris',
      email: 'chris@example.com',
      role: 'customer',
      createdAt: new Date().toISOString(),
      passwordHash: '$2a$12$secret',
    });
    expect(leaked.success).toBe(false);
  });

  it('validates login, pagination query, and request headers', () => {
    expect(
      loginRequestSchema.safeParse({
        email: 'USER@Example.com',
        password: 'Password1',
      }).success,
    ).toBe(true);

    const query = paginationQuerySchema.parse({ page: '2', limit: '25' });
    expect(query).toEqual({ page: 2, limit: 25 });

    expect(
      jsonRequestHeadersSchema.safeParse({
        'content-type': 'application/json; charset=utf-8',
        'idempotency-key': 'req-12345',
      }).success,
    ).toBe(true);

    expect(
      jsonRequestHeadersSchema.safeParse({
        'content-type': 'text/plain',
      }).success,
    ).toBe(false);

    expect(
      authenticatedHeadersSchema.safeParse({
        authorization: 'Bearer aaa.bbb.ccc',
      }).success,
    ).toBe(true);

    expect(
      authenticatedHeadersSchema.safeParse({
        authorization: 'Basic abc',
      }).success,
    ).toBe(false);
  });

  it('validates attachment upload-token requests and optional blob attachment refs on ticket create', () => {
    expect(
      createAttachmentUploadTokenRequestSchema.safeParse({
        filename: 'receipt.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
      }).success,
    ).toBe(true);

    expect(
      createAttachmentUploadTokenRequestSchema.safeParse({
        filename: 'receipt.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 0,
      }).success,
    ).toBe(false);

    const withBlob = createTicketRequestSchema.safeParse({
      subject: 'Cannot download invoice',
      description: 'Clicking the invoice button returns an empty page.',
      attachment: {
        pathname: 'tickets/user-1/file.pdf',
        originalName: 'invoice.pdf',
      },
    });
    expect(withBlob.success).toBe(true);

    const withExtraBlobField = createTicketRequestSchema.safeParse({
      subject: 'Cannot download invoice',
      description: 'Clicking the invoice button returns an empty page.',
      attachment: {
        pathname: 'tickets/user-1/file.pdf',
        originalName: 'invoice.pdf',
        sizeBytes: 999,
      },
    });
    expect(withExtraBlobField.success).toBe(false);
  });
});
