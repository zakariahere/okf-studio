---
type: Attested Computation
title: Net revenue by month
description: The sanctioned query that returns net revenue for one calendar month.
tags: [revenue, finance]
runtime: bigquery
parameters:
  - { name: year, type: integer, required: true }
  - { name: month, type: integer, required: true }
executor:
  resource: /references/skills/run-on-warehouse.md
  receipt: [job_id, executed_sql, result]
attester:
  resource: /references/attesters/sql-equality.py
stale_after: "2027-03-31"
generated: { by: "team:data-platform", at: "2026-09-10T08:00:00Z" }
verified:
  - { by: "human:claire.martin@acme.example", at: "2026-10-06T15:50:00Z" }
sources:
  - id: approved-sql
    resource: https://git.acme.example/data-platform/finance-models/blob/main/net_revenue.sql
    title: Approved net revenue query (finance-models)
    author: "team:data-platform"
    last_modified: "2026-09-09"
---

# Computation

```sql
SELECT ROUND(SUM(amount_net - refunded_net), 2) AS net_revenue
FROM billing.invoices
WHERE EXTRACT(YEAR FROM invoice_date) = @year
  AND EXTRACT(MONTH FROM invoice_date) = @month
  AND status IN ('paid', 'open')
```

The query implements the [Net revenue](../metrics/net-revenue.md) definition: tax and discounts are already removed in `amount_net`, and refunds are deducted.[^approved-sql]

[^approved-sql]: Approved net revenue query (finance-models)
