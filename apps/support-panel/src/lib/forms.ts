import type { z } from 'zod';

/** Moves focus to the first field marked invalid once React has re-rendered. */
export function focusFirstInvalid(
  form: HTMLFormElement | null | undefined,
): void {
  requestAnimationFrame(() => {
    form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  });
}

/**
 * The submit button has focus when client validation fails, so its form is the
 * one to scan. After a server error the button was disabled while pending and
 * focus fell back to <body>, so then use the form that has an invalid field.
 */
export function focusInvalidInActiveForm(): void {
  const active = document.activeElement?.closest('form');
  if (active) {
    focusFirstInvalid(active);
    return;
  }
  requestAnimationFrame(() => {
    const invalid = document.querySelector<HTMLElement>(
      'form [aria-invalid="true"]',
    );
    invalid?.focus();
  });
}

/** TanStack Form errors are Standard Schema issues or plain strings. */
export function errorText(errors: ReadonlyArray<unknown>): string | undefined {
  for (const error of errors) {
    if (typeof error === 'string' && error) return error;
    if (typeof error === 'object' && error !== null && 'message' in error) {
      const message = (error as { message?: unknown }).message;
      if (typeof message === 'string' && message) return message;
    }
  }
  return undefined;
}

/**
 * Form-level validator from any Zod schema. Used where the contract schema's
 * input type (optional or defaulted keys) differs from the form's value type,
 * which TanStack Form's direct Standard Schema support requires to match.
 */
export function schemaValidator(schema: z.ZodType) {
  return ({ value }: { value: unknown }) => {
    const result = schema.safeParse(value);
    if (result.success) return undefined;

    const fields: Record<string, string> = {};
    let form: string | undefined;
    for (const issue of result.error.issues) {
      const key = issue.path.join('.');
      if (!key) form ??= issue.message;
      else if (!(key in fields)) fields[key] = issue.message;
    }
    return { form, fields };
  };
}
