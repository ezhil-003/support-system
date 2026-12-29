---
type: Help Article
title: Webhook delivery and failed deliveries
description: Timeout, payload limit, retries, signatures, and how to fix failing deliveries.
tags: [webhook, delivery, retry, failed, timeout, payload, signature]
status: stable
generated: { by: claude-code/sonnet-5.6, at: 2026-12-30T00:00:00Z }
---

# What

PulseHook sends each event to your endpoint as an HTTPS POST request. A delivery succeeds when your endpoint answers with a 2xx status within 10 seconds. The largest payload is 256 KB.

# Why deliveries are retried

A failed delivery is retried 5 times over about 15 hours, so a short outage does not lose events. The same event can arrive twice, so use its delivery ID to skip repeats.

# Why deliveries fail

- Your endpoint takes longer than 10 seconds to answer.
- It answers with a status other than 2xx, such as 401, 500 or 504.
- The signature check fails because the signing secret is wrong or the body was changed before checking.

# How to fix it

1. Answer with 200 first, then do the slow work in the background.
2. Check that a firewall or login page is not blocking the request.
3. Verify the signature against the raw request body.

# How to check a request is from us

Every request has a `PulseHook-Signature` header. It is an HMAC-SHA256 of the request body made with your signing secret. Compare it before you trust the request.

# Still failing

Create a **Technical** ticket with your endpoint URL, one delivery ID (it starts with `wh_deliv_`), the status code and the time it happened. Never send your signing secret.
