# inventory-reconciler-js

[![ci](https://github.com/andrew-myers-collab/inventory-reconciler-js/actions/workflows/ci.yml/badge.svg)](https://github.com/andrew-myers-collab/inventory-reconciler-js/actions/workflows/ci.yml)

Warehouse and ERP stock files drift apart because of timing, double-posted adjustments, and unit-of-measure (UoM) errors. This tool compares both exports per item, warehouse, and lot, and explains each difference with a fixed rule order. It reads files only. It never writes to any system. This is a JavaScript (Node) port of `inventory-reconciler` (Python): same rules, same rounding, same exit codes, and the same results on the same data. A reader can compare the two implementations.

## Quick start

Node 20 or newer (built and tested here with Node 22). No dependencies.

```
node bin/cli.js demo
node bin/cli.js demo --extended
node bin/cli.js generate-sample --out data [--extended]
node --test
```

`demo` writes everything to `./demo_out`. It exits with code 1 because the sample data contains planted problems. `demo --extended` also turns on the four options in the section "Optional features" and prints the extra lines. It exits with code 1 as well.

To reconcile your own files:

```
node bin/cli.js reconcile --wms-stock wms_stock.csv --erp-stock erp_stock.csv \
  --wms-adj wms_adj.csv --erp-adj erp_adj.csv --uom uom_factors.csv --out out \
  [--pct-tol 0.005] [--abs-tol 1] [--skew-hours 6] [--grace-hours 24] [--format md|csv|json|all] \
  [--alias alias.csv] [--cost cost.csv] [--tol-file tol_overrides.csv] [--lot-rollup]
```

Output in `--out`: `report.md`, `findings.csv`, `findings.json`. Exit codes: 0 = clean, 1 = at least one UNEXPLAINED drift, REC001, REC002, or a high or medium finding, 2 = input or usage error (message on stderr as `error: <text>`).

## Sample output

Real output of `node bin/cli.js demo`:

```
Warehouses: W1, W2
as_of WMS 2026-03-02T06:00:00Z, ERP 2026-03-02T15:00:00Z
Tolerance: pct 0.005, abs 1, skew 6 h, grace 24 h

Rule    Name                         Count
REC001  WMS only                         6
REC002  ERP only                         4
REC003  Drift                           19
REC004  UoM label differs                5
REC005  Suspected UoM scale              4
REC006  Double-posted adjustment         5
REC007  Unmatched adjustment             4
REC008  As-of skew                       1
REC009  Negative on hand                 2
REC010  Unknown UoM                      3

total |drift| 210, explained 101, pending 12, unexplained 97

Top 5 UNEXPLAINED keys:
  DEMO-1015/W1/L01: WMS 100, ERP 80, drift 20
  DEMO-1029/W2/L01: WMS 100, ERP 80, drift 20
  DEMO-1027/W2/L02: WMS 400, ERP 388, drift 12
  DEMO-1042/W2/L01: WMS 400, ERP 388, drift 12
  DEMO-1048/W2/L02: WMS 400, ERP 388, drift 12

Files written:
  demo_out/findings.csv
  demo_out/findings.json
  demo_out/report.md

exit code 1
```

With `demo --extended`, three more rule rows appear (REC011 count 2, REC012 count 1, REC013 count 2) and this line:

```
Value: total 2539.63, explained 99.25, pending 20.50, unexplained 135.63 USD
```

## Input files

UTF-8 CSV with a header. Timestamps are ISO 8601 UTC.

| File | Columns |
|---|---|
| wms_stock.csv | sku, warehouse, lot, qty, uom, as_of |
| erp_stock.csv | item, warehouse, lot, qty, uom, as_of |
| wms_adj.csv | adj_id, sku, warehouse, lot, qty_delta, uom, reason, posted_at, ref |
| erp_adj.csv | txn_id, item, warehouse, lot, qty_delta, uom, reason_code, posted_at, ref |
| uom_factors.csv | item, uom, base_per_uom |

Optional files: `alias.csv` (alias, item, source), `cost.csv` (item, unit_cost_base, currency), and `tol_overrides.csv` (item, pct_tol, abs_tol).

The key is item, warehouse, and lot. Item and warehouse are trimmed and upper-cased. Lot is trimmed. A blank lot is a valid key. Rows with the same key in one stock file are summed after conversion.

## Rules

The tool runs the rules in this order: REC010, REC001, REC002, REC009, REC004, REC005, REC006, REC007, REC003, REC008, then REC011, REC013, and REC012 when their option is on. REC011 to REC013 appear in the rule table only when their option is on.

| Rule | Name | Severity | Fires when |
|---|---|---|---|
| REC001 | WMS only | high | Key is in WMS, not in ERP, and the quantity is not zero |
| REC002 | ERP only | high | Mirror of REC001 |
| REC003 | Drift | by size | Key is in both, abs(w - e) is above tolerance, and REC005 did not fire. Status: EXPLAINED, EXPLAINED_PENDING, or UNEXPLAINED |
| REC004 | UoM label differs | info | Key is in both and the set of UoM labels differs, even when quantities match |
| REC005 | Suspected UoM scale | high | One side times a factor above 1 for that item equals the other side, inside tolerance. Replaces REC003 for the key |
| REC006 | Double-posted adjustment | medium | One file has the same key, ref, and base delta two or more times |
| REC007 | Unmatched adjustment | medium | An adjustment has no match in the other system and is older than the grace window. A newer one is PENDING and fires no finding |
| REC008 | As-of skew | low | The latest as_of of the two stock files differs by more than `--skew-hours` |
| REC009 | Negative on hand | medium | Either system shows a negative quantity |
| REC010 | Unknown UoM | medium | A stock row has a UoM other than EA and no factor row. The row is excluded |
| REC011 | Item alias applied | info | `--alias` only. An alias changed the item code of a stock or adjustment row |
| REC012 | No cost row | low | `--cost` only. An item has a REC001, REC002, REC003, or REC005 finding and no cost row |
| REC013 | Re-lot suspected | medium | `--lot-rollup` only. Lot drifts of opposite sign cancel inside one item and warehouse. Status RELOT_SUSPECTED |

REC003 explanation: `explained = (WMS double-post surplus - ERP double-post surplus) + unmatched WMS deltas - unmatched ERP deltas`. `residual = drift - explained`. The status is EXPLAINED when the residual is inside tolerance and an adjustment contributed. It is EXPLAINED_PENDING when only PENDING adjustments contributed. Otherwise it is UNEXPLAINED.

## Optional features

With no option, the output has no new columns, lines, or rules. Quantity and money math are exact decimal. Money shows with 2 decimals, half up.

- `--alias alias.csv`: columns `alias,item,source` (`wms`, `erp`, `both`, or blank for both). One level only. A chain, a clash, a blank cell, or a bad source exits with code 2.
- `--cost cost.csv`: columns `item,unit_cost_base,currency`. Adds `unit_cost` and `value` columns and a `Value:` line.
- `--lot-rollup`: REC013.
- `--tol-file tol_overrides.csv`: columns `item,pct_tol,abs_tol`. A blank cell keeps the global value.

Tolerance in base units: `max(abs_tol, ceil(pct_tol * max(abs(w), abs(e))))`. A drift equal to tolerance does not fire. Displayed numbers round half up to 3 decimals. Stored values are exact.

## Design notes

- Exact decimals: stock files hold decimal quantities, and binary floats would create false drift near the tolerance edge. `src/decimal.js` is a small decimal type over `BigInt` (coefficient and exponent) that follows the exponent rules of Python's `decimal`, so text such as `125.0` or `0.0` in the reports is the same in both ports.
- The full outer join of the two sides is a `Map` merge. The original builds it in SQLite, which has no FULL JOIN.
- `src/pyrandom.js` is a Mersenne Twister with the integer methods of Python's `random`. `generate-sample` and `demo` write the same sample files as the original from the same seed, and a test checks this.
- Rule order is the same as the original: structural rules first, adjustment rules before drift (REC003 needs their results), REC005 before REC003.
- Layout: `src/loader.js` (CSV input), `src/engine.js` (rules), `src/report.js` (files and summary), `src/cli.js` (commands).

## Differences from the original

- No SQLite database. The original writes `recon.db`. The port has no dependency and writes none, so the "Files written" list has three files, not four. The `key_compare` and `finding` tables are not available.
- `report.md` and `findings.json` always use LF. The original uses CRLF on Windows. Tests compare with line ends normalized.
- Python unit tests are not ported. The tests are new: golden cases made by the original, rule tests, input tests, and unit tests.
- Number text uses exact decimals. The original works to 28 significant digits. Inputs with more digits can differ.
- A negative zero (`-0`) reads as `0`.
- Timestamps: the port reads ISO 8601 extended forms (date, optional time, optional fraction, `Z` or offset). The original also accepts basic forms and week dates that Python 3.12+ allows.
- Where the original stops with a Python traceback (missing cost, alias, or tolerance file; a CSV row with too few fields for a text column), the port gives exit code 2 with `error: <text>` or reads the missing cell as blank.
- Usage errors: the exit code is 2 as in the original. The wording of the message differs from `argparse`.
- No HTML, SVG, or web output exists in the original, so none was left out.

## Limits

- No fuzzy item matching. Keys must match after trim and upper-case, or through a pair in the alias file (one level, no chains).
- No lot genealogy. `--lot-rollup` only flags lot drifts that cancel inside one item and warehouse.
- Cost is one unit cost per item in one currency. There is no currency conversion. Values are not accounting values.
- Stock `as_of` is one value per file (the latest row). The grace window uses the earlier of the two file `as_of` values.
- The tool checks stock files. It makes no claim of compliance with any rule or standard.
- The tool has not run on real exports.

All data is synthetic.

## License

MIT. See [LICENSE](LICENSE).
