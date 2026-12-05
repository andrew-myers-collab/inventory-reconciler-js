"use strict";
// Write the Markdown, CSV, and JSON reports and build the console summary.
const fs = require("node:fs");
const path = require("node:path");
const D = require("./decimal");
const { formatRows } = require("./csv");
const { isoSeconds } = require("./loader");
const { RULE_NAMES, RULES, BASE_FIELDS, show, money, keyText } = require("./engine");

const pad = (text, n) => String(text).padEnd(n);
const padLeft = (text, n) => String(text).padStart(n);

function topUnexplained(result, n) {
  const rows = result.keys.filter((k) => k.status === "UNEXPLAINED");
  const keyCmp = (a, b) => {
    for (let i = 0; i < 3; i++) {
      if (a.key[i] !== b.key[i]) return a.key[i] < b.key[i] ? -1 : 1;
    }
    return 0;
  };
  if (result.cost) {
    return rows.sort((a, b) => D.cmp(b.value || D.ZERO, a.value || D.ZERO) || keyCmp(a, b)).slice(0, n);
  }
  return rows.sort((a, b) => D.cmp(D.abs(b.drift), D.abs(a.drift)) || keyCmp(a, b)).slice(0, n);
}

// Rules for the tables: REC001 to REC010 always, newer rules only when on.
const shownRules = (result) => RULES.filter((r) => result.active.includes(r));

function valueLine(result) {
  const c = result.cost;
  const text = `Value: total ${money(c.total)}, explained ${money(c.explained)}, ` +
    `pending ${money(c.pending)}, unexplained ${money(c.unexplained)}`;
  return text + (c.currency ? ` ${c.currency}` : "");
}

function waterfallLine(result) {
  const wf = result.waterfall;
  const total = D.sum(Object.values(wf));
  return `total |drift| ${show(total)}, explained ${show(wf.EXPLAINED)}, ` +
    `pending ${show(wf.EXPLAINED_PENDING)}, unexplained ${show(wf.UNEXPLAINED)}`;
}

function ruleTable(result) {
  const lines = [`${pad("Rule", 8)}${pad("Name", 28)}${padLeft("Count", 6)}`];
  for (const rule of shownRules(result)) {
    lines.push(`${pad(rule, 8)}${pad(RULE_NAMES[rule], 28)}${padLeft(result.counts[rule] || 0, 6)}`);
  }
  return lines.join("\n");
}

function header(result) {
  const p = result.params;
  const at = (v) => (v === null ? "None" : isoSeconds(v));
  return `Warehouses: ${result.warehouses.join(", ")}\n` +
    `as_of WMS ${at(result.asof.wms)}, ERP ${at(result.asof.erp)}\n` +
    `Tolerance: pct ${D.toString(p.pctTol)}, abs ${D.toString(p.absTol)}, ` +
    `skew ${D.toString(p.skewHours)} h, grace ${D.toString(p.graceHours)} h`;
}

// The summary lines before the file list. Files are listed by the caller.
function summaryText(result, files) {
  const top = topUnexplained(result, 5);
  const lines = [header(result), "", ruleTable(result), "", waterfallLine(result), ""];
  if (result.cost) lines.push(valueLine(result), "");
  lines.push("Top 5 UNEXPLAINED keys:");
  for (const k of top) {
    const extra = result.cost && k.value !== null ? `, value ${money(k.value)}` : "";
    lines.push(`  ${keyText(k.key)}: WMS ${show(k.w)}, ERP ${show(k.e)}, drift ${show(k.drift)}${extra}`);
  }
  if (!top.length) lines.push("  none");
  lines.push("", "Files written:", ...files.map((f) => `  ${f}`));
  return lines.join("\n");
}

const extraFields = (result) => (result.cost ? ["unit_cost", "value"] : []);

// Findings for the files. With cost on, value shows with 2 decimals.
function displayRows(result) {
  if (!result.cost) return result.findings;
  return result.findings.map((f) => ({ ...f, value: f.value ? money(D.parse(f.value)) : "" }));
}

// JSON text like Python json.dump(indent=2): ASCII only.
const jsonText = (doc) =>
  JSON.stringify(doc, null, 2).replace(/[^\x00-\x7f]/g, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

function writeReports(result, outDir, fmt = "all") {
  fs.mkdirSync(outDir, { recursive: true });
  const files = [];
  const put = (name, text) => {
    const file = path.join(outDir, name);
    fs.writeFileSync(file, text, "utf8");
    files.push(file);
  };
  if (fmt === "csv" || fmt === "all") {
    const cols = [...BASE_FIELDS, ...extraFields(result)];
    put("findings.csv", formatRows([cols, ...displayRows(result).map((f) => cols.map((c) => f[c]))]));
  }
  if (fmt === "json" || fmt === "all") {
    put("findings.json", jsonText({
      counts: result.counts, statuses: result.statuses,
      exit_code: result.exitCode, findings: displayRows(result),
    }));
  }
  if (fmt === "md" || fmt === "all") put("report.md", markdown(result));
  return files;
}

function markdown(result) {
  const out = ["# Inventory reconciliation report", "", "```", header(result), "```", "",
    "## Summary by rule", "", "| Rule | Name | Count |", "|---|---|---|"];
  for (const rule of shownRules(result)) {
    out.push(`| ${rule} | ${RULE_NAMES[rule]} | ${result.counts[rule] || 0} |`);
  }
  out.push("", "## Drift waterfall", "", "| Status | Total abs drift |", "|---|---|");
  for (const [status, value] of Object.entries(result.waterfall)) {
    out.push(`| ${status} | ${show(value)} |`);
  }
  out.push("", waterfallLine(result), "");
  if (result.cost) out.push(valueLine(result), "");
  out.push("REC005 keys are not in the waterfall. They show a suspected UoM scale error.",
    "", "## Top 10 UNEXPLAINED", "",
    "| Key | WMS | ERP | Drift | Residual |", "|---|---|---|---|---|");
  for (const k of topUnexplained(result, 10)) {
    out.push(`| ${keyText(k.key)} | ${show(k.w)} | ${show(k.e)} | ${show(k.drift)} | ${show(k.residual)} |`);
  }
  out.push("", "## Key table", "",
    "| Key | WMS | ERP | Drift | Tol | Status | Rules |", "|---|---|---|---|---|---|---|");
  for (const k of result.keys) {
    out.push(`| ${keyText(k.key)} | ${show(k.w)} | ${show(k.e)} | ${show(k.drift)} | ` +
      `${show(k.tol)} | ${k.status} | ${k.rules.join(", ")} |`);
  }
  return out.join("\n") + "\n";
}

module.exports = { summaryText, writeReports, markdown, topUnexplained, header };
