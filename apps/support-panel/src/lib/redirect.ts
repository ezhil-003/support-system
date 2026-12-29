/**
 * Only same-origin absolute paths are allowed as a post-login target.
 * Rejects `//evil.com`, `/\evil.com`, `https://…` and anything not starting with `/`.
 */
export function safeRedirect(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (!value.startsWith('/') || value.startsWith('//')) return undefined;
  if (value.includes('\\')) return undefined;
  return value;
}
