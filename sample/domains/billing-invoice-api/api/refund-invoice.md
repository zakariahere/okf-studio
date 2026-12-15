---
type: API Endpoint
title: Refund an invoice
description: Refunds all or part of a paid invoice.
resource: https://github.acme.example/billing/invoice-api/blob/main/src/invoices/refund.go
tags: [api, refunds]
generated: { by: "claude-code/fable-5.2", at: "2026-12-10T16:40:00Z" }
---

`POST /v1/invoices/{id}/refunds` creates a credit note for a paid invoice.

# Rules

* The refund cannot exceed what is left of the invoice.
* A refund above the approval threshold stays `pending` until a second user approves it. The threshold is read from configuration (`REFUND_APPROVAL_THRESHOLD`, 500 EUR in production). This is how the service enforces the control [Four eyes on refunds](https://github.acme.example/risk/knowledge/blob/main/controls/four-eyes-on-refunds.md).
* The approver must differ from the user who created the refund; the service rejects the call otherwise.

The business rules for when a refund is due are not here. They are in the [Refund policy](https://github.acme.example/billing/knowledge/blob/main/policies/refund-policy.md) of Billing.
