---
type: Runbook
title: Stuck invoice batch
description: What to do when the nightly invoice run does not finish.
tags: [operations, on-call]
generated: { by: "human:marc.weber@acme.example", at: "2026-11-24T10:00:00Z" }
verified:
  - { by: "human:youssef.benali@acme.example", at: "2026-11-25T14:30:00Z" }
stale_after: "2027-05-31"
---

# Trigger

The alert `invoice-batch-late` fires when the nightly run is not finished at 05:00.

# Steps

1. Open the batch dashboard and find the first invoice in state `rendering`.
2. If the PDF renderer is down, restart it. The batch continues by itself.
3. If one invoice fails again and again, move it to the quarantine queue and let the batch finish.
4. Tell Finance before 08:00 if the warehouse copy will be late: the [month-end close](https://github.acme.example/billing/knowledge/blob/main/playbooks/month-end-close.md) depends on it.
