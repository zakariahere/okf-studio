---
type: Metric
title: 2026
description: true
tags: sales, orders
status: archived
superseded_by: /metrics/missing.md
generated: { by: "someone", at: "2026-06-30" }
verified:
  - { by: "human:ann", at: "2026-01-01" }
  - { by: "human:bob" }
  - { by: "nobody here", at: "not-a-date" }
stale_after: "next year"
resource: metrics/everything.md
my_key: 1
x-acme-owner: finance
sources:
  - id: a
    resource: /metrics/everything.md
    author: "bad actor"
    last_modified: "yesterday"
    usage_count: 12
  - id: a
    resource: some scope descriptor with spaces
  - title: no resource
  - id: b
    resource: /nowhere.md
    usage_window: { from: "2026-01-01" }
---

Text with a footnote.[^a] Another.[^zzz] A [good link](everything.md), a [bad link](../gone.md), an [external](https://example.com) and `[^code]`.

```
[^infence] [x](nope.md)
```

[^a]: A
