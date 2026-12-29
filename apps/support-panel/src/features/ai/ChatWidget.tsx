import { Activity, Suspense, lazy, useRef, useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Spinner } from '@/components/ui/Spinner';

const loadPanel = () => import('./ChatPanel');
const ChatPanel = lazy(loadPanel);

/** The round button on every customer page. The panel behind it loads on demand. */
export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [used, setUsed] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);

  return (
    <div className="fixed right-4 bottom-4 z-50 sm:right-6 sm:bottom-6">
      {used ? (
        <Activity mode={open ? 'visible' : 'hidden'}>
          <Suspense
            fallback={
              <div
                role="status"
                className="flex size-14 items-center justify-center rounded-full border-2 border-ink bg-sheet"
              >
                <Spinner size={18} />
                <span className="sr-only">Opening help chat</span>
              </div>
            }
          >
            <ChatPanel
              onClose={() => {
                setOpen(false);
                requestAnimationFrame(() => buttonRef.current?.focus());
              }}
            />
          </Suspense>
        </Activity>
      ) : null}
      <button
        ref={buttonRef}
        type="button"
        hidden={open}
        aria-label="Open help chat"
        onPointerEnter={() => void loadPanel()}
        onFocus={() => void loadPanel()}
        onClick={() => {
          setUsed(true);
          setOpen(true);
        }}
        className="inline-flex size-14 items-center justify-center rounded-full border-2 border-ink bg-accent text-ink shadow-hard press [&[hidden]]:hidden"
      >
        <Icon name="chat" size={22} />
      </button>
    </div>
  );
}
