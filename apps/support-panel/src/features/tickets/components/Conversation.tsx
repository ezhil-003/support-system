import type {
  MessageDto,
  TicketDetailDto,
  UserRole,
} from '@support-system/contracts';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Icon } from '@/components/ui/Icon';
import { cn } from '@/lib/cn';
import { formatDateTime, formatRelative } from '@/lib/format';

interface Entry {
  key: string;
  body: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  createdAt: string;
  isInternal: boolean;
  aiAssisted: boolean;
}

function fromMessage(m: MessageDto): Entry {
  return {
    key: m.id,
    body: m.message,
    senderId: m.sender.id,
    senderName: m.sender.name,
    senderRole: m.sender.role,
    createdAt: m.createdAt,
    isInternal: m.isInternal === true,
    aiAssisted: m.aiAssisted === true,
  };
}

function Bubble({
  entry,
  viewerId,
  viewerRole,
}: {
  entry: Entry;
  viewerId: string;
  viewerRole: UserRole;
}) {
  // "Own side" is the viewer's role: a customer sees agents on the left,
  // an agent sees the customer on the left.
  const ownSide = entry.senderRole === viewerRole;
  const name = entry.senderId === viewerId ? 'You' : entry.senderName;

  return (
    <li className={cn('flex gap-3', ownSide && 'flex-row-reverse')}>
      <Avatar name={entry.senderName} />
      <div
        className={cn(
          'min-w-0 max-w-[85%] border-2 border-ink px-4 py-3',
          entry.isInternal
            ? 'bg-accent-soft'
            : ownSide
              ? 'bg-accent-soft'
              : 'bg-sheet',
          entry.isInternal && 'border-dashed',
        )}
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          <span className="font-bold">{name}</span>
          {entry.senderRole === 'agent' ? (
            <Badge className="border-line bg-sheet-muted text-ink-soft">
              Agent
            </Badge>
          ) : null}
          {entry.isInternal ? (
            <Badge className="border-accent bg-accent text-ink">
              <Icon name="lock" size={12} />
              Internal note, not visible to the customer
            </Badge>
          ) : null}
          {entry.aiAssisted ? (
            <Badge className="border-line bg-sheet-muted text-ink-soft">
              AI-assisted draft
            </Badge>
          ) : null}
          <time
            dateTime={entry.createdAt}
            title={formatDateTime(entry.createdAt)}
            className="text-ink-faint"
          >
            {formatRelative(entry.createdAt)}
          </time>
        </div>
        <p className="mt-2 font-prose text-sm break-words whitespace-pre-wrap">
          {entry.body}
        </p>
      </div>
    </li>
  );
}

/** The ticket description is the first entry, followed by the messages. */
export function Conversation({
  ticket,
  viewerId,
  viewerRole,
}: {
  ticket: TicketDetailDto;
  viewerId: string;
  viewerRole: UserRole;
}) {
  const entries: Entry[] = [
    {
      key: `description-${ticket.id}`,
      body: ticket.description,
      senderId: ticket.customer.id,
      senderName: ticket.customer.name,
      senderRole: 'customer',
      createdAt: ticket.createdAt,
      isInternal: false,
      aiAssisted: false,
    },
    ...ticket.messages.map(fromMessage),
  ];

  return (
    <ol aria-label="Conversation" className="space-y-4">
      {entries.map((entry) => (
        <Bubble
          key={entry.key}
          entry={entry}
          viewerId={viewerId}
          viewerRole={viewerRole}
        />
      ))}
    </ol>
  );
}
