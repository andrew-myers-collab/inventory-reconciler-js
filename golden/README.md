# Golden files

Each case in `cases.json` was made by running the original tool (`inventory-reconciler`, Python) on the inputs
named by `input_dir`, with the options in `args`. The files in `expected/<case>/` are its real output:

- `findings.json`, `findings.csv`, `report.md`: the report files, with line ends changed to LF.
- `summary.txt`: the console summary, cut before the "Files written:" list (the port writes no `recon.db`).
- `exit_code.txt`: the exit code.

| Case | Inputs | Purpose |
|---|---|---|
| demo_base | `../samples/base` | The planted sample: every base rule. |
| demo_extended | `../samples/extended` | All four options on: alias, cost, tolerance file, lot rollup. |
| clean | `clean` | No finding; exit code 0. |
| edge | `edge` | Edge inputs: tolerance equals drift, blank lot, exponent and padded numbers, time zones, fractional seconds, an adjustment at the grace limit, excluded UoM rows, a quoted comma in a lot, CRLF line ends. |
| mixed | `mixed` | Small mix of drift, double post, pending adjustment, and scale errors. |
| mixed_tuned | `mixed` | Same inputs with changed tolerance, skew, and grace options. |
| base_tuned | `../samples/base` | Planted sample with changed tolerance, skew, and grace options. |
| extended_cost_only | `../samples/extended` | Only `--cost`: REC012 and the value columns. |
| extended_rollup_alias | `../samples/extended` | `--alias` and `--lot-rollup` without cost. |

Inputs under `samples/` come from `generate-sample` of the original (seed 42). The tests also check that the
port writes the same sample files.
