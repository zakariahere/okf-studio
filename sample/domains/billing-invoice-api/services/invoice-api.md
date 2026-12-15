---
type: Service
title: Invoice API
description: Creates, voids and refunds invoices for every Acme product.
resource: https://github.acme.example/billing/invoice-api
tags: [service, billing]
generated: { by: "claude-code/fable-5.2", at: "2026-11-20T09:00:00Z" }
verified:
  - { by: "process:okf-ci", at: "2026-12-14T02:10:00Z" }
---

The service is the only writer of invoices. Other applications ask it to [create an invoice](../api/create-invoice.md) or to [refund one](../api/refund-invoice.md); none of them writes to its database.

# Responsibilities

* Number invoices without gaps, per legal entity.
* Store each line in [Invoice lines](../tables/invoice-lines.md).
* Copy closed invoices to the warehouse every night. Finance reads them there, as the Billing knowledge base describes under [Invoices](https://github.acme.example/billing/knowledge/blob/main/tables/invoices.md).

# Operation

The team on call is Billing Engineering. Start with [Stuck invoice batch](../runbooks/stuck-invoice-batch.md) when the nightly copy is late.
