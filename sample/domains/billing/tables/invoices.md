---
type: Table
title: Invoices
description: One row per invoice issued by Billing.
resource: https://warehouse.acme.example/billing/invoices
tags: [warehouse, revenue]
generated: { by: "claude-code/fable-5.2", at: "2026-06-30T11:00:00Z" }
verified:
  - { by: "process:schema-drift-check", at: "2026-12-14T03:00:00Z" }
usage_window: { from: "2026-11-01", to: "2026-11-30" }
sources:
  - id: invoices-schema
    resource: https://warehouse.acme.example/billing/invoices
    title: Invoices schema in the warehouse
    usage_count: 18400
    last_modified: "2026-05-22"
---

One row per invoice. The table holds every invoice since January 2021 and is refreshed every night.[^invoices-schema] Credit notes are separate rows with a negative amount.

The rows come from the [Invoice API](https://github.acme.example/billing/invoice-api/blob/main/.okf/services/invoice-api.md), the service that issues the invoices.

# Schema

| Column | Type | Description |
|---|---|---|
| `invoice_id` | `STRING` | The invoice number printed on the document. |
| `customer_id` | `STRING` | The customer that receives the invoice. |
| `invoice_date` | `DATE` | The date printed on the invoice. |
| `amount_net` | `NUMERIC` | The amount without tax, after discounts. |
| `refunded_net` | `NUMERIC` | The part of the amount that was refunded. |
| `status` | `STRING` | `open`, `paid`, `void` or `written_off`. |

[^invoices-schema]: Invoices schema in the warehouse
