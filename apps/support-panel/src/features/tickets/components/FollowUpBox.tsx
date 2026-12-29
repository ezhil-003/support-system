import { createMessageRequestSchema } from '@support-system/contracts';
import { toast } from '@/components/ui/toast-store';
import {
  applyServerError,
  formValidation,
  useAppForm,
} from '@/components/form';
import { focusInvalidInActiveForm } from '@/lib/forms';
import { useSendMessage } from '../queries';

/** Customer follow-up: public messages only. */
export function FollowUpBox({ ticketId }: { ticketId: string }) {
  const send = useSendMessage(ticketId);

  const form = useAppForm({
    defaultValues: { message: '' },
    validationLogic: formValidation,
    validators: {
      onDynamic: createMessageRequestSchema.pick({ message: true }),
    },
    onSubmitInvalid: focusInvalidInActiveForm,
    onSubmit: async ({ value, formApi }) => {
      try {
        const { message } = createMessageRequestSchema
          .pick({ message: true })
          .parse(value);
        await send.mutateAsync({ message });
        formApi.reset();
        toast.success('Message sent');
      } catch (error) {
        const formLevel = applyServerError(
          formApi,
          error,
          "We couldn't send your message. Check your connection and try again.",
        );
        if (formLevel) toast.error(formLevel);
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
      className="space-y-3"
    >
      <form.AppField name="message">
        {(field) => (
          <field.TextareaField
            label="Write a follow-up"
            rows={4}
            maxLength={5000}
          />
        )}
      </form.AppField>
      <div className="flex justify-end">
        <form.AppForm>
          <form.SubmitButton>Send message</form.SubmitButton>
        </form.AppForm>
      </div>
    </form>
  );
}
