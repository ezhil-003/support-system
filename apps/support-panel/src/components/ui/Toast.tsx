import { useSelector } from '@tanstack/react-store';
import { cn } from '@/lib/cn';
import { IconButton } from './Button';
import { Icon } from './Icon';
import { toastStore, type ToastTone } from './toast-store';

const TONE_CLASS: Record<ToastTone, string> = {
  success: 'bg-mint',
  error: 'bg-rose',
  info: 'bg-sheet',
};

/** Mount once at the root; push toasts with `toast.success(...)` from `toast-store`. */
export function Toaster() {
  const items = useSelector(toastStore, (state) => state.items);

  return (
    <div className="pointer-events-none fixed top-4 right-4 left-4 z-[60] flex flex-col items-end gap-2 sm:left-auto sm:w-96">
      {items.map((item) => (
        <div
          key={item.id}
          role={item.tone === 'error' ? 'alert' : 'status'}
          className={cn(
            'pointer-events-auto flex w-full items-start gap-2 border-2 border-ink py-2 pr-1 pl-3 text-sm shadow-hard',
            TONE_CLASS[item.tone],
          )}
        >
          <p className="min-w-0 flex-1 py-1.5 break-words">{item.message}</p>
          <IconButton
            label="Dismiss"
            onClick={() => toastStore.actions.dismiss(item.id)}
          >
            <Icon name="close" size={16} />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
