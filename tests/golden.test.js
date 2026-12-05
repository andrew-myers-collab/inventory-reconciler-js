"use strict";
// Each golden case is made by the original tool. The port output must be equal.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { GOLDEN, readText, run, tempDir } = require("./helpers");

const cases = JSON.parse(fs.readFileSync(path.join(GOLDEN, "cases.json"), "utf8"));

const FILE_OPTIONS = { "--wms-stock": "wms_stock.csv", "--erp-stock": "erp_stock.csv",
  "--wms-adj": "wms_adj.csv", "--erp-adj": "erp_adj.csv", "--uom": "uom_factors.csv" };

for (const c of cases) {
  test(`golden case ${c.name}`, () => {
    const inDir = path.join(GOLDEN, c.input_dir);
    const outDir = path.join(tempDir(), "out");
    const argv = ["reconcile"];
    for (const [opt, file] of Object.entries(FILE_OPTIONS)) argv.push(opt, path.join(inDir, file));
    argv.push(...c.args.map((a) => (a.endsWith(".csv") ? path.join(inDir, a) : a)), "--out", outDir);
    const res = run(argv);
    const exp = path.join(GOLDEN, "expected", c.name);
    assert.equal(res.code, c.exit_code);
    assert.equal(res.code, Number(readText(path.join(exp, "exit_code.txt"))));
    assert.equal(res.out.split("\nFiles written:")[0].trimEnd() + "\n", readText(path.join(exp, "summary.txt")));
    for (const file of ["findings.json", "findings.csv", "report.md"]) {
      assert.equal(readText(path.join(outDir, file)), readText(path.join(exp, file)), file);
    }
  });
}

test("golden set has the three required kinds of case", () => {
  const names = cases.map((c) => c.name);
  assert.ok(names.includes("clean") && names.includes("demo_base") && names.includes("edge"));
  assert.ok(cases.length >= 3);
});
