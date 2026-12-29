import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import {
  customerUpdateTicketSchema,
  type TicketDetailDto,
} from '@support-system/contracts';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { toast } from '@/components/ui/toast-store';
import {
  applyServerError,
  formValidation,
  useAppForm,
} from '@/components/form';
import { userMessage } from '@/lib/api/errors';
import { focusInvalidInActiveForm, schemaValidator } from '@/lib/forms';
import { useDeleteTicket, useUpdateTicket } from '../queries';

/** Edit and delete, offered only while the ticket is still `new` (server enforces it too). */
export function CustomerTicketActions({ ticket }: { ticket: TicketDetailDto }) {
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  return (
    <>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
          Edit ticket
        </Button>
        <Button size="sm" variant="secondary" onClick={() => setDeleting(true)}>
          Delete
        </Button>
      </div>
      <Dialog
        open={editing}
        onClose={() => setEditing(false)}
        title="Edit ticket"
      >
        <EditForm ticket={ticket} onClose={() => setEditing(false)} />
      </Dialog>
      <DeleteDialog
        ticketId={ticket.id}
        open={deleting}
        onClose={() => setDeleting(false)}
      />
    </>
  );
}

function EditForm({
  ticket,
  onClose,
}: {
  ticket: TicketDetailDto;
  onClose: () => void;
}) {
  const update = useUpdateTicket(ticket.id);
  const [formError, setFormError] = useState<string | null>(null);

  const form = useAppForm({
    defaultValues: { subject: ticket.subject, description: ticket.description },
    validationLogic: formValidation,
    validators: { onDynamic: schemaValidator(customerUpdateTicketSchema) },
    onSubmitInvalid: focusInvalidInActiveForm,
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      try {
        await update.mutateAsync(customerUpdateTicketSchema.parse(value));
        toast.success('Ticket updated');
        onClose();
      } catch (error) {
        setFormError(
          applyServerError(formApi, error, "We couldn't save your changes."),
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
      <form.AppField name="subject">
        {(field) => (
          <field.TextField label="Subject" required maxLength={200} />
        )}
      </form.AppField>
      <form.AppField name="description">
        {(field) => (
          <field.TextareaField
            label="Description"
            required
            rows={6}
            maxLength={5000}
          />
        )}
      </form.AppField>
      <div className="flex justify-end gap-3">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <form.AppForm>
          <form.SubmitButton>Save changes</form.SubmitButton>
        </form.AppForm>
      </div>
    </form>
  );
}

function DeleteDialog({
  ticketId,
  open,
  onClose,
}: {
  ticketId: string;
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const remove = useDeleteTicket(ticketId);

  function confirm() {
    remove.mutate(undefined, {
      onSuccess: async () => {
        toast.success('Ticket deleted');
        await navigate({ to: '/customer', search: {} });
      },
      onError: (error) => {
        toast.error(userMessage(error, "We couldn't delete that ticket."));
        onClose();
      },
    });
  }

  return (
    <Dialog open={open} onClose={onClose} title="Delete this ticket?">
      <p className="text-sm">
        This permanently removes the ticket and its attachment. It cannot be
        undone.
      </p>
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="ghost" onClick={onClose}>
          Keep ticket
        </Button>
        <Button variant="danger" loading={remove.isPending} onClick={confirm}>
          Delete ticket
        </Button>
      </div>
    </Dialog>
  );
}
