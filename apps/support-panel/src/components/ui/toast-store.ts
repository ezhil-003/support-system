import { createStore } from '@tanstack/react-store';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

const MAX_VISIBLE = 4;

export const toastStore = createStore<
  { items: ToastItem[] },
  {
    dismiss: (id: number) => void;
    success: (message: string) => void;
    error: (message: string) => void;
    info: (message: string) => void;
  }
>({ items: [] }, ({ setState }) => {
  let nextId = 1;

  const dismiss = (id: number) =>
    setState((state) => ({ items: state.items.filter((i) => i.id !== id) }));

  const push = (tone: ToastTone, message: string) => {
    const id = nextId++;
    setState((state) => ({
      items: [...state.items.slice(-(MAX_VISIBLE - 1)), { id, tone, message }],
    }));
    // Errors stay longer so they can be read (docs/07 §6).
    setTimeout(() => dismiss(id), tone === 'error' ? 8000 : 5000);
  };

  return {
    dismiss,
    success: (message) => push('success', message),
    error: (message) => push('error', message),
    info: (message) => push('info', message),
  };
});

/** Callable from anywhere (components, mutation callbacks, the API client). */
export const toast = {
  success: toastStore.actions.success,
  error: toastStore.actions.error,
  info: toastStore.actions.info,
};
