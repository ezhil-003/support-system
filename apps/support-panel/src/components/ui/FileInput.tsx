import { useRef, useState } from 'react';
import { ATTACHMENT_ACCEPT, ATTACHMENT_MAX_BYTES } from '@/lib/constants';
import { formatBytes } from '@/lib/format';
import { Button } from './Button';
import { Icon } from './Icon';

/** Picks one file, checks type and size against the server's limits first. */
export function FileInput({
  id,
  value,
  onChange,
  error,
  describedBy,
}: {
  id: string;
  value: File | null;
  onChange: (file: File | null) => void;
  error?: string;
  describedBy?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  function pick(file: File | undefined) {
    if (!file) return;
    if (!ATTACHMENT_ACCEPT.split(',').includes(file.type)) {
      setLocalError('Use a PNG, JPG, WebP, PDF or TXT file.');
      return;
    }
    if (file.size === 0) {
      setLocalError('That file is empty.');
      return;
    }
    if (file.size > ATTACHMENT_MAX_BYTES) {
      setLocalError('That file is over 5 MB.');
      return;
    }
    setLocalError(null);
    onChange(file);
  }

  function clear() {
    setLocalError(null);
    onChange(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  const shownError = localError ?? error;

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={ATTACHMENT_ACCEPT}
        aria-describedby={describedBy}
        aria-invalid={shownError ? true : undefined}
        tabIndex={-1}
        className="sr-only"
        onChange={(event) => pick(event.target.files?.[0])}
      />
      {value ? (
        <div className="flex items-center gap-3 border border-line-strong bg-sheet-muted px-3 py-2 text-sm">
          <Icon name="paperclip" className="shrink-0" />
          <span className="min-w-0 flex-1 truncate font-bold">
            {value.name}
          </span>
          <span className="shrink-0 text-xs text-ink-soft">
            {formatBytes(value.size)}
          </span>
          <Button size="sm" variant="ghost" onClick={clear}>
            Remove
          </Button>
        </div>
      ) : (
        <Button
          variant="secondary"
          size="sm"
          onClick={() => inputRef.current?.click()}
        >
          <Icon name="paperclip" size={14} />
          Choose a file
        </Button>
      )}
      {shownError ? (
        <p role="alert" className="text-xs font-bold text-danger">
          {shownError}
        </p>
      ) : null}
    </div>
  );
}
