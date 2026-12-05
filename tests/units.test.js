"use strict";
// Unit tests for the decimal, CSV, random, and sample modules.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const D = require("../src/decimal");
const { parseRecords, formatRows } = require("../src/csv");
const { PyRandom } = require("../src/pyrandom");
const { show, money, tolerance, defaultParams } = require("../src/engine");
const { toTime, isoSeconds } = require("../src/loader");
const { ROOT, readText, run, tempDir } = require("./helpers");

const d = (t) => D.parse(t);

test("decimal keeps the exponent like Python: add, subtract, multiply", () => {
  assert.equal(D.toFixed(D.add(d("1.50"), d("2"))), "3.50");
  assert.equal(D.toFixed(D.sub(d("0.1"), d("0.3"))), "-0.2");
  assert.equal(D.toFixed(D.mul(d("0.25"), d("12"))), "3.00");
  assert.equal(D.toFixed(d("1E+2")), "100");
  assert.equal(D.toString(d("0.0000001")), "1E-7");
  assert.equal(D.toString(d("0.005")), "0.005");
  assert.equal(D.parse("abc"), null);
  assert.equal(D.parse("1e"), null);
});

test("decimal rounding: half up for show and money, ceiling for tolerance", () => {
  assert.equal(show(d("2.0005")), "2.001");
  assert.equal(show(d("-2.0005")), "-2.001");
  assert.equal(show(d("-0.0004")), "0");
  assert.equal(show(d("12.500")), "12.5");
  assert.equal(money(d("1.005")), "1.01");
  assert.equal(money(d("1.50")), "1.50");
  const p = defaultParams();
  assert.equal(D.toFixed(tolerance(d("1000"), d("990"), p)), "5");
  assert.equal(D.toFixed(tolerance(d("10"), d("9"), p)), "1");
  assert.equal(D.toFixed(tolerance(d("1001"), d("1"), p)), "6");
});

test("decimal compare ignores the exponent", () => {
  assert.equal(D.cmp(d("1.0"), d("1")), 0);
  assert.equal(D.canon(d("1.0")), D.canon(d("1")));
  assert.equal(D.cmp(d("-1"), d("0.5")), -1);
});

test("CSV reader handles quotes, doubled quotes, embedded commas, and line ends", () => {
  const rows = parseRecords('a,b\r\n"x,1","he said ""hi"""\n\n,\n');
  assert.deepEqual(rows, [["a", "b"], ["x,1", 'he said "hi"'], [], ["", ""]]);
  assert.equal(formatRows([["a", "b,c", 'd"e']]), 'a,"b,c","d""e"\n');
});

test("time parser: UTC, offsets, fractions, and bad dates", () => {
  const t = (s) => toTime(s, "x");
  assert.equal(isoSeconds(t("2026-03-02T06:00:00Z")), "2026-03-02T06:00:00Z");
  assert.equal(t("2026-03-02T07:00:00+01:00"), t("2026-03-02T06:00:00Z"));
  assert.equal(t("2026-03-02T06:00:00"), t("2026-03-02T06:00:00Z"));
  assert.equal(t("2026-03-02"), t("2026-03-02T00:00:00Z"));
  assert.equal(t("2026-03-02T06:00:00.5Z") - t("2026-03-02T06:00:00Z"), 500000n);
  assert.throws(() => t("2026-13-01T00:00:00Z"));
  assert.throws(() => t("2026-03-02T24:00:00Z"));
  assert.throws(() => t("yesterday"));
});

test("PyRandom gives the values of Python random.Random(42)", () => {
  // Reference values from Python 3: random.Random(42): randint(1, 100) x3, shuffle of range(5).
  const r = new PyRandom(42);
  assert.deepEqual([r.randint(1, 100), r.randint(1, 100), r.randint(1, 100)], [82, 15, 4]);
  const items = [0, 1, 2, 3, 4];
  new PyRandom(42).shuffle(items);
  assert.deepEqual(items, [3, 1, 2, 4, 0]);
});

for (const name of ["base", "extended"]) {
  test(`generate-sample ${name} writes the same files as the original`, () => {
    const out = tempDir();
    const argv = ["generate-sample", "--out", out, ...(name === "extended" ? ["--extended"] : [])];
    const res = run(argv);
    assert.equal(res.code, 0);
    const expected = path.join(ROOT, "samples", name);
    const names = fs.readdirSync(expected).sort();
    assert.deepEqual(fs.readdirSync(out).sort(), names);
    for (const file of names) {
      assert.equal(readText(path.join(out, file)), readText(path.join(expected, file)), file);
    }
  });
}

test("generate-sample rejects a bad seed", () => {
  assert.equal(run(["generate-sample", "--out", tempDir(), "--seed", "x"]).code, 2);
});
