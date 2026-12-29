import type { ReactNode } from 'react';
import { Button, type ButtonVariant } from '@/components/ui/Button';
import { useFormContext } from './context';

export function SubmitButton({
  children,
  variant = 'primary',
  className,
}: {
  children: ReactNode;
  variant?: ButtonVariant;
  className?: string;
}) {
  const form = useFormContext();
  return (
    <form.Subscribe selector={(state) => state.isSubmitting}>
      {(isSubmitting) => (
        <Button
          type="submit"
          variant={variant}
          loading={isSubmitting}
          className={className}
        >
          {children}
        </Button>
      )}
    </form.Subscribe>
  );
}
