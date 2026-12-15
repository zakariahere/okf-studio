---
type: Policy
title: Revenue recognition
description: When and how Billing recognises revenue from an invoice.
tags: [finance, compliance, revenue]
generated: { by: "human:claire.martin@acme.example", at: "2026-09-01T08:30:00Z" }
verified:
  - { by: "human:claire.martin@acme.example", at: "2026-10-06T15:40:00Z" }
stale_after: "2026-12-31"
sources:
  - id: ifrs15-note
    resource: https://wiki.acme.example/finance/ifrs-15-application-note
    title: IFRS 15 application note (Finance wiki)
    author: "team:group-accounting"
    last_modified: "2026-03-18"
---

# Rule

Billing recognises revenue on the invoice date for one-off charges, and evenly over the service period for subscriptions.[^ifrs15-note]

# Details

1. Tax is never revenue.
2. A discount reduces the revenue of the invoice line it applies to.
3. A refund reduces revenue in the month in which the credit note is issued.
4. Set-up fees are spread over the contract term.

# Who to ask

The Finance controller owns this policy. It is reviewed at every year-end close.

[^ifrs15-note]: IFRS 15 application note (Finance wiki)
