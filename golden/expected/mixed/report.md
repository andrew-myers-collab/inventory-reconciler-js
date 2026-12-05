# Inventory reconciliation report

```
Warehouses: W1
as_of WMS 2026-03-02T06:00:00Z, ERP 2026-03-02T09:00:00Z
Tolerance: pct 0.005, abs 1, skew 6 h, grace 24 h
```

## Summary by rule

| Rule | Name | Count |
|---|---|---|
| REC001 | WMS only | 1 |
| REC002 | ERP only | 0 |
| REC003 | Drift | 4 |
| REC004 | UoM label differs | 0 |
| REC005 | Suspected UoM scale | 1 |
| REC006 | Double-posted adjustment | 1 |
| REC007 | Unmatched adjustment | 0 |
| REC008 | As-of skew | 0 |
| REC009 | Negative on hand | 1 |
| REC010 | Unknown UoM | 0 |

## Drift waterfall

| Status | Total abs drift |
|---|---|
| EXPLAINED | 0 |
| EXPLAINED_PENDING | 12 |
| UNEXPLAINED | 67 |

total |drift| 79, explained 0, pending 12, unexplained 67

REC005 keys are not in the waterfall. They show a suspected UoM scale error.

## Top 10 UNEXPLAINED

| Key | WMS | ERP | Drift | Residual |
|---|---|---|---|---|
| MIX-1/W1/L1 | 500 | 450 | 50 | 50 |
| MIX-3/W1/L1 | 40 | 28 | 12 | -12 |
| MIX-6/W1/L1 | -2 | 3 | -5 | -5 |

## Key table

| Key | WMS | ERP | Drift | Tol | Status | Rules |
|---|---|---|---|---|---|---|
| MIX-1/W1/L1 | 500 | 450 | 50 | 3 | UNEXPLAINED | REC003 |
| MIX-2/W1/L1 | 100 | 88 | 12 | 1 | EXPLAINED_PENDING | REC003 |
| MIX-3/W1/L1 | 40 | 28 | 12 | 1 | UNEXPLAINED | REC006, REC003 |
| MIX-4/W1/L1 | 24 | 2 | 22 | 1 |  | REC005 |
| MIX-5/W1/L1 | 300 | 300 | 0 | 2 |  |  |
| MIX-6/W1/L1 | -2 | 3 | -5 | 1 | UNEXPLAINED | REC009, REC003 |
| MIX-7/W1/L2 | 5 |  |  | 1 |  | REC001 |
