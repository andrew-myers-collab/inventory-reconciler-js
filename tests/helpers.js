"use strict";
// Shared test helpers.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { main } = require("../src/cli");

const ROOT = path.join(__dirname, "..");
const GOLDEN = path.join(ROOT, "golden");

const lf = (text) => text.replace(/\r\n/g, "\n");
const readText = (file) => lf(fs.readFileSync(file, "utf8"));

// Run the CLI and capture its output.
function run(argv, cwd) {
  const old = process.cwd();
  let out = "";
  let err = "";
  if (cwd) process.chdir(cwd);
  try {
    const code = main(argv, { out: (t) => (out += t), err: (t) => (err += t) });
    return { code, out: lf(out), err: lf(err) };
  } finally {
    process.chdir(old);
  }
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "irjs-"));
}

const HEADERS = {
  "wms_stock.csv": "sku,warehouse,lot,qty,uom,as_of",
  "erp_stock.csv": "item,warehouse,lot,qty,uom,as_of",
  "wms_adj.csv": "adj_id,sku,warehouse,lot,qty_delta,uom,reason,posted_at,ref",
  "erp_adj.csv": "txn_id,item,warehouse,lot,qty_delta,uom,reason_code,posted_at,ref",
  "uom_factors.csv": "item,uom,base_per_uom",
};
const W = "2026-03-02T06:00:00Z";
const E = "2026-03-02T09:00:00Z";

// Write a small fixture. Each key of `rows` is a file name; missing files get a header only.
function fixture(rows = {}) {
  const dir = tempDir();
  for (const [name, header] of Object.entries(HEADERS)) {
    const body = (rows[name] || []).map((l) => l + "\n").join("");
    fs.writeFileSync(path.join(dir, name), header + "\n" + body);
  }
  return dir;
}

// Reconcile a fixture and return { code, out, dir, findings, json }.
// `files` adds more files to the folder. An argument that starts with "@" names such a file.
function reconcileFixture(rows, extraArgs = [], files = {}) {
  const dir = fixture(rows);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  extraArgs = extraArgs.map((a) => (a.startsWith("@") ? path.join(dir, a.slice(1)) : a));
  const outDir = path.join(dir, "out");
  const argv = ["reconcile", ...["wms-stock", "erp-stock", "wms-adj", "erp-adj"].flatMap((n) => [
    `--${n}`, path.join(dir, n.replace("-", "_") + ".csv")]),
  "--uom", path.join(dir, "uom_factors.csv"), "--out", outDir, ...extraArgs];
  const res = run(argv);
  const jsonFile = path.join(outDir, "findings.json");
  const json = fs.existsSync(jsonFile) ? JSON.parse(fs.readFileSync(jsonFile, "utf8")) : null;
  return { ...res, dir, outDir, json, findings: json ? json.findings : [] };
}

const rulesOf = (res) => res.findings.map((f) => f.rule);

module.exports = { ROOT, GOLDEN, lf, readText, run, tempDir, fixture, reconcileFixture, rulesOf, W, E };
