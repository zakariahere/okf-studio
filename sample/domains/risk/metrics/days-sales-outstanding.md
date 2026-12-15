---
type: Metric
title: Days sales outstanding
description: The average number of days between an invoice and its payment.
tags: [credit, cash]
generated: { by: "claude-code/fable-5.2", at: "2026-08-18T15:10:00Z" }
sources:
  - id: billing-invoices
    resource: https://github.acme.example/billing/knowledge/blob/main/tables/invoices.md
    title: Invoices table (Billing)
---

# Definition

Days sales outstanding (DSO) is the open receivables at month end, divided by the revenue of the month, multiplied by the number of days in the month.[^billing-invoices]

Risk reads DSO together with the [Credit limit policy](../policies/credit-limit-policy.md): a rising DSO for one customer is an early sign that the limit will be reached.

[^billing-invoices]: Invoices table (Billing)
