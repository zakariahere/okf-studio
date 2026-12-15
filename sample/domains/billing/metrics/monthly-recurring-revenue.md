---
type: Metric
title: Monthly recurring revenue
description: The normalised monthly value of all active subscriptions.
tags: [revenue, subscriptions]
generated: { by: "claude-code/fable-5.2", at: "2026-06-30T11:05:00Z" }
verified:
  - { by: "process:dbt-nightly", at: "2026-07-01T02:00:00Z" }
stale_after: "2026-11-30"
sources:
  - id: sub-model
    resource: https://dbt.acme.example/models/billing/fct_subscriptions
    title: fct_subscriptions dbt model
    author: "team:data-platform"
    last_modified: "2026-06-12"
---

# Definition

Monthly recurring revenue (MRR) is the sum of the monthly price of every subscription that is active on the last day of the month.[^sub-model] Annual plans count as one twelfth of their yearly price.

One-off charges, set-up fees and usage overage are not part of MRR. For reported revenue, use [Net revenue](net-revenue.md).

[^sub-model]: fct_subscriptions dbt model
