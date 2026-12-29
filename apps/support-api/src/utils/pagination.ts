import type { PaginationMeta } from '@support-system/contracts';

export function calculateOffset(page: number, limit: number): number {
  return (Math.max(1, page) - 1) * limit;
}

export function buildPaginationMeta(
  page: number,
  limit: number,
  total: number,
): PaginationMeta {
  return {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

export function escapeLikePattern(raw: string): string {
  return raw
    .replaceAll('\\', '\\\\')
    .replaceAll('%', '\\%')
    .replaceAll('_', '\\_');
}
