---
type: Control
title: Four eyes on refunds
description: A refund above 500 EUR needs approval from a second person.
tags: [controls, refunds, sox]
generated: { by: "human:marc.weber@acme.example", at: "2026-10-28T09:00:00Z" }
verified:
  - { by: "human:marc.weber@acme.example", at: "2026-11-04T14:00:00Z" }
stale_after: "2027-11-30"
sources:
  - id: risk-manual
    resource: https://wiki.acme.example/risk/manual/chapter-4
    title: Risk manual, chapter 4 (payment controls)
    author: "team:risk-office"
    last_modified: "2026-10-20"
---

# Control

A refund above 500 EUR is paid only after a second person, who did not create the refund, approves it.[^risk-manual]

# Evidence

The Billing application stores the approver and the approval time on the credit note. Internal audit samples 25 refunds per quarter.

# Applies to

* The [Billing](https://github.acme.example/billing/knowledge/blob/main/policies/refund-policy.md) refund process.

[^risk-manual]: Risk manual, chapter 4 (payment controls)
