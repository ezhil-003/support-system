import { useState } from 'react';
import { loginRequestSchema } from '@support-system/contracts';
import { Alert } from '@/components/ui/Alert';
import {
  applyServerError,
  formValidation,
  useAppForm,
} from '@/components/form';
import { isApiError } from '@/lib/api/errors';
import { focusInvalidInActiveForm } from '@/lib/forms';
import { useLogin } from './hooks';

export function LoginForm({ redirect }: { redirect?: string }) {
  const login = useLogin(redirect);
  const [formError, setFormError] = useState<string | null>(null);

  const form = useAppForm({
    defaultValues: { email: '', password: '' },
    validationLogic: formValidation,
    validators: { onDynamic: loginRequestSchema },
    onSubmitInvalid: focusInvalidInActiveForm,
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      try {
        await login.mutateAsync(loginRequestSchema.parse(value));
      } catch (error) {
        setFormError(
          isApiError(error) && error.status === 401
            ? 'Invalid email or password.'
            : applyServerError(formApi, error),
        );
      }
    },
  });

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit();
      }}
      className="space-y-4"
    >
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <form.AppField name="email">
        {(field) => (
          <field.TextField
            label="Email"
            required
            type="email"
            autoComplete="email"
            inputMode="email"
          />
        )}
      </form.AppField>
      <form.AppField name="password">
        {(field) => (
          <field.PasswordField
            label="Password"
            required
            autoComplete="current-password"
          />
        )}
      </form.AppField>
      <form.AppForm>
        <form.SubmitButton className="w-full">Sign in</form.SubmitButton>
      </form.AppForm>
    </form>
  );
}
