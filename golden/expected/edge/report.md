# Inventory reconciliation report

```
Warehouses: W1, W2
as_of WMS 2026-03-02T06:00:00Z, ERP 2026-03-02T12:00:00Z
Tolerance: pct 0.005, abs 1, skew 6 h, grace 24 h
```

## Summary by rule

| Rule | Name | Count |
|---|---|---|
| REC001 | WMS only | 0 |
| REC002 | ERP only | 1 |
| REC003 | Drift | 3 |
| REC004 | UoM label differs | 1 |
| REC005 | Suspected UoM scale | 0 |
| REC006 | Double-posted adjustment | 0 |
| REC007 | Unmatched adjustment | 1 |
| REC008 | As-of skew | 0 |
| REC009 | Negative on hand | 1 |
| REC010 | Unknown UoM | 1 |

## Drift waterfall

| Status | Total abs drift |
|---|---|
| EXPLAINED | 10 |
| EXPLAINED_PENDING | 0 |
| UNEXPLAINED | 12 |

total |drift| 22, explained 10, pending 0, unexplained 12

REC005 keys are not in the waterfall. They show a suspected UoM scale error.

## Top 10 UNEXPLAINED

| Key | WMS | ERP | Drift | Residual |
|---|---|---|---|---|
| EDGE-9/W1/L1 | 20 | 30 | -10 | -10 |
| EDGE-11/W2/L1 | 9 | 11 | -2 | -2 |

## Key table

| Key | WMS | ERP | Drift | Tol | Status | Rules |
|---|---|---|---|---|---|---|
| EDGE-1/W1/L1 | 10.75 | 10.75 | 0 | 1 |  |  |
| EDGE-10/W1/L1 | 200 | 190 | 10 | 1 | EXPLAINED | REC007, REC003 |
| EDGE-11/W2/L1 | 9 | 11 | -2 | 1 | UNEXPLAINED | REC003 |
| EDGE-12/W1/L1 |  | 5 |  | 1 |  | REC002 |
| EDGE-2/W1/- | 7 | 7 | 0 | 1 |  |  |
| EDGE-3/W1/L1 | 1000 | 1005 | -5 | 6 |  |  |
| EDGE-4/W1/L1 | 100 | 100 | 0 | 1 |  |  |
| EDGE-5/W1/L1 | 0 |  |  | 1 |  |  |
| EDGE-7/W1/L,1 | -4 | -4 | 0 | 1 |  | REC009 |
| EDGE-8/W1/L1 | 125 | 125 | 0 | 1 |  | REC004 |
| EDGE-9/W1/L1 | 20 | 30 | -10 | 1 | UNEXPLAINED | REC003 |
