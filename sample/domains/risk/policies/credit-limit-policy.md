---
type: Policy
title: Credit limit policy
description: How much unpaid invoicing a business customer may accumulate.
tags: [credit, exposure]
generated: { by: "human:marc.weber@acme.example", at: "2026-10-28T09:30:00Z" }
verified:
  - { by: "human:marc.weber@acme.example", at: "2026-11-04T14:10:00Z" }
stale_after: "2027-11-30"
sources:
  - id: risk-manual
    resource: https://wiki.acme.example/risk/manual/chapter-2
    title: Risk manual, chapter 2 (credit exposure)
    author: "team:risk-office"
---

# Rule

A business customer may owe at most two months of their average invoicing.[^risk-manual] Above that limit, new orders are blocked until a payment arrives.

| Customer rating | Limit |
|---|---|
| A | 3 months of average invoicing |
| B | 2 months |
| C | 1 month, prepayment for new orders |

[^risk-manual]: Risk manual, chapter 2 (credit exposure)
