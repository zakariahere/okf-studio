---
type: API Endpoint
title: Create an invoice
description: Issues one invoice for a customer.
resource: https://github.acme.example/billing/invoice-api/blob/main/src/invoices/create.go
tags: [api, invoices]
generated: { by: "claude-code/fable-5.2", at: "2026-11-20T09:00:00Z" }
verified:
  - { by: "process:okf-ci", at: "2026-12-14T02:10:00Z" }
---

`POST /v1/invoices` issues one invoice and returns its number.

# Schema

| Field | Type | Description |
|---|---|---|
| `customer_id` | `string` | The customer that receives the invoice. |
| `lines` | `array` | At least one line: product, quantity, unit price without tax. |
| `currency` | `string` | ISO 4217 code. Only `EUR`, `USD` and `GBP` are accepted. |
| `idempotency_key` | `string` | A second call with the same key returns the first invoice. |

# Rules

* The invoice date is the day of the call, in the time zone of the legal entity.
* The amount without tax is the sum of the lines after discounts. It becomes `amount_net` in the warehouse.
