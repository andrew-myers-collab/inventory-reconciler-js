"use strict";
// Command line entry point: reconcile, generate-sample, demo.
const path = require("node:path");
const D = require("./decimal");
const { InputError } = require("./loader");
const { defaultParams, reconcile } = require("./engine");
const { summaryText, writeReports } = require("./report");
const { generate } = require("./sample");

class UsageError extends Error {}

const USAGE = "usage: inventory-reconciler {generate-sample,reconcile,demo} ...";

const COMMANDS = {
  "generate-sample": {
    value: ["out", "seed"], flag: ["extended"], required: ["out"],
  },
  reconcile: {
    value: ["wms-stock", "erp-stock", "wms-adj", "erp-adj", "uom", "out", "pct-tol", "abs-tol",
      "skew-hours", "grace-hours", "format", "alias", "cost", "tol-file"],
    flag: ["lot-rollup"],
    required: ["wms-stock", "erp-stock", "wms-adj", "erp-adj", "uom", "out"],
  },
  demo: { value: [], flag: ["extended"], required: [] },
};

const NUMBER_LIKE = /^-\d+$|^-\d*\.\d+$/;

// Parse the arguments of one command. Option names may be a unique prefix, as in argparse.
function parseArgs(argv) {
  const name = argv[0];
  if (!name) throw new UsageError("the following arguments are required: command");
  const spec = COMMANDS[name];
  if (!spec) throw new UsageError(`invalid choice: '${name}' (choose from generate-sample, reconcile, demo)`);
  const all = [...spec.value, ...spec.flag];
  const opts = {};
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) throw new UsageError(`unrecognized arguments: ${arg}`);
    const [rawName, inline] = arg.slice(2).split(/=(.*)/s, 2);
    const matches = all.includes(rawName) ? [rawName] : all.filter((n) => n.startsWith(rawName));
    if (matches.length !== 1) throw new UsageError(`unrecognized arguments: ${arg}`);
    const opt = matches[0];
    if (spec.flag.includes(opt)) {
      if (inline !== undefined) throw new UsageError(`argument --${opt}: ignored explicit argument '${inline}'`);
      opts[opt] = true;
      continue;
    }
    let value = inline;
    if (value === undefined) {
      value = argv[++i];
      if (value === undefined || (value.startsWith("-") && !NUMBER_LIKE.test(value))) {
        throw new UsageError(`argument --${opt}: expected one argument`);
      }
    }
    opts[opt] = value;
  }
  const missing = spec.required.filter((r) => opts[r] === undefined);
  if (missing.length) throw new UsageError(`the following arguments are required: ${missing.map((m) => "--" + m).join(", ")}`);
  return { name, opts };
}

function decimalOption(opts, name, fallback) {
  if (opts[name] === undefined) return D.parse(fallback);
  const value = D.parse(opts[name]);
  if (value === null) throw new UsageError(`argument --${name}: bad number '${opts[name]}'`);
  return value;
}

function runReconcile(paths, outDir, params, fmt) {
  const result = reconcile(paths, params);
  const files = writeReports(result, outDir, fmt);
  return { result, files };
}

// Run one command. Return the exit code. io has out(text) and err(text).
function main(argv, io = { out: (t) => process.stdout.write(t), err: (t) => process.stderr.write(t) }) {
  try {
    const { name, opts } = parseArgs(argv);
    if (name === "generate-sample") {
      let seed = 42;
      if (opts.seed !== undefined) {
        if (!/^[+-]?\d+$/.test(opts.seed.trim())) throw new UsageError(`argument --seed: invalid int value: '${opts.seed}'`);
        seed = Number(opts.seed);
      }
      generate(opts.out, seed, Boolean(opts.extended));
      io.out(`wrote sample files to ${opts.out}\n`);
      return 0;
    }
    if (name === "demo") {
      const data = path.join("demo_out", "data");
      const ext = Boolean(opts.extended);
      generate(data, 42, ext);
      const paths = {
        wmsStock: path.join(data, "wms_stock.csv"), erpStock: path.join(data, "erp_stock.csv"),
        wmsAdj: path.join(data, "wms_adj.csv"), erpAdj: path.join(data, "erp_adj.csv"),
        uom: path.join(data, "uom_factors.csv"),
      };
      if (ext) {
        paths.alias = path.join(data, "alias.csv");
        paths.cost = path.join(data, "cost.csv");
        paths.tolOverrides = path.join(data, "tol_overrides.csv");
      }
      const { result, files } = runReconcile(paths, "demo_out", { ...defaultParams(), lotRollup: ext }, "all");
      io.out(summaryText(result, files) + "\n");
      io.out(`\nexit code ${result.exitCode}\n`);
      return result.exitCode;
    }
    const format = opts.format ?? "all";
    if (!["md", "csv", "json", "all"].includes(format)) {
      throw new UsageError(`argument --format: invalid choice: '${format}' (choose from md, csv, json, all)`);
    }
    const params = {
      ...defaultParams(),
      pctTol: decimalOption(opts, "pct-tol", "0.005"), absTol: decimalOption(opts, "abs-tol", "1"),
      skewHours: decimalOption(opts, "skew-hours", "6"), graceHours: decimalOption(opts, "grace-hours", "24"),
      lotRollup: Boolean(opts["lot-rollup"]),
    };
    const paths = {
      wmsStock: opts["wms-stock"], erpStock: opts["erp-stock"], wmsAdj: opts["wms-adj"],
      erpAdj: opts["erp-adj"], uom: opts.uom,
    };
    if (opts.alias) paths.alias = opts.alias;
    if (opts.cost) paths.cost = opts.cost;
    if (opts["tol-file"]) paths.tolOverrides = opts["tol-file"];
    const { result, files } = runReconcile(paths, opts.out, params, format);
    io.out(summaryText(result, files) + "\n");
    return result.exitCode;
  } catch (exc) {
    if (exc instanceof UsageError) {
      io.err(`${USAGE}\ninventory-reconciler: error: ${exc.message}\n`);
      return 2;
    }
    if (exc instanceof InputError) {
      io.err(`error: ${exc.message}\n`);
      return 2;
    }
    if (exc && exc.code && String(exc.code).startsWith("E")) {
      io.err(`error: ${exc.message}\n`);
      return 2;
    }
    throw exc;
  }
}

module.exports = { main, parseArgs };
