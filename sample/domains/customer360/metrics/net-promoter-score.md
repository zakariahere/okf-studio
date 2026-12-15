---
type: Metric
title: Net promoter score
description: The share of promoters minus the share of detractors in the quarterly survey.
tags: [satisfaction, survey]
generated: { by: "human:ines.dubois@acme.example", at: "2026-07-10T08:45:00Z" }
verified:
  - { by: "human:ines.dubois@acme.example", at: "2026-07-11T10:00:00Z" }
stale_after: "2026-10-31"
sources:
  - id: survey-method
    resource: https://wiki.acme.example/crm/nps-method
    title: NPS survey method
    author: "team:crm"
---

# Definition

Net promoter score (NPS) is the percentage of customers who answer 9 or 10 to the recommendation question, minus the percentage who answer 0 to 6.[^survey-method]

Only [active customers](../glossary/active-customer.md) receive the survey. The score is published once per quarter.

[^survey-method]: NPS survey method
