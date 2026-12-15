---
type: Table
title: Customers
description: One row per customer account.
resource: https://warehouse.acme.example/crm/customers
tags: [warehouse, customers]
generated: { by: "claude-code/fable-5.2", at: "2026-07-08T10:00:00Z" }
verified:
  - { by: "process:schema-drift-check", at: "2026-12-14T03:00:00Z" }
sources:
  - id: customers-schema
    resource: https://warehouse.acme.example/crm/customers
    title: Customers schema in the warehouse
    last_modified: "2026-08-02"
---

One row per customer account, including closed accounts.[^customers-schema]

# Schema

| Column | Type | Description |
|---|---|---|
| `customer_id` | `STRING` | The stable identifier of the customer. |
| `household_id` | `STRING` | The [household](../glossary/household.md) the customer belongs to. |
| `created_at` | `TIMESTAMP` | When the account was opened. |
| `last_login_at` | `TIMESTAMP` | The most recent sign-in. |
| `closed_at` | `TIMESTAMP` | When the account was closed, if it was. |

[^customers-schema]: Customers schema in the warehouse
