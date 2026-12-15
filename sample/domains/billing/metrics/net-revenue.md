---
type: Metric
title: Net revenue
description: Invoiced amount minus tax, discounts and refunds, by invoice month.
tags: [revenue, finance, reporting]
generated: { by: "human:youssef.benali@acme.example", at: "2026-09-14T09:20:00Z" }
verified:
  - { by: "process:dbt-nightly", at: "2026-09-15T02:00:00Z" }
  - { by: "human:claire.martin@acme.example", at: "2026-10-06T15:42:00Z" }
stale_after: "2027-03-31"
sources:
  - id: rev-policy
    resource: /policies/revenue-recognition.md
    title: Revenue recognition policy
    author: "human:claire.martin@acme.example"
    last_modified: "2026-09-01"
  - id: ifrs15-note
    resource: https://wiki.acme.example/finance/ifrs-15-application-note
    title: IFRS 15 application note (Finance wiki)
    author: "team:group-accounting"
    last_modified: "2026-03-18"
---

# Definition

Net revenue is the amount that Billing invoiced in a calendar month, after tax, discounts and refunds are removed.[^rev-policy] It is the figure that Finance reports to the board and the only revenue figure that may appear in external reporting.

An invoice counts in the month of its invoice date, not the month in which the customer paid.[^ifrs15-note] Refunds reduce the month in which the refund was issued.

The sanctioned computation is [Net revenue by month](../computations/net-revenue-by-month.md). Use it instead of a new query.

# What is excluded

| Item | Treatment |
|---|---|
| VAT and sales tax | Excluded |
| Promotional discounts | Excluded |
| Refunds and credit notes | Deducted in the month of issue |
| Set-up fees | Included, spread over the contract term |

# Related

* The source table is [Invoices](../tables/invoices.md).
* Customer counts use the [Active customer](https://github.acme.example/customer360/knowledge/blob/main/glossary/active-customer.md) definition owned by Customer 360.

[^rev-policy]: Revenue recognition policy
[^ifrs15-note]: IFRS 15 application note (Finance wiki)
