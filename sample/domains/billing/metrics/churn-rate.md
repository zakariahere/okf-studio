---
type: Metric
title: Churn rate
description: The share of subscriptions active at the start of a month that were cancelled during it.
tags: [subscriptions, retention]
generated: { by: "human:youssef.benali@acme.example", at: "2026-12-02T10:15:00Z" }
verified:
  - { by: "human:claire.martin@acme.example", at: "2026-08-20T13:00:00Z" }
stale_after: "2027-06-30"
sources:
  - id: retention-deck
    resource: https://wiki.acme.example/finance/retention-reporting
    title: Retention reporting guide
    author: "team:finance-ops"
---

# Definition

Churn rate is the number of subscriptions cancelled during a month, divided by the number of subscriptions that were active on the first day of that month.[^retention-deck]

Since December 2026, a paused subscription is not counted as cancelled. It stays in the denominator until it is either resumed or cancelled.

# Examples

* 2,000 active subscriptions on 1 March, 46 cancelled during March: churn rate is 2.3 %.

[^retention-deck]: Retention reporting guide
