import {
  and,
  asc,
  desc,
  eq,
  messages,
  ne,
  ticketAttachments,
  tickets,
  users,
  type DatabaseClient,
} from '@support-system/db';

const THREAD_LIMIT = 10;
const HISTORY_LIMIT = 5;

/** Everything a draft may be based on. Null when the ticket doesn't exist. */
export async function loadReplyContext(
  client: DatabaseClient,
  ticketId: string,
) {
  const [ticket] = await client
    .select({
      subject: tickets.subject,
      description: tickets.description,
      category: tickets.category,
      priority: tickets.priority,
      status: tickets.status,
      createdAt: tickets.createdAt,
      firstResponseAt: tickets.firstResponseAt,
      customerId: tickets.customerId,
      customerName: users.name,
    })
    .from(tickets)
    .innerJoin(users, eq(tickets.customerId, users.id))
    .where(eq(tickets.id, ticketId))
    .limit(1);
  if (!ticket) return null;

  const [newestFirst, attachments, customerHistory] = await Promise.all([
    client
      .select({
        message: messages.message,
        role: users.role,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(users, eq(messages.senderId, users.id))
      // Internal notes are left out in SQL so they can never reach a draft.
      .where(
        and(eq(messages.ticketId, ticketId), eq(messages.isInternal, false)),
      )
      .orderBy(desc(messages.createdAt), desc(messages.id))
      .limit(THREAD_LIMIT + 1),
    client
      .select({ name: ticketAttachments.originalName })
      .from(ticketAttachments)
      .where(eq(ticketAttachments.ticketId, ticketId))
      .orderBy(asc(ticketAttachments.createdAt)),
    client
      .select({
        subject: tickets.subject,
        status: tickets.status,
        category: tickets.category,
        createdAt: tickets.createdAt,
      })
      .from(tickets)
      .where(
        and(
          eq(tickets.customerId, ticket.customerId),
          ne(tickets.id, ticketId),
        ),
      )
      .orderBy(desc(tickets.updatedAt), desc(tickets.id))
      .limit(HISTORY_LIMIT),
  ]);

  return {
    ticket: { ...ticket, hasFirstResponse: ticket.firstResponseAt !== null },
    publicMessages: newestFirst.slice(0, THREAD_LIMIT).toReversed(),
    earlierMessagesOmitted: newestFirst.length > THREAD_LIMIT,
    attachmentNames: attachments.map((a) => a.name),
    customerHistory,
  };
}
