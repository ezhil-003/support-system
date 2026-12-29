import { useState } from 'react';
import { registerRequestSchema } from '@support-system/contracts';
import { Alert } from '@/components/ui/Alert';
import {
  applyServerError,
  formValidation,
  useAppForm,
} from '@/components/form';
import { focusInvalidInActiveForm } from '@/lib/forms';
import { useRegister } from './hooks';

export function RegisterForm() {
  const register = useRegister();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useAppForm({
    defaultValues: { name: '', email: '', password: '', confirmPassword: '' },
    validationLogic: formValidation,
    validators: { onDynamic: registerRequestSchema },
    onSubmitInvalid: focusInvalidInActiveForm,
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      try {
        await register.mutateAsync(registerRequestSchema.parse(value));
      } catch (error) {
        setFormError(applyServerError(formApi, error));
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
      <form.AppField name="name">
        {(field) => (
          <field.TextField label="Full name" required autoComplete="name" />
        )}
      </form.AppField>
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
            autoComplete="new-password"
            hint="8+ characters, with a letter and a number."
          />
        )}
      </form.AppField>
      <form.Subscribe
        selector={(state) =>
          state.values.confirmPassword.length > 0 &&
          state.values.confirmPassword === state.values.password
        }
      >
        {(matches) => (
          <form.AppField name="confirmPassword">
            {(field) => (
              <field.PasswordField
                label="Confirm password"
                required
                autoComplete="new-password"
                hint={matches ? 'Passwords match.' : undefined}
              />
            )}
          </form.AppField>
        )}
      </form.Subscribe>
      <form.AppForm>
        <form.SubmitButton className="w-full">Create account</form.SubmitButton>
      </form.AppForm>
    </form>
  );
}
