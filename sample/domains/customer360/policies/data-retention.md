---
type: Policy
title: Data retention
description: How long customer data is kept and when it is deleted.
tags: [privacy, gdpr, compliance]
generated: { by: "human:ines.dubois@acme.example", at: "2026-10-05T16:00:00Z" }
verified:
  - { by: "human:ines.dubois@acme.example", at: "2026-10-12T09:45:00Z" }
stale_after: "2027-10-31"
sources:
  - id: dpo-register
    resource: https://wiki.acme.example/legal/processing-register
    title: Register of processing activities
    author: "team:data-protection-office"
    last_modified: "2026-09-30"
---

# Rule

Customer data is kept for as long as the customer has a contract, and for a fixed period after the contract ends.[^dpo-register]

| Data | Kept after the contract ends |
|---|---|
| Contact details | 3 years |
| Invoices and payment records | 10 years |
| Support conversations | 2 years |
| Marketing consent history | 5 years |

Data is deleted earlier when the customer asks for it, following [GDPR erasure request](../playbooks/gdpr-erasure-request.md), unless the law requires the company to keep it.

[^dpo-register]: Register of processing activities
