---
type: Glossary Term
title: Active customer
description: A customer who signed in or paid an invoice in the last 90 days.
tags: [customers, definitions]
generated: { by: "human:ines.dubois@acme.example", at: "2026-10-09T14:00:00Z" }
verified:
  - { by: "human:ines.dubois@acme.example", at: "2026-10-12T09:30:00Z" }
  - { by: "human:claire.martin@acme.example", at: "2026-10-13T11:00:00Z" }
stale_after: "2027-10-31"
sources:
  - id: exec-decision
    resource: https://wiki.acme.example/crm/decisions/2026-10-active-customer
    title: Executive committee decision on the active customer definition
    author: "team:executive-committee"
    last_modified: "2026-10-08"
---

A customer is active when, in the last 90 days, they either signed in to their account or paid at least one invoice.[^exec-decision]

This is the company-wide definition. Every application that reports a number of active customers uses it, including [Billing](https://github.acme.example/billing/knowledge/blob/main/metrics/net-revenue.md).

# Examples

* A customer on an annual plan who signs in once a quarter is active.
* A customer who cancelled 100 days ago and has not signed in since is not active.

[^exec-decision]: Executive committee decision on the active customer definition
