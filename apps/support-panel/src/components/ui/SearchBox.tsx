import { useEffect, useState } from 'react';
import { useDebouncedValue } from '@/lib/hooks';
import { Icon } from './Icon';
import { Input } from './Input';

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
  const debounced = useDebouncedValue(text, 300).trim();

  // External change (Clear filters, back button) resets the box.
  useEffect(() => setText(value), [value]);

  useEffect(() => {
    if (debounced !== value.trim()) onCommit(debounced);
    // onCommit identity changes every render; only the debounced text matters.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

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
