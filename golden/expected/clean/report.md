# Inventory reconciliation report

```
Warehouses: W1, W2
as_of WMS 2026-03-02T06:00:00Z, ERP 2026-03-02T09:00:00Z
Tolerance: pct 0.005, abs 1, skew 6 h, grace 24 h
```

## Summary by rule

| Rule | Name | Count |
|---|---|---|
| REC001 | WMS only | 0 |
| REC002 | ERP only | 0 |
| REC003 | Drift | 0 |
| REC004 | UoM label differs | 1 |
| REC005 | Suspected UoM scale | 0 |
| REC006 | Double-posted adjustment | 0 |
| REC007 | Unmatched adjustment | 0 |
| REC008 | As-of skew | 0 |
| REC009 | Negative on hand | 0 |
| REC010 | Unknown UoM | 0 |

## Drift waterfall

| Status | Total abs drift |
|---|---|
| EXPLAINED | 0 |
| EXPLAINED_PENDING | 0 |
| UNEXPLAINED | 0 |

total |drift| 0, explained 0, pending 0, unexplained 0

REC005 keys are not in the waterfall. They show a suspected UoM scale error.

## Top 10 UNEXPLAINED

| Key | WMS | ERP | Drift | Residual |
|---|---|---|---|---|

## Key table

| Key | WMS | ERP | Drift | Tol | Status | Rules |
|---|---|---|---|---|---|---|
| CLN-1/W1/L1 | 100 | 100 | 0 | 1 |  |  |
| CLN-2/W1/L1 | 50 | 50 | 0 | 1 |  |  |
| CLN-3/W2/- | 144 | 144 | 0 | 1 |  | REC004 |
| CLN-4/W1/L9 | 1000 | 1004 | -4 | 6 |  |  |
