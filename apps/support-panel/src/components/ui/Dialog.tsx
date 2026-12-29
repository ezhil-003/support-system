import { useEffect, useRef, type ReactNode } from 'react';
import { IconButton } from './Button';
import { Icon } from './Icon';

/**
 * Native <dialog>: focus trap, Esc to close and focus return come from the
 * platform. We only sync it with React state.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      aria-label={title}
      className="m-auto w-[calc(100%-2rem)] max-w-lg border-2 border-ink bg-sheet p-0 text-ink shadow-hard-lg backdrop:bg-ink/50"
    >
      {open ? (
        <div>
          <div className="flex items-center justify-between gap-3 border-b-2 border-ink px-4 py-3">
            <h2 className="text-base font-bold">{title}</h2>
            <IconButton label="Close dialog" onClick={onClose}>
              <Icon name="close" />
            </IconButton>
          </div>
          <div className="p-4">{children}</div>
        </div>
      ) : null}
    </dialog>
  );
}
