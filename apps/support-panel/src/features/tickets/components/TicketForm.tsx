import { useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  createTicketRequestSchema,
  type TicketCategory,
  type TicketPriority,
} from '@support-system/contracts';
import { z } from 'zod';
import { Alert } from '@/components/ui/Alert';
import { Button, buttonClass } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { toast } from '@/components/ui/toast-store';
import {
  applyServerError,
  formValidation,
  useAppForm,
} from '@/components/form';
import { formatAiErrorMessage, useClassifyTicket } from '@/features/ai/queries';
import { CATEGORY_LABEL, PRIORITY_LABEL } from '@/lib/constants';
import { focusInvalidInActiveForm, schemaValidator } from '@/lib/forms';
import { useCreateTicket } from '../queries';
import { HelpSuggestions } from './HelpSuggestions';

const MAX_DESCRIPTION = 5000;

/** The contract schema plus the selected File, uploaded directly to Vercel Blob before submit. */
const ticketFormSchema = createTicketRequestSchema.extend({
  attachment: z.instanceof(File).nullable(),
});

const CATEGORY_OPTIONS = TICKET_CATEGORIES.map((value) => ({
  value,
  label: CATEGORY_LABEL[value],
}));
const PRIORITY_OPTIONS = TICKET_PRIORITIES.map((value) => ({
  value,
  label: PRIORITY_LABEL[value],
}));

export function TicketForm() {
  const navigate = useNavigate();
  const create = useCreateTicket();
  const suggest = useClassifyTicket();
  const [formError, setFormError] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const form = useAppForm({
    defaultValues: {
      subject: '',
      description: '',
      category: 'general' as TicketCategory,
      priority: 'medium' as TicketPriority,
      attachment: null as File | null,
    },
    validationLogic: formValidation,
    validators: { onDynamic: schemaValidator(ticketFormSchema) },
    onSubmitInvalid: focusInvalidInActiveForm,
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      try {
        const { attachment, ...fields } = ticketFormSchema.parse(value);
        const ticket = await create.mutateAsync({ ...fields, attachment });
        toast.success('Ticket created');
        await navigate({
          to: '/customer/tickets/$ticketId',
          params: { ticketId: ticket.id },
        });
      } catch (error) {
        setFormError(
          applyServerError(
            formApi,
            error,
            "We couldn't create your ticket. Please try again.",
          ),
        );
      }
    },
  });

  return (
    <Card className="p-4 sm:p-6">
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
        className="space-y-5"
      >
        {formError ? <Alert tone="error">{formError}</Alert> : null}

        <form.AppField name="subject">
          {(field) => (
            <field.TextField label="Subject" required maxLength={200} />
          )}
        </form.AppField>

        <form.Subscribe selector={(state) => state.values.subject}>
          {(subject) => <HelpSuggestions subject={subject} />}
        </form.Subscribe>

        <form.Subscribe selector={(state) => state.values.description.length}>
          {(length) => (
            <form.AppField name="description">
              {(field) => (
                <field.TextareaField
                  label="Description"
                  required
                  rows={7}
                  maxLength={MAX_DESCRIPTION}
                  hint={`${length}/${MAX_DESCRIPTION} characters. Tell us what happened and what you expected.`}
                />
              )}
            </form.AppField>
          )}
        </form.Subscribe>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-ink-soft">
              Optional: let AI suggest a category and priority from your text.
            </span>
            <form.Subscribe
              selector={(state) => ({
                subject: state.values.subject.trim(),
                description: state.values.description.trim(),
              })}
            >
              {({ subject, description }) => (
                <Button
                  variant="secondary"
                  size="sm"
                  loading={suggest.isPending}
                  disabled={subject.length < 3 || description.length < 10}
                  onClick={() => {
                    setAiError(null);
                    void suggest
                      .mutateAsync({ subject, description })
                      .then((suggestion) => {
                        form.setFieldValue('category', suggestion.category);
                        form.setFieldValue('priority', suggestion.priority);
                        toast.success(
                          `Suggested ${CATEGORY_LABEL[suggestion.category]} · ${PRIORITY_LABEL[suggestion.priority]}`,
                        );
                      })
                      .catch((error: unknown) => {
                        setAiError(formatAiErrorMessage(error));
                      });
                  }}
                >
                  <Icon name="sparkle" size={14} />
                  Suggest category &amp; priority
                </Button>
              )}
            </form.Subscribe>
          </div>

          {aiError ? <Alert tone="error">{aiError}</Alert> : null}

          <div className="grid gap-5 sm:grid-cols-2">
            <form.AppField name="category">
              {(field) => (
                <field.SelectField
                  label="Category"
                  options={CATEGORY_OPTIONS}
                />
              )}
            </form.AppField>
            <form.AppField name="priority">
              {(field) => (
                <field.SelectField
                  label="Priority"
                  options={PRIORITY_OPTIONS}
                />
              )}
            </form.AppField>
          </div>
        </div>

        <form.AppField name="attachment">
          {(field) => (
            <field.FileField
              label="Attachment (optional)"
              hint="PNG, JPG, WebP, PDF or TXT, up to 5 MB."
            />
          )}
        </form.AppField>

        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-5">
          <form.AppForm>
            <form.SubmitButton>Create ticket</form.SubmitButton>
          </form.AppForm>
          <Link to="/customer" className={buttonClass('ghost')}>
            Cancel
          </Link>
        </div>
      </form>
    </Card>
  );
}
