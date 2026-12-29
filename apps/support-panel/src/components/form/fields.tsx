import type {
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes,
} from 'react';
import { errorText } from '@/lib/forms';
import { Field } from '@/components/ui/Field';
import { FileInput } from '@/components/ui/FileInput';
import { Input, Textarea } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Select } from '@/components/ui/Select';
import { useFieldContext } from './context';

interface BaseProps {
  label: string;
  hint?: ReactNode;
  required?: boolean;
}

type Passthrough<T> = Omit<
  T,
  'value' | 'onChange' | 'onBlur' | 'id' | 'name' | 'children' | 'defaultValue'
>;

export function TextField({
  label,
  hint,
  required,
  ...rest
}: BaseProps & Passthrough<InputHTMLAttributes<HTMLInputElement>>) {
  const field = useFieldContext<string>();
  return (
    <Field
      label={label}
      hint={hint}
      required={required}
      error={errorText(field.state.meta.errors)}
    >
      {(control) => (
        <Input
          {...rest}
          {...control}
          name={field.name}
          value={field.state.value}
          onBlur={field.handleBlur}
          onChange={(e) => field.handleChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function PasswordField({
  label,
  hint,
  required,
  ...rest
}: BaseProps &
  Passthrough<Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>>) {
  const field = useFieldContext<string>();
  return (
    <Field
      label={label}
      hint={hint}
      required={required}
      error={errorText(field.state.meta.errors)}
    >
      {(control) => (
        <PasswordInput
          {...rest}
          {...control}
          name={field.name}
          value={field.state.value}
          onBlur={field.handleBlur}
          onChange={(e) => field.handleChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function TextareaField({
  label,
  hint,
  required,
  ...rest
}: BaseProps & Passthrough<TextareaHTMLAttributes<HTMLTextAreaElement>>) {
  const field = useFieldContext<string>();
  return (
    <Field
      label={label}
      hint={hint}
      required={required}
      error={errorText(field.state.meta.errors)}
    >
      {(control) => (
        <Textarea
          {...rest}
          {...control}
          name={field.name}
          value={field.state.value}
          onBlur={field.handleBlur}
          onChange={(e) => field.handleChange(e.target.value)}
        />
      )}
    </Field>
  );
}

export function SelectField({
  label,
  hint,
  options,
}: BaseProps & { options: ReadonlyArray<{ value: string; label: string }> }) {
  const field = useFieldContext<string>();
  return (
    <Field label={label} hint={hint} error={errorText(field.state.meta.errors)}>
      {(control) => (
        <Select
          {...control}
          name={field.name}
          value={field.state.value}
          onBlur={field.handleBlur}
          onChange={(e) => field.handleChange(e.target.value)}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

export function FileField({ label, hint }: BaseProps) {
  const field = useFieldContext<File | null>();
  return (
    <Field label={label} hint={hint} error={errorText(field.state.meta.errors)}>
      {(control) => (
        <FileInput
          id={control.id}
          describedBy={control['aria-describedby']}
          value={field.state.value}
          onChange={field.handleChange}
        />
      )}
    </Field>
  );
}
