import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import type {
  ChatHistoryEntry,
  ChatSourceDto,
} from '@support-system/contracts';
import { Alert } from '@/components/ui/Alert';
import { Button, IconButton, buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Spinner } from '@/components/ui/Spinner';
import { cn } from '@/lib/cn';
import { formatAiErrorMessage, useAiChat } from './queries';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  answered?: boolean;
  sources?: ChatSourceDto[];
}

const STARTER_PROMPTS = [
  'How can I reset my password?',
  'How can I request a refund?',
  'How can I update my account details?',
  'How can I contact customer support?',
] as const;

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const chatMutation = useAiChat();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [turns, open, chatMutation.isPending]);

  async function submitQuestion(
    rawQuestion: string,
    options?: { retry?: boolean },
  ) {
    const question = rawQuestion.trim();
    if (!question || chatMutation.isPending) return;

    const isRetry = options?.retry === true;
    const baseTurns =
      isRetry && turns.at(-1)?.role === 'user' ? turns.slice(0, -1) : turns;
    const history: ChatHistoryEntry[] = baseTurns.slice(-10).map((t) => ({
      role: t.role,
      content: t.content,
    }));

    if (!isRetry) {
      const userTurn: ChatTurn = {
        id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        role: 'user',
        content: question,
      };
      setTurns((prev) => [...prev, userTurn]);
      setDraft('');
    }

    setErrorMessage(null);
    setLastFailedPrompt(null);

    try {
      const response = await chatMutation.mutateAsync({
        message: question,
        history,
      });

      setTurns((prev) => [
        ...prev,
        {
          id: `assistant-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          role: 'assistant',
          content: response.answer,
          answered: response.answered,
          sources: response.sources,
        },
      ]);
    } catch (error) {
      setErrorMessage(formatAiErrorMessage(error));
      setLastFailedPrompt(question);
    }
  }

  return (
    <div className="fixed right-4 bottom-4 z-50 sm:right-6 sm:bottom-6">
      {open ? (
        <section
          aria-label="Help assistant"
          className="fixed inset-0 z-50 flex flex-col border-2 border-ink bg-sheet shadow-hard sm:static sm:h-[32rem] sm:w-96"
        >
          <header className="flex items-center justify-between border-b-2 border-ink bg-accent px-4 py-3">
            <div className="flex items-center gap-2">
              <Icon name="chat" size={18} />
              <h2 className="text-sm font-bold">Help assistant</h2>
            </div>
            <IconButton
              label="Close help chat"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <Icon name="close" size={16} />
            </IconButton>
          </header>

          <div
            role="log"
            aria-live="polite"
            className="flex-1 space-y-3 overflow-y-auto bg-paper p-4"
          >
            {turns.length === 0 ? (
              <div className="space-y-3">
                <p className="text-xs text-ink-soft">
                  Ask a question about passwords, refunds, account settings, or
                  how to reach support.
                </p>
                <div className="flex flex-wrap gap-2">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={chatMutation.isPending}
                      onClick={() => void submitQuestion(prompt)}
                      className="border-2 border-ink bg-sheet px-2.5 py-1.5 text-left text-xs font-bold hover:bg-accent-soft disabled:opacity-60"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {turns.map((turn) => (
              <div
                key={turn.id}
                className={cn(
                  'flex flex-col gap-1.5',
                  turn.role === 'user' ? 'items-end' : 'items-start',
                )}
              >
                <div
                  className={cn(
                    'max-w-[85%] border-2 border-ink px-3 py-2 text-xs whitespace-pre-wrap break-words',
                    turn.role === 'user' ? 'bg-accent' : 'bg-sheet',
                  )}
                >
                  {turn.content}
                </div>

                {turn.role === 'assistant' &&
                turn.sources &&
                turn.sources.length > 0 ? (
                  <div className="flex max-w-[90%] flex-wrap items-center gap-1">
                    <span className="text-[11px] font-bold text-ink-faint">
                      Sources:
                    </span>
                    {turn.sources.map((src) => (
                      <span
                        key={src.id}
                        className="border border-line-strong bg-sheet-muted px-1.5 py-0.5 text-[11px] text-ink-soft"
                      >
                        {src.title}
                      </span>
                    ))}
                  </div>
                ) : null}

                {turn.role === 'assistant' && turn.answered === false ? (
                  <Link
                    to="/customer/tickets/new"
                    onClick={() => setOpen(false)}
                    className={buttonClass('secondary', 'sm')}
                  >
                    <Icon name="plus" size={14} />
                    Create a ticket
                  </Link>
                ) : null}
              </div>
            ))}

            {chatMutation.isPending ? (
              <div className="inline-flex items-center gap-2 border-2 border-ink bg-sheet px-3 py-2 text-xs text-ink-soft">
                <Spinner size={12} />
                Checking help articles…
              </div>
            ) : null}

            {errorMessage ? (
              <Alert tone="error">
                <div className="space-y-2">
                  <p className="text-xs">{errorMessage}</p>
                  {lastFailedPrompt ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        void submitQuestion(lastFailedPrompt, { retry: true })
                      }
                    >
                      Retry
                    </Button>
                  ) : null}
                </div>
              </Alert>
            ) : null}

            <div ref={logEndRef} />
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submitQuestion(draft);
            }}
            className="border-t-2 border-ink bg-sheet p-3"
          >
            <label htmlFor="help-chat-input" className="sr-only">
              Ask a help question
            </label>
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                id="help-chat-input"
                rows={2}
                maxLength={1000}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void submitQuestion(draft);
                  }
                }}
                placeholder="Ask a question…"
                className="flex-1 resize-none border-2 border-line-strong bg-sheet px-2.5 py-1.5 text-xs focus:border-ink focus:outline-none"
              />
              <Button
                type="submit"
                size="sm"
                loading={chatMutation.isPending}
                disabled={draft.trim().length === 0}
                aria-label="Send message"
              >
                <Icon name="send" size={14} />
              </Button>
            </div>
            <p className="mt-2 text-[11px] text-ink-faint">
              AI answers are based on our help articles.
            </p>
          </form>
        </section>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          aria-label="Open help chat"
          onClick={() => setOpen(true)}
          className="inline-flex size-14 items-center justify-center rounded-full border-2 border-ink bg-accent text-ink shadow-hard press"
        >
          <Icon name="chat" size={22} />
        </button>
      )}
    </div>
  );
}
