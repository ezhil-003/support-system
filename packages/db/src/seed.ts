import bcrypt from 'bcryptjs';
import { env } from '@support-system/env';
import { db, eq, messages, tickets, users } from './index.js';

const DEMO_PASSWORD = 'Passw0rd!demo';

interface SeedUser {
  name: string;
  email: string;
  role: 'agent' | 'customer';
}

const SEED_USERS: readonly SeedUser[] = [
  { name: 'Alex Agent', email: 'agent1@support.test', role: 'agent' },
  { name: 'Sam Support', email: 'agent2@support.test', role: 'agent' },
  { name: 'Chris Customer', email: 'customer1@support.test', role: 'customer' },
  { name: 'Jamie Customer', email: 'customer2@support.test', role: 'customer' },
];

async function seed(): Promise<void> {
  if (env.NODE_ENV === 'production') {
    throw new Error('Refusing to run db:seed when NODE_ENV=production');
  }

  if (!env.DB_URL) {
    throw new Error('DB_URL must be configured in root .env before seeding');
  }

  const database = db().connect(env.DB_URL);

  try {
    const passwordHash = await bcrypt.hash(DEMO_PASSWORD, env.BCRYPT_ROUNDS);

    const userMap = new Map<
      string,
      { id: string; role: 'agent' | 'customer' }
    >();

    await database.tx(async (tx) => {
      for (const account of SEED_USERS) {
        const normalizedEmail = account.email.trim().toLowerCase();
        const existing = await tx
          .select({ id: users.id, role: users.role })
          .from(users)
          .where(eq(users.email, normalizedEmail))
          .limit(1);

        if (existing[0]) {
          userMap.set(normalizedEmail, existing[0]);
          continue;
        }

        const inserted = await tx
          .insert(users)
          .values({
            name: account.name,
            email: normalizedEmail,
            passwordHash,
            role: account.role,
          })
          .returning({ id: users.id, role: users.role });

        if (inserted[0]) {
          userMap.set(normalizedEmail, inserted[0]);
        }
      }

      const agent1 = userMap.get('agent1@support.test');
      const agent2 = userMap.get('agent2@support.test');
      const customer1 = userMap.get('customer1@support.test');
      const customer2 = userMap.get('customer2@support.test');

      if (!agent1 || !agent2 || !customer1 || !customer2) {
        throw new Error('Failed to resolve seeded demo users');
      }

      const existingTickets = await tx
        .select({ subject: tickets.subject })
        .from(tickets);
      const existingSubjects = new Set(existingTickets.map((t) => t.subject));

      const sampleTickets = [
        {
          customerId: customer1.id,
          assignedAgentId: null,
          subject: 'Unable to reset my account password',
          description:
            'I forgot my PulseHook password and there is no reset link on the sign-in page. Please reset it for me.',
          category: 'account' as const,
          priority: 'high' as const,
          status: 'new' as const,
          messages: [],
        },
        {
          customerId: customer1.id,
          assignedAgentId: agent1.id,
          subject: 'Duplicate charge on March invoice',
          description:
            'My card was charged twice for the Pro plan renewal on March 12. Please refund the duplicate charge.',
          category: 'billing' as const,
          priority: 'urgent' as const,
          status: 'open' as const,
          createdAt: new Date(Date.now() - 7_200_000),
          firstResponseAt: new Date(Date.now() - 3_600_000),
          messages: [
            {
              senderId: agent1.id,
              message:
                'Hi Chris, I am checking your billing ledger now and will confirm the refund status shortly.',
              isInternal: false,
            },
            {
              senderId: agent1.id,
              message:
                'Internal note: verified two Stripe captures 4 minutes apart; initiating refund for the second capture.',
              isInternal: true,
            },
          ],
        },
        {
          customerId: customer2.id,
          assignedAgentId: agent2.id,
          subject: 'Webhook deliveries timing out since yesterday',
          description:
            'Our order-updated webhook endpoint is seeing 504 timeouts when payloads exceed 100 KB.',
          category: 'technical' as const,
          priority: 'high' as const,
          status: 'in_progress' as const,
          createdAt: new Date(Date.now() - 10_800_000),
          firstResponseAt: new Date(Date.now() - 7_200_000),
          messages: [
            {
              senderId: agent2.id,
              message:
                'Thanks for reporting this, Jamie. Could you share one recent delivery ID so we can inspect the trace?',
              isInternal: false,
            },
            {
              senderId: customer2.id,
              message:
                'Sure, the latest failing delivery ID is wh_deliv_928374.',
              isInternal: false,
            },
          ],
        },
        {
          customerId: customer2.id,
          assignedAgentId: agent1.id,
          subject: 'How to update company billing address',
          description:
            'We moved offices last week and need our new VAT number and street address on future PulseHook invoices.',
          category: 'account' as const,
          priority: 'low' as const,
          status: 'resolved' as const,
          createdAt: new Date(Date.now() - 93_600_000),
          firstResponseAt: new Date(Date.now() - 86_400_000),
          resolvedAt: new Date(Date.now() - 43_200_000),
          messages: [
            {
              senderId: agent1.id,
              message:
                'I have updated the billing address and VAT number on your account. Your next invoice will show them. Reply here if you need the last one reissued.',
              isInternal: false,
            },
          ],
        },
        {
          customerId: customer1.id,
          assignedAgentId: null,
          subject: 'Export CSV report button disabled on Safari',
          description:
            'When I open the delivery logs in the PulseHook dashboard in Safari 18, the Export CSV button stays greyed out even after the logs finish loading.',
          category: 'technical' as const,
          priority: 'medium' as const,
          status: 'new' as const,
          messages: [],
        },
        {
          customerId: customer2.id,
          assignedAgentId: agent2.id,
          subject: 'Question about annual plan discounts',
          description:
            'Do you offer a discount if our team switches from monthly billing to an annual contract for 15 seats?',
          category: 'billing' as const,
          priority: 'medium' as const,
          status: 'open' as const,
          messages: [],
        },
      ];

      for (const item of sampleTickets) {
        if (existingSubjects.has(item.subject)) {
          continue;
        }
        const inserted = await tx
          .insert(tickets)
          .values({
            customerId: item.customerId,
            assignedAgentId: item.assignedAgentId,
            subject: item.subject,
            description: item.description,
            category: item.category,
            priority: item.priority,
            status: item.status,
            createdAt: item.createdAt ?? new Date(),
            firstResponseAt: item.firstResponseAt ?? null,
            resolvedAt: item.resolvedAt ?? null,
          })
          .returning({ id: tickets.id });

        const ticketId = inserted[0]?.id;
        if (ticketId && item.messages.length > 0) {
          await tx.insert(messages).values(
            item.messages.map((m) => ({
              ticketId,
              senderId: m.senderId,
              message: m.message,
              isInternal: m.isInternal,
              aiAssisted: false,
            })),
          );
        }
      }
    }, 'db.seed');

    process.stdout.write(
      `Seed complete.\nDemo password (dev only): ${DEMO_PASSWORD}\n` +
        `Agents: agent1@support.test, agent2@support.test\n` +
        `Customers: customer1@support.test, customer2@support.test\n`,
    );
  } finally {
    await database.close();
  }
}

seed().catch((error: unknown) => {
  process.stderr.write(
    `Seed failed: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
});
