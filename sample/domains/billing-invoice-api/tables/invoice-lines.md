---
type: Postgres Table
title: Invoice lines
description: One row per line of an invoice, in the service database.
resource: postgres://invoice-api/public/invoice_lines
tags: [database, invoices]
generated: { by: "claude-code/fable-5.2", at: "2026-11-20T09:00:00Z" }
verified:
  - { by: "process:schema-drift-check", at: "2026-12-14T03:00:00Z" }
---

One row per line of an invoice. The service writes a line once and never changes it; a correction is a new credit note.

# Schema

| Column | Type | Description |
|---|---|---|
| `invoice_id` | `uuid` | The invoice the line belongs to. |
| `position` | `int` | The order of the line on the document. |
| `product_code` | `text` | The product sold. |
| `quantity` | `numeric` | The quantity sold. |
| `unit_price_net` | `numeric` | The price of one unit without tax. |
| `discount_net` | `numeric` | The discount on the line, without tax. |
