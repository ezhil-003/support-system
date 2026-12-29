import { useState } from 'react';
import { createMessageRequestSchema } from '@support-system/contracts';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { toast } from '@/components/ui/toast-store';
import {
  applyServerError,
  formValidation,
  useAppForm,
} from '@/components/form';
import {
  formatAiErrorMessage,
  useGenerateResponse,
} from '@/features/ai/queries';
import { useSendMessage } from '@/features/tickets/queries';
import { cn } from '@/lib/cn';
import { focusInvalidInActiveForm } from '@/lib/forms';

type Mode = 'reply' | 'note';
type DraftTone = 'friendly' | 'formal';

const COPY: Record<
  Mode,
  { label: string; submit: string; done: string; hint: string }
> = {
  reply: {
    label: 'Reply to customer',
    submit: 'Send reply',
    done: 'Reply sent',
    hint: 'The customer sees this message.',
  },
  note: {
    label: 'Internal note',
    submit: 'Add note',
    done: 'Note added',
    hint: 'Only agents can see internal notes.',
  },
};

const messageSchema = createMessageRequestSchema.shape.message;

export function ReplyComposer({ ticketId }: { ticketId: string }) {
  const send = useSendMessage(ticketId);
  const generateDraft = useGenerateResponse();
  const [mode, setMode] = useState<Mode>('reply');
  const [tone, setTone] = useState<DraftTone>('friendly');
  const [aiDraftInserted, setAiDraftInserted] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [replaced, setReplaced] = useState('');
  /** What the draft was built from, so the agent can judge it. */
  const [basis, setBasis] = useState('');
  const [reviewNotes, setReviewNotes] = useState<string[]>([]);
  const copy = COPY[mode];

  // One form, two drafts: switching tabs keeps what was typed in each.
  const form = useAppForm({
    defaultValues: { reply: '', note: '' },
    validationLogic: formValidation,
    onSubmitInvalid: focusInvalidInActiveForm,
    onSubmit: async ({ value, formApi }) => {
      try {
        await send.mutateAsync({
          message: messageSchema.parse(value[mode]),
          isInternal: mode === 'note',
          aiAssisted: mode === 'reply' ? aiDraftInserted : false,
        });
        formApi.resetField(mode);
        if (mode === 'reply') {
          setAiDraftInserted(false);
          setReplaced('');
          setAiError(null);
        }
        toast.success(copy.done);
      } catch (error) {
        const formLevel = applyServerError(
          formApi,
          error,
          "We couldn't send that. Check your connection and try again.",
        );
        if (formLevel) toast.error(formLevel);
      }
    },
  });

  async function handleDraftWithAi() {
    setAiError(null);
    try {
      const result = await generateDraft.mutateAsync({ ticketId, tone });
      // Read it now: the agent may have typed while the draft was written.
      setReplaced(form.getFieldValue('reply').trim());
      form.setFieldValue('reply', result.draft);
      setAiDraftInserted(true);
      setReviewNotes(result.reviewNotes ?? []);
      setBasis(
        [
          ...(result.guidance ?? []).map((guide) => guide.title),
          ...(result.similarTickets ?? []).map(
            (ticket) => `earlier ticket "${ticket.subject}"`,
          ),
        ].join(', '),
      );
      toast.success('AI draft ready. Review and edit it before sending.');
    } catch (error) {
      setAiError(formatAiErrorMessage(error));
    }
  }

  return (
    <Card className="p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Message type" className="flex gap-1">
          {(Object.keys(COPY) as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={cn(
                'inline-flex min-h-11 items-center gap-1.5 border-2 px-3 text-sm font-bold sm:min-h-9',
                mode === m
                  ? 'border-ink bg-accent'
                  : 'border-transparent hover:border-ink hover:bg-sheet-muted',
              )}
            >
              {m === 'note' ? <Icon name="lock" size={14} /> : null}
              {m === 'reply' ? 'Reply' : 'Internal note'}
            </button>
          ))}
        </div>

        {mode === 'reply' ? (
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="ai-draft-tone" className="sr-only">
              Draft tone
            </label>
            <select
              id="ai-draft-tone"
              value={tone}
              onChange={(event) => setTone(event.target.value as DraftTone)}
              disabled={generateDraft.isPending}
              className="h-9 border-2 border-line-strong bg-sheet px-2 text-xs font-bold focus:border-ink focus:outline-none"
            >
              <option value="friendly">Friendly tone</option>
              <option value="formal">Formal tone</option>
            </select>
            <Button
              variant="secondary"
              size="sm"
              loading={generateDraft.isPending}
              onClick={() => void handleDraftWithAi()}
            >
              <Icon name="sparkle" size={14} />
              Draft reply with AI
            </Button>
          </div>
        ) : null}
      </div>

      {mode === 'reply' && generateDraft.isPending ? (
        <p role="status" className="mb-3 text-xs text-ink-soft">
          {generateDraft.stageLabel ?? 'Starting…'}
        </p>
      ) : null}

      {mode === 'reply' && aiError ? (
        <div className="mb-3">
          <Alert tone="error">{aiError}</Alert>
        </div>
      ) : null}

      {mode === 'reply' && aiDraftInserted ? (
        <div className="mb-3">
          <Alert
            tone="info"
            action={
              replaced ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    form.setFieldValue('reply', replaced);
                    setAiDraftInserted(false);
                    setReplaced('');
                  }}
                >
                  Bring back my text
                </Button>
              ) : undefined
            }
          >
            AI suggestion. Review and edit it before sending: nothing is sent
            until you press Send reply.
            {basis ? ` Based on: ${basis}.` : null}
          </Alert>
          {reviewNotes.length > 0 ? (
            <div className="mt-3">
              <Alert tone="error">{reviewNotes.join(' ')}</Alert>
            </div>
          ) : null}
        </div>
      ) : null}

      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
        className="space-y-3"
      >
        <form.AppField
          key={mode}
          name={mode}
          validators={{ onDynamic: messageSchema }}
        >
          {(field) => (
            <field.TextareaField
              label={copy.label}
              hint={copy.hint}
              rows={5}
              maxLength={5000}
              className={mode === 'note' ? 'bg-accent-soft' : undefined}
            />
          )}
        </form.AppField>
        <div className="flex justify-end">
          <form.AppForm>
            <form.SubmitButton>{copy.submit}</form.SubmitButton>
          </form.AppForm>
        </div>
      </form>
    </Card>
  );
}
