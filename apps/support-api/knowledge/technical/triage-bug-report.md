---
type: Skill
title: Triage a bug report
description: Use when the customer reports an error, failing webhooks or a page that does not work.
tags: [bug, error, crash, broken, slow, webhook, timeout]
status: stable
generated: { by: claude-code/sonnet-5.6, at: 2026-12-30T00:00:00Z }
---

# Why

One complete question saves the developer a day of back and forth.

# Steps

1. Check what the ticket already contains.
2. For failing webhooks, ask only for what is missing: endpoint URL, one delivery ID, status code and time. Suggest the checks in [webhook delivery and failed deliveries](/technical/webhook-delivery.md) that they have not tried.
3. For dashboard errors, ask only for what is missing: what they were doing, the exact error, browser and device. Suggest [basic troubleshooting](/technical/basic-troubleshooting.md).
4. If deliveries or the whole service seem down for everyone, treat it as urgent and say the team is looking into it.
5. Never ask for a signing secret or password.
