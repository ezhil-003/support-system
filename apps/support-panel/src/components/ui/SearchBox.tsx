import { useEffect, useEffectEvent, useState } from 'react';
import { Icon } from './Icon';
import { Input } from './Input';

const PAUSE_MS = 300;

/**
 * Debounced search. `value` is the committed (URL) value; typing stays local
 * until the pause, then `onCommit` fires once.
 */
export function SearchBox({
  value,
  onCommit,
  label,
  placeholder,
}: {
  value: string;
  onCommit: (value: string) => void;
  label: string;
  placeholder?: string;
}) {
  const [text, setText] = useState(value);
  const [lastValue, setLastValue] = useState(value);
  const [committed, setCommitted] = useState(value);

  // Clear filters or the back button changed the URL: follow it. Our own commit
  // coming back is ignored, so it can't eat a space typed in the meantime.
  if (value !== lastValue) {
    setLastValue(value);
    if (value !== committed) {
      setCommitted(value);
      setText(value);
    }
  }

  const commit = useEffectEvent((next: string) => {
    if (next === value) return;
    setCommitted(next);
    onCommit(next);
  });

  useEffect(() => {
    const timer = window.setTimeout(() => commit(text.trim()), PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [text]);

  return (
    <div className="relative">
      <label htmlFor="ticket-search" className="sr-only">
        {label}
      </label>
      <Icon
        name="search"
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-soft"
      />
      <Input
        id="ticket-search"
        type="search"
        value={text}
        maxLength={100}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        className="pl-10"
      />
    </div>
  );
}
