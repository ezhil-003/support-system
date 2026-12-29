import { createFormHook, revalidateLogic } from '@tanstack/react-form';
import { fieldContext, formContext } from './context';
import {
  FileField,
  PasswordField,
  SelectField,
  TextareaField,
  TextField,
} from './fields';
import { SubmitButton } from './SubmitButton';

export const { useAppForm } = createFormHook({
  fieldContext,
  formContext,
  fieldComponents: {
    TextField,
    PasswordField,
    TextareaField,
    SelectField,
    FileField,
  },
  formComponents: { SubmitButton },
});

/**
 * docs/06 §7: no errors until the first submit, then re-validate on every
 * change. Pair with `validators: { onDynamic: schema }`.
 *
 * Not `mode: 'blur'`: a form-level schema validator writes its errors onto
 * every field, so leaving one input flags the untouched ones ("Password is
 * required" while still typing the email). Those errors also block submit,
 * because the library checks field errors before it re-runs the form validator.
 */
export const formValidation = revalidateLogic({
  mode: 'submit',
  modeAfterSubmission: 'change',
});

export { applyServerError } from './server-errors';
