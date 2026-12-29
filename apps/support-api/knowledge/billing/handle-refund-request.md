---
type: Skill
title: Handle a refund request
description: Use when a customer asks for money back or disputes a charge.
tags: [refund, charge, dispute, money-back]
status: stable
generated: { by: claude-code/sonnet-5.6, at: 2026-12-30T00:00:00Z }
---

# Why

The customer needs to know what happens next without being promised money.

# Steps

1. Check that the ticket states the charge date and amount. If not, ask for the missing one only.
2. Run the refund eligibility check with the charge date and the reason.
3. If the result is eligible, say the team will check the charge. Do not say the refund is approved.
4. If the result needs review, say an agent will review the charge. Do not refuse it.

See the [refund policy](/billing/refund-policy.md).
