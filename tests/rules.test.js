"use strict";
// One or more tests per rule ID: it fires, and it does not fire.
const test = require("node:test");
const assert = require("node:assert/strict");
const { reconcileFixture, rulesOf, W, E } = require("./helpers");

const w = (item, qty, uom = "EA", lot = "L1", wh = "W1", t = W) => `${item},${wh},${lot},${qty},${uom},${t}`;
const find = (res, rule) => res.findings.filter((f) => f.rule === rule);

test("REC001 fires for a key in WMS only", () => {
  const res = reconcileFixture({ "wms_stock.csv": [w("A", 50)], "erp_stock.csv": [] });
  assert.deepEqual(rulesOf(res), ["REC001"]);
  assert.equal(find(res, "REC001")[0].severity, "high");
  assert.equal(find(res, "REC001")[0].message, "Key is in WMS only");
  assert.equal(res.code, 1);
});

test("REC001 does not fire for a zero quantity", () => {
  const res = reconcileFixture({ "wms_stock.csv": [w("A", 0)], "erp_stock.csv": [] });
  assert.deepEqual(rulesOf(res), []);
  assert.equal(res.code, 0);
});

test("REC002 fires for a key in ERP only, and not for zero", () => {
  const hit = reconcileFixture({ "erp_stock.csv": [w("A", 7, "EA", "L1", "W1", E)] });
  assert.deepEqual(rulesOf(hit), ["REC002"]);
  const none = reconcileFixture({ "erp_stock.csv": [w("A", 0, "EA", "L1", "W1", E)] });
  assert.deepEqual(rulesOf(none), []);
});

test("REC003 does not fire when drift equals the tolerance, and fires one above", () => {
  const equal = reconcileFixture({ "wms_stock.csv": [w("A", 1000)], "erp_stock.csv": [w("A", 995, "EA", "L1", "W1", E)] });
  assert.deepEqual(rulesOf(equal), []);
  const above = reconcileFixture({ "wms_stock.csv": [w("A", 1000)], "erp_stock.csv": [w("A", 994, "EA", "L1", "W1", E)] });
  assert.deepEqual(rulesOf(above), ["REC003"]);
  assert.equal(above.findings[0].status, "UNEXPLAINED");
  assert.equal(above.findings[0].message, "WMS 1000 vs ERP 994, drift 6, residual 6");
});

test("REC003 severity follows the share of drift: high, medium, low", () => {
  const res = reconcileFixture({
    "wms_stock.csv": [w("H", 100), w("M", 1000), w("L", 10000)],
    "erp_stock.csv": [w("H", 95, "EA", "L1", "W1", E), w("M", 990, "EA", "L1", "W1", E), w("L", 9930, "EA", "L1", "W1", E)],
  });
  const sev = Object.fromEntries(find(res, "REC003").map((f) => [f.item, f.severity]));
  assert.deepEqual(sev, { H: "high", M: "medium", L: "low" });
});

test("REC004 fires when UoM labels differ, with exit code 0 for this info finding alone", () => {
  const res = reconcileFixture({
    "wms_stock.csv": [w("A", 5, "CS")], "erp_stock.csv": [w("A", 60, "EA", "L1", "W1", E)],
    "uom_factors.csv": ["A,CS,12"],
  });
  assert.deepEqual(rulesOf(res), ["REC004"]);
  assert.equal(res.findings[0].message, "UoM labels differ: WMS ['CS'], ERP ['EA']");
  assert.equal(res.code, 0);
});

test("REC004 does not fire when the labels match", () => {
  const res = reconcileFixture({ "wms_stock.csv": [w("A", 5)], "erp_stock.csv": [w("A", 5, "EA", "L1", "W1", E)] });
  assert.deepEqual(rulesOf(res), []);
});

test("REC005 fires for a UoM scale error and replaces REC003", () => {
  const res = reconcileFixture({
    "wms_stock.csv": [w("A", 12)], "erp_stock.csv": [w("A", 144, "EA", "L1", "W1", E)],
    "uom_factors.csv": ["A,CS,12"],
  });
  assert.deepEqual(rulesOf(res), ["REC005"]);
  assert.equal(res.findings[0].message, "Quantities match after a factor of 12");
});

test("REC005 does not fire without a factor row", () => {
  const res = reconcileFixture({ "wms_stock.csv": [w("A", 12)], "erp_stock.csv": [w("A", 144, "EA", "L1", "W1", E)] });
  assert.deepEqual(rulesOf(res), ["REC003"]);
});

test("REC006 fires for a double post and explains the drift", () => {
  const adj = (id, sys) => `${id},A,W1,L1,12,EA,X,2026-02-27T06:00:00Z,R1`;
  const res = reconcileFixture({
    "wms_stock.csv": [w("A", 112)], "erp_stock.csv": [w("A", 100, "EA", "L1", "W1", E)],
    "wms_adj.csv": [adj("A1"), adj("A2")], "erp_adj.csv": [adj("T1")],
  });
  assert.deepEqual(rulesOf(res), ["REC003", "REC006"]);
  assert.equal(res.findings[0].status, "EXPLAINED");
  assert.equal(res.findings[1].message, "WMS adjustment ref R1 posted 2 times, delta 12, surplus 12");
});

test("REC006 does not fire for one posting", () => {
  const res = reconcileFixture({
    "wms_stock.csv": [w("A", 100)], "erp_stock.csv": [w("A", 100, "EA", "L1", "W1", E)],
    "wms_adj.csv": ["A1,A,W1,L1,12,EA,X,2026-02-27T06:00:00Z,R1"],
    "erp_adj.csv": ["T1,A,W1,L1,12,EA,X,2026-02-27T06:00:00Z,R1"],
  });
  assert.deepEqual(rulesOf(res), []);
});

test("REC007 fires for an old adjustment with no match", () => {
  const res = reconcileFixture({
    "wms_stock.csv": [w("A", 115)], "erp_stock.csv": [w("A", 100, "EA", "L1", "W1", E)],
    "wms_adj.csv": ["A1,A,W1,L1,15,EA,X,2026-02-27T06:00:00Z,R9"],
  });
  assert.deepEqual(rulesOf(res), ["REC003", "REC007"]);
  assert.equal(res.findings[0].status, "EXPLAINED");
  assert.equal(res.findings[1].message, "WMS adjustment A1 ref R9 delta 15 has no match in ERP");
});

test("REC007 does not fire for a recent adjustment: the key is EXPLAINED_PENDING", () => {
  const res = reconcileFixture({
    "wms_stock.csv": [w("A", 107)], "erp_stock.csv": [w("A", 100, "EA", "L1", "W1", E)],
    "wms_adj.csv": ["A1,A,W1,L1,7,EA,X,2026-03-02T00:00:00Z,R9"],
  });
  assert.deepEqual(rulesOf(res), ["REC003"]);
  assert.equal(res.findings[0].status, "EXPLAINED_PENDING");
});

test("REC008 fires above the skew limit and not at the limit", () => {
  const late = reconcileFixture({ "wms_stock.csv": [w("A", 1)], "erp_stock.csv": [w("A", 1, "EA", "L1", "W1", "2026-03-02T12:00:01Z")] });
  assert.deepEqual(rulesOf(late), ["REC008"]);
  assert.equal(late.findings[0].message, "Stock files differ by 6 h (limit 6 h)");
  const atLimit = reconcileFixture({ "wms_stock.csv": [w("A", 1)], "erp_stock.csv": [w("A", 1, "EA", "L1", "W1", "2026-03-02T12:00:00Z")] });
  assert.deepEqual(rulesOf(atLimit), []);
});

test("REC009 fires for a negative quantity on either side", () => {
  const res = reconcileFixture({ "wms_stock.csv": [w("A", -3)], "erp_stock.csv": [w("A", -3, "EA", "L1", "W1", E)] });
  assert.deepEqual(rulesOf(res), ["REC009"]);
  assert.equal(res.code, 1);
});

test("REC010 fires for an unknown UoM and excludes the row", () => {
  const res = reconcileFixture({ "wms_stock.csv": [w("A", 2, "PLT"), w("A", 10, "EA", "L2")], "erp_stock.csv": [w("A", 10, "EA", "L2", "W1", E)] });
  assert.deepEqual(rulesOf(res), ["REC010"]);
  assert.equal(res.findings[0].message, "UoM has no factor row; row excluded from the comparison");
});

test("REC011 fires once per canonical key when an alias applies", () => {
  const res = reconcileFixture(
    { "wms_stock.csv": [w("A-OLD", 5)], "erp_stock.csv": [w("A", 5, "EA", "L1", "W1", E)] },
    ["--alias", "@alias.csv"], { "alias.csv": "alias,item,source\nA-OLD,A,wms\n" });
  assert.equal(res.code, 0);
  assert.match(res.out, /REC011 +Item alias applied +1\n/);
  assert.equal(res.findings[0].message, "alias A-OLD applied on WMS");
});

test("REC011 to REC013 stay out of the rule table without their option", () => {
  const res = reconcileFixture({ "wms_stock.csv": [w("A", 5)], "erp_stock.csv": [w("A", 5, "EA", "L1", "W1", E)] });
  assert.doesNotMatch(res.out, /REC01[123]/);
});

test("REC013 fires when lot drifts cancel inside one item and warehouse", () => {
  const res = reconcileFixture({
    "wms_stock.csv": [w("A", 100, "EA", "L01"), w("A", 20, "EA", "L02")],
    "erp_stock.csv": [w("A", 60, "EA", "L01", "W1", E), w("A", 60, "EA", "L02", "W1", E)],
  }, ["--lot-rollup"]);
  const hit = find(res, "REC013");
  assert.equal(hit.length, 1);
  assert.equal(hit[0].status, "RELOT_SUSPECTED");
  assert.equal(hit[0].message, "Lot drifts net to 0 in the group: L01 +40, L02 -40");
});

test("REC013 does not fire when the lot drifts do not cancel", () => {
  const res = reconcileFixture({
    "wms_stock.csv": [w("A", 100, "EA", "L01"), w("A", 20, "EA", "L02")],
    "erp_stock.csv": [w("A", 60, "EA", "L01", "W1", E), w("A", 30, "EA", "L02", "W1", E)],
  }, ["--lot-rollup"]);
  assert.equal(find(res, "REC013").length, 0);
});

test("a wider per-item tolerance silences REC003, and the message marks narrow ones", () => {
  const res = reconcileFixture(
    { "wms_stock.csv": [w("A", 1000), w("B", 100)],
      "erp_stock.csv": [w("A", 1010, "EA", "L1", "W1", E), w("B", 101, "EA", "L1", "W1", E)] },
    ["--tol-file", "@tol.csv"], { "tol.csv": "item,pct_tol,abs_tol\nA,0.02,\nB,0,0\n" });
  assert.equal(res.code, 1);
  assert.equal(res.findings.length, 1);
  assert.equal(res.findings[0].item, "B");
  assert.match(res.findings[0].message, /\(item tolerance\)$/);
});

test("--cost adds value columns, REC012 for an item with no cost row, and a Value line", () => {
  const res = reconcileFixture(
    { "wms_stock.csv": [w("A", 100), w("B", 100)],
      "erp_stock.csv": [w("A", 80, "EA", "L1", "W1", E), w("B", 80, "EA", "L1", "W1", E)] },
    ["--cost", "@cost.csv"], { "cost.csv": "item,unit_cost_base,currency\nA,2.5,usd\n" });
  assert.match(res.out, /Value: total 50\.00, explained 0\.00, pending 0\.00, unexplained 50\.00 USD/);
  const a = res.findings.find((f) => f.rule === "REC003" && f.item === "A");
  assert.deepEqual([a.unit_cost, a.value], ["2.5", "50.00"]);
  assert.equal(find(res, "REC012").length, 1);
  assert.equal(find(res, "REC012")[0].item, "B");
});
