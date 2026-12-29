import type { AnyFormApi } from '@tanstack/react-form';
import { fieldErrors, isApiError, userMessage } from '@/lib/api/errors';
import { focusInvalidInActiveForm } from '@/lib/forms';

/**
 * Puts server `details[]` on the matching fields (they clear themselves when
 * the field changes, like any submit error). Returns the message to show in a
 * form-level alert when nothing could be attached to a field.
 */
export function applyServerError(
  form: AnyFormApi,
  error: unknown,
  fallback?: string,
): string | null {
  const fields = fieldErrors(error);
  if (isApiError(error) && error.code === 'CONFLICT' && !fields.email) {
    fields.email = userMessage(error);
  }

  let attached = false;
  for (const [name, message] of Object.entries(fields)) {
    if (!(name in (form.state.values as Record<string, unknown>))) continue;
    form.setFieldMeta(name, (prev) => ({
      ...prev,
      errorMap: { ...prev.errorMap, onSubmit: message },
    }));
    attached = true;
  }

  if (attached) {
    focusInvalidInActiveForm();
    return null;
  }
  return userMessage(error, fallback);
}
