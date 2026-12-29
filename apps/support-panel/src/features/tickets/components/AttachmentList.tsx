import type { TicketAttachmentDto } from '@support-system/contracts';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { toast } from '@/components/ui/toast-store';
import { userMessage } from '@/lib/api/errors';
import { formatBytes } from '@/lib/format';
import { useDownloadAttachment } from '../queries';

export function AttachmentList({
  ticketId,
  attachments,
}: {
  ticketId: string;
  attachments: TicketAttachmentDto[];
}) {
  const download = useDownloadAttachment(ticketId);

  function save(attachment: TicketAttachmentDto) {
    download.mutate(attachment, {
      onError: (error) =>
        toast.error(userMessage(error, "We couldn't download that file.")),
    });
  }

  if (attachments.length === 0) {
    return <p className="text-sm text-ink-soft">No attachments.</p>;
  }

  return (
    <ul className="divide-y divide-line">
      {attachments.map((a) => (
        <li key={a.id} className="flex items-center gap-3 py-2 text-sm">
          <Icon name="paperclip" className="shrink-0" />
          <span
            className="min-w-0 flex-1 truncate font-bold"
            title={a.originalName}
          >
            {a.originalName}
          </span>
          <span className="shrink-0 text-xs text-ink-soft">
            {formatBytes(a.sizeBytes)}
          </span>
          <Button
            size="sm"
            variant="secondary"
            loading={download.isPending && download.variables?.id === a.id}
            onClick={() => save(a)}
            aria-label={`Download ${a.originalName}`}
          >
            <Icon name="download" size={14} />
            Download
          </Button>
        </li>
      ))}
    </ul>
  );
}
