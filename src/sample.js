"use strict";
// Generate the synthetic sample files and the planted.json answer key.
const fs = require("node:fs");
const path = require("node:path");
const { PyRandom } = require("./pyrandom");
const { formatRows } = require("./csv");

const WMS_ASOF = "2026-03-02T06:00:00Z";
const ERP_ASOF = "2026-03-02T15:00:00Z";
const OLD_WMS = "2026-02-27T06:00:00Z"; // 3 days before the as_of of the files
const OLD_ERP = "2026-02-27T15:00:00Z";
const PENDING = "2026-03-02T00:00:00Z"; // 6 h before the earlier as_of

// Text of a cost like Python prints a float: 1 becomes "1.0".
const floatText = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

function generate(outDir, seed = 42, extended = false) {
  const rng = new PyRandom(seed);
  const keys = [];
  for (let i = 0; i < 50; i++) {
    for (const w of ["W1", "W2"]) {
      for (const lot of ["L01", "L02"]) keys.push([`DEMO-${1001 + i}`, w, lot]);
    }
  }
  rng.shuffle(keys);
  let used = 0;
  const take = (n) => keys.slice(used, (used += n));

  const wms = [];
  const erp = [];
  const wadj = [];
  const eadj = [];
  const counter = { ref: 0, w: 0, e: 0 };
  const stock = (k, wq, wu, eq, eu) => {
    if (wq !== null) wms.push([...k.slice(0, 3), wq, wu, WMS_ASOF]);
    if (eq !== null) erp.push([...k.slice(0, 3), eq, eu, ERP_ASOF]);
  };
  const adjust = (system, k, delta, when, ref) => {
    if (system === "w") {
      counter.w += 1;
      wadj.push([`A${String(counter.w).padStart(4, "0")}`, ...k, delta, "EA", "COUNT", when, ref]);
    } else {
      counter.e += 1;
      eadj.push([`T${String(counter.e).padStart(4, "0")}`, ...k, delta, "EA", "ADJ", when, ref]);
    }
  };
  const newRef = () => `REF-${String(++counter.ref).padStart(4, "0")}`;

  for (const k of take(147)) { // clean, equal
    const q = rng.randint(10, 500);
    stock(k, q, "EA", q, "EA");
  }
  for (const k of take(10)) { // clean, inside tolerance
    const q = rng.randint(1000, 1500);
    const sign = rng.choice([-1, 1]);
    stock(k, q, "EA", q + sign * rng.randint(1, 4), "EA");
  }
  for (const k of take(6)) stock(k, rng.randint(50, 300), "EA", null, null); // REC001
  for (const k of take(4)) stock(k, null, null, rng.randint(50, 300), "EA"); // REC002
  for (const k of take(3)) { // REC010
    const q = rng.randint(2, 20);
    stock(k, q, "PLT", q, "PLT");
  }
  const drifts = [[100, 80], [100, 80], [400, 388], [400, 388], [400, 388], [1000, 993], [1000, 993], [1000, 993]];
  take(8).forEach((k, i) => stock(k, drifts[i][0], "EA", drifts[i][1], "EA")); // unexplained drift
  take(3).forEach((k, i) => { // REC006, WMS double post
    const delta = [12, -6, 24][i];
    const base = rng.randint(100, 300);
    const ref = newRef();
    stock(k, base + delta, "EA", base, "EA");
    adjust("w", k, delta, OLD_WMS, ref);
    adjust("w", k, delta, OLD_WMS, ref);
    adjust("e", k, delta, OLD_ERP, ref);
  });
  take(2).forEach((k, i) => { // REC006, ERP double post
    const delta = [10, -8][i];
    const base = rng.randint(100, 300);
    const ref = newRef();
    stock(k, base, "EA", base + delta, "EA");
    adjust("e", k, delta, OLD_ERP, ref);
    adjust("e", k, delta, OLD_ERP, ref);
    adjust("w", k, delta, OLD_WMS, ref);
  });
  take(2).forEach((k, i) => { // REC007, WMS-only adjustment
    const delta = [15, -10][i];
    const base = rng.randint(100, 300);
    stock(k, base + delta, "EA", base, "EA");
    adjust("w", k, delta, OLD_WMS, newRef());
  });
  take(2).forEach((k, i) => { // REC007, ERP-only adjustment
    const delta = [9, -7][i];
    const base = rng.randint(100, 300);
    stock(k, base, "EA", base + delta, "EA");
    adjust("e", k, delta, OLD_ERP, newRef());
  });
  const [k1, k2] = take(2); // PENDING
  let base = rng.randint(100, 300);
  stock(k1, base + 7, "EA", base, "EA");
  adjust("w", k1, 7, PENDING, newRef());
  base = rng.randint(100, 300);
  stock(k2, base, "EA", base + 5, "EA");
  adjust("e", k2, 5, PENDING, newRef());
  for (const k of take(5)) stock(k, 5, "CS", 60, "EA"); // REC004
  for (const k of take(4)) stock(k, 12, "EA", 144, "EA"); // REC005
  for (const k of take(2)) stock(k, -3, "EA", -3, "EA"); // REC009

  if (extended) {
    // Extra rows use item codes DEMO-2001 and up. They never touch the base keys.
    wms.push(["DEMO-2001-OLD", "W1", "L01", 40, "EA", WMS_ASOF], // alias on WMS
      ["DEMO-2002", "W1", "L01", 25, "EA", WMS_ASOF], // alias on ERP
      ["DEMO-2010", "W1", "L01", 100, "EA", WMS_ASOF], // drift, no cost row
      ["DEMO-2020", "W1", "L01", 1000, "EA", WMS_ASOF], // tolerance widened
      ["DEMO-2021", "W1", "L01", 100, "EA", WMS_ASOF], // tolerance narrowed
      ["DEMO-2030", "W1", "L01", 100, "EA", WMS_ASOF], // re-lot pair
      ["DEMO-2030", "W1", "L02", 20, "EA", WMS_ASOF],
      ["DEMO-2031", "W1", "L01", 50, "EA", WMS_ASOF]); // REC001 + REC002 pair
    erp.push(["DEMO-2001", "W1", "L01", 40, "EA", ERP_ASOF],
      ["DEMO-2002-LEGACY", "W1", "L01", 25, "EA", ERP_ASOF],
      ["DEMO-2010", "W1", "L01", 80, "EA", ERP_ASOF],
      ["DEMO-2020", "W1", "L01", 1010, "EA", ERP_ASOF],
      ["DEMO-2021", "W1", "L01", 101, "EA", ERP_ASOF],
      ["DEMO-2030", "W1", "L01", 60, "EA", ERP_ASOF],
      ["DEMO-2030", "W1", "L02", 60, "EA", ERP_ASOF],
      ["DEMO-2031", "W1", "L02", 50, "EA", ERP_ASOF]);
  }

  fs.mkdirSync(outDir, { recursive: true });
  const write = (name, head, rows) => fs.writeFileSync(path.join(outDir, name), formatRows([head, ...rows]), "utf8");
  write("wms_stock.csv", ["sku", "warehouse", "lot", "qty", "uom", "as_of"], wms);
  write("erp_stock.csv", ["item", "warehouse", "lot", "qty", "uom", "as_of"], erp);
  write("wms_adj.csv", ["adj_id", "sku", "warehouse", "lot", "qty_delta", "uom", "reason", "posted_at", "ref"], wadj);
  write("erp_adj.csv", ["txn_id", "item", "warehouse", "lot", "qty_delta", "uom", "reason_code", "posted_at", "ref"], eadj);
  const items = Array.from({ length: 50 }, (_, i) => `DEMO-${1001 + i}`);
  write("uom_factors.csv", ["item", "uom", "base_per_uom"], items.map((it) => [it, "CS", 12]));

  if (extended) {
    write("alias.csv", ["alias", "item", "source"],
      [["DEMO-2001-OLD", "DEMO-2001", "wms"], ["DEMO-2002-LEGACY", "DEMO-2002", "erp"]]);
    const costs = items.map((it, i) => [it, floatText((1 + (i % 9)) * 0.25), "USD"]);
    for (const n of [2001, 2002, 2020, 2021, 2030, 2031]) costs.push([`DEMO-${n}`, "0.125", "USD"]); // none for DEMO-2010
    write("cost.csv", ["item", "unit_cost_base", "currency"], costs);
    write("tol_overrides.csv", ["item", "pct_tol", "abs_tol"], [["DEMO-2020", "0.02", ""], ["DEMO-2021", "0", "0"]]);
  }

  const planted = {
    seed,
    rules: { REC001: 6, REC002: 4, REC003: 19, REC004: 5, REC005: 4, REC006: 5, REC007: 4, REC008: 1, REC009: 2, REC010: 3 },
    statuses: { UNEXPLAINED: 8, EXPLAINED: 9, EXPLAINED_PENDING: 2 },
  };
  if (extended) {
    planted.extended = {
      rules: { REC001: 1, REC002: 1, REC003: 4, REC011: 2, REC012: 1, REC013: 2 },
      statuses: { UNEXPLAINED: 4 },
    };
  }
  fs.writeFileSync(path.join(outDir, "planted.json"), JSON.stringify(planted, null, 2), "utf8");
  return planted;
}

module.exports = { generate };
