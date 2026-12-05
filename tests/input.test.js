"use strict";
// Input and option errors: each gives exit code 2 and "error: <text>" on stderr.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { run, reconcileFixture, fixture, tempDir, W, E } = require("./helpers");

const good = { "wms_stock.csv": [`A,W1,L1,5,EA,${W}`], "erp_stock.csv": [`A,W1,L1,5,EA,${E}`] };

test("missing input file gives exit code 2", () => {
  const dir = fixture(good);
  const res = run(["reconcile", "--wms-stock", path.join(dir, "nope.csv"), "--erp-stock", path.join(dir, "erp_stock.csv"),
    "--wms-adj", path.join(dir, "wms_adj.csv"), "--erp-adj", path.join(dir, "erp_adj.csv"),
    "--uom", path.join(dir, "uom_factors.csv"), "--out", path.join(dir, "o")]);
  assert.equal(res.code, 2);
  assert.match(res.err, /^error: cannot read file .*nope\.csv\n$/);
  assert.equal(res.out, "");
});

test("empty file gives a missing column error", () => {
  const dir = fixture(good);
  fs.writeFileSync(path.join(dir, "wms_stock.csv"), "");
  const res = run(["reconcile", "--wms-stock", path.join(dir, "wms_stock.csv"), "--erp-stock", path.join(dir, "erp_stock.csv"),
    "--wms-adj", path.join(dir, "wms_adj.csv"), "--erp-adj", path.join(dir, "erp_adj.csv"),
    "--uom", path.join(dir, "uom_factors.csv"), "--out", path.join(dir, "o")]);
  assert.equal(res.code, 2);
  assert.match(res.err, /missing column 'sku'/);
});

test("bad quantity names the line and the text", () => {
  const res = reconcileFixture({ ...good, "wms_stock.csv": [`A,W1,L1,5,EA,${W}`, `B,W1,L1,abc,EA,${W}`] });
  assert.equal(res.code, 2);
  assert.match(res.err, /wms_stock\.csv line 3: bad number 'abc'/);
});

test("bad timestamp gives exit code 2", () => {
  const res = reconcileFixture({ ...good, "erp_stock.csv": ["A,W1,L1,5,EA,not-a-date"] });
  assert.equal(res.code, 2);
  assert.match(res.err, /bad timestamp 'not-a-date'/);
});

test("impossible calendar date gives exit code 2", () => {
  const res = reconcileFixture({ ...good, "erp_stock.csv": ["A,W1,L1,5,EA,2026-02-30T00:00:00Z"] });
  assert.equal(res.code, 2);
});

test("NaN and Infinity are bad numbers", () => {
  for (const text of ["NaN", "Infinity"]) {
    const res = reconcileFixture({ ...good, "wms_stock.csv": [`A,W1,L1,${text},EA,${W}`] });
    assert.equal(res.code, 2, text);
  }
});

test("a UoM factor of zero gives exit code 2", () => {
  const res = reconcileFixture({ ...good, "uom_factors.csv": ["A,CS,0"] });
  assert.equal(res.code, 2);
  assert.match(res.err, /factor must be above zero/);
});

test("wrong --format value gives exit code 2", () => {
  const res = reconcileFixture(good, ["--format", "xml"]);
  assert.equal(res.code, 2);
  assert.match(res.err, /invalid choice: 'xml'/);
});

test("unknown option, missing option, and bad number option give exit code 2", () => {
  assert.equal(reconcileFixture(good, ["--bogus", "1"]).code, 2);
  assert.equal(reconcileFixture(good, ["--pct-tol", "x"]).code, 2);
  assert.equal(run(["reconcile", "--out", tempDir()]).code, 2);
  assert.equal(run([]).code, 2);
  assert.equal(run(["frobnicate"]).code, 2);
});

test("option value forms: --opt=value, unique prefix, and a negative number", () => {
  assert.equal(reconcileFixture(good, ["--pct-tol=0.01"]).code, 0);
  assert.equal(reconcileFixture(good, ["--grace", "10"]).code, 0);
  assert.equal(reconcileFixture(good, ["--abs-tol", "-1"]).code, 0);
});

test("alias file errors: chain, clash, blank, and bad source", () => {
  const cases = {
    "A,B,both\nB,C,both\n": /is also an item \(chain\)/,
    "A,B,wms\nA,C,wms\n": /maps to two items for wms/,
    ",B,wms\n": /must not be blank/,
    "A,B,sideways\n": /source must be wms, erp, or both/,
  };
  for (const [body, re] of Object.entries(cases)) {
    const res = reconcileFixture(good, ["--alias", "@a.csv"], { "a.csv": "alias,item,source\n" + body });
    assert.equal(res.code, 2, body);
    assert.match(res.err, re);
  }
});

test("cost file errors: negative cost and mixed currency", () => {
  const neg = reconcileFixture(good, ["--cost", "@c.csv"], { "c.csv": "item,unit_cost_base,currency\nA,-1,USD\n" });
  assert.equal(neg.code, 2);
  assert.match(neg.err, /cost must be 0 or more/);
  const mixed = reconcileFixture(good, ["--cost", "@c.csv"], { "c.csv": "item,unit_cost_base,currency\nA,1,USD\nB,1,EUR\n" });
  assert.equal(mixed.code, 2);
  assert.match(mixed.err, /currency differs between rows/);
});

test("tolerance file errors: negative value", () => {
  const res = reconcileFixture(good, ["--tol-file", "@t.csv"], { "t.csv": "item,pct_tol,abs_tol\nA,-0.1,\n" });
  assert.equal(res.code, 2);
  assert.match(res.err, /pct_tol must be 0 or more/);
});

test("a file with a BOM, CRLF line ends, and blank lines still loads", () => {
  const dir = fixture(good);
  const text = "﻿sku,warehouse,lot,qty,uom,as_of\r\n\r\nA,W1,L1,5,EA," + W + "\r\n";
  fs.writeFileSync(path.join(dir, "wms_stock.csv"), text);
  const res = run(["reconcile", "--wms-stock", path.join(dir, "wms_stock.csv"), "--erp-stock", path.join(dir, "erp_stock.csv"),
    "--wms-adj", path.join(dir, "wms_adj.csv"), "--erp-adj", path.join(dir, "erp_adj.csv"),
    "--uom", path.join(dir, "uom_factors.csv"), "--out", path.join(dir, "o")]);
  assert.equal(res.code, 0);
});

test("--format csv writes only findings.csv", () => {
  const res = reconcileFixture(good, ["--format", "csv"]);
  assert.deepEqual(fs.readdirSync(res.outDir).sort(), ["findings.csv"]);
});
