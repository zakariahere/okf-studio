---
type: Playbook
title: "Month-end close"
description: The steps Billing follows on the first three working days of each month.
tags: [finance, closing]
generated: { by: "human:youssef.benali@acme.example", at: "2026-07-03T09:00:00Z" }
verified:
  - { by: "human:claire.martin@acme.example", at: "2026-11-03T10:00:00Z" }
stale_after: "2027-01-31"
---

# Trigger

The first working day of each month.

# Steps

1. Freeze the invoice run for the closed month.
2. Run [Net revenue by month](../computations/net-revenue-by-month.md) for the closed month.
3. Compare the result with the general ledger. A difference above 0.1 % must be explained before sign-off.
4. Post the accrual for subscriptions invoiced in advance, following [Revenue recognition](../policies/revenue-recognition.md).
5. Send the signed-off figure to the Finance controller.
