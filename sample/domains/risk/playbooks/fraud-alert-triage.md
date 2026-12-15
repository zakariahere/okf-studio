---
type: Playbook
title: "Fraud alert triage"
description: How the risk desk handles an alert from the payment provider.
tags: [fraud, payments]
generated: { by: "human:marc.weber@acme.example", at: "2026-08-20T08:00:00Z" }
verified:
  - { by: "human:marc.weber@acme.example", at: "2026-08-21T09:00:00Z" }
stale_after: "2026-11-30"
---

# Trigger

The payment provider raises a fraud alert on a transaction.

# Steps

1. Open the alert within 30 minutes during business hours.
2. Check whether the card was already involved in a [chargeback](../glossary/chargeback.md).
3. If the amount is above 1,000 EUR, block the account and call the customer.
4. Record the decision and the reason in the risk register.
