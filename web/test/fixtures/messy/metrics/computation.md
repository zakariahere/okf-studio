---
type: Attested Computation
title: Broken computation
parameters:
  - { name: year }
  - { name: month, type: integer }
executor: { resource: /metrics/everything.md }
attester: "just a string"
computation: /metrics/everything.md
generated: { at: "2026-06-30T00:00:00Z" }
verified: { by: "process:x", at: "2026-06-01T00:00:00Z" }
usage_window: nope
tags: 5
---

# Computation

```sql
SELECT 1
```

## Nested

```sql
SELECT 2
```

# Other

```sql
SELECT 3
```
