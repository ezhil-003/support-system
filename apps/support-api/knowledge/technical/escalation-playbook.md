---
type: Playbook
title: Escalation playbook
description: When a ticket needs urgent handling or a second person.
tags: [urgent, security, outage, escalate]
status: stable
generated: { by: claude-code/sonnet-5.6, at: 2026-12-30T00:00:00Z }
---

# Why

Customers build their own product on these deliveries, so an outage spreads to their users.

# Treat as urgent

- The service cannot be used, or all of a customer's deliveries fail.
- A security concern, such as an account someone else is using.
- Data loss, such as events that will not be retried.
- A leaked signing secret.
- A wrong charge that needs action now.

# What to do

1. Set the priority to urgent.
2. Assign one agent who owns it until it is resolved.
3. Write an internal note with what is known and what was tried.
