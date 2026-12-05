"use strict";
// The demo writes to ./demo_out, so these tests run it in a temporary folder.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { run, tempDir, ROOT } = require("./helpers");

test("demo exits 1 and prints the planted counts", () => {
  const cwd = tempDir();
  const res = run(["demo"], cwd);
  assert.equal(res.code, 1);
  assert.match(res.out, /REC003 +Drift +19\n/);
  assert.match(res.out, /total \|drift\| 210, explained 101, pending 12, unexplained 97/);
  assert.match(res.out, /DEMO-1015\/W1\/L01: WMS 100, ERP 80, drift 20/);
  assert.match(res.out, /\nexit code 1\n$/);
  for (const f of ["findings.csv", "findings.json", "report.md"]) {
    assert.ok(fs.existsSync(path.join(cwd, "demo_out", f)), f);
  }
});

test("demo --extended prints the extra rules and the value line", () => {
  const res = run(["demo", "--extended"], tempDir());
  assert.equal(res.code, 1);
  assert.match(res.out, /REC011 +Item alias applied +2\n/);
  assert.match(res.out, /REC012 +No cost row +1\n/);
  assert.match(res.out, /REC013 +Re-lot suspected +2\n/);
  assert.match(res.out, /Value: total 2539\.63, explained 99\.25, pending 20\.50, unexplained 135\.63 USD/);
});

test("demo planted answer key matches the counts in the report", () => {
  const cwd = tempDir();
  run(["demo"], cwd);
  const planted = JSON.parse(fs.readFileSync(path.join(cwd, "demo_out", "data", "planted.json"), "utf8"));
  const report = JSON.parse(fs.readFileSync(path.join(cwd, "demo_out", "findings.json"), "utf8"));
  for (const [rule, n] of Object.entries(planted.rules)) assert.equal(report.counts[rule], n, rule);
});

test("the command line entry point sets the exit code", () => {
  const res = spawnSync(process.execPath, [path.join(ROOT, "bin", "cli.js"), "demo"], { cwd: tempDir(), encoding: "utf8" });
  assert.equal(res.status, 1);
  assert.match(res.stdout, /exit code 1/);
});
