"use strict";
// Compare both systems per key and apply the rules in a fixed order.
const D = require("./decimal");
const L = require("./loader");

const RULE_NAMES = {
  REC001: "WMS only",
  REC002: "ERP only",
  REC003: "Drift",
  REC004: "UoM label differs",
  REC005: "Suspected UoM scale",
  REC006: "Double-posted adjustment",
  REC007: "Unmatched adjustment",
  REC008: "As-of skew",
  REC009: "Negative on hand",
  REC010: "Unknown UoM",
  REC011: "Item alias applied",
  REC012: "No cost row",
  REC013: "Re-lot suspected",
};
const RULES = Object.keys(RULE_NAMES);
const BASE_FIELDS = ["rule", "name", "severity", "item", "warehouse", "lot", "status",
  "wms_qty", "erp_qty", "drift", "explained", "residual", "message"];
const VALUE_RULES = ["REC001", "REC002", "REC003", "REC005"];
const STATUSES = ["EXPLAINED", "EXPLAINED_PENDING", "UNEXPLAINED"];

function defaultParams() {
  return {
    pctTol: D.parse("0.005"), absTol: D.parse("1"),
    skewHours: D.parse("6"), graceHours: D.parse("24"),
    lotRollup: false, tolOverrides: new Map(),
  };
}

// Tolerance in base units: the larger of abs_tol and the rounded-up percent.
function tolerance(w, e, params, item = null) {
  let pct = params.pctTol;
  let absolute = params.absTol;
  const over = item ? params.tolOverrides.get(item) : null;
  if (over) {
    if (over.pct !== null) pct = over.pct;
    if (over.abs !== null) absolute = over.abs;
  }
  const top = D.max(D.abs(w || D.ZERO), D.abs(e || D.ZERO));
  return D.max(absolute, D.ceil(D.mul(pct, top)));
}

// Money with 2 decimals, half up.
const money = (value) => (value === null ? "" : D.toFixed(D.quantize(value, 2)));

function severity(d, w, e) {
  const top = D.max(D.abs(w), D.abs(e));
  const share = D.abs(d); // compare share = |d| / top without division
  if (D.ge(D.mul(share, D.fromInt(100)), D.mul(top, D.fromInt(5)))) return "high";
  if (D.ge(D.mul(share, D.fromInt(100)), top)) return "medium";
  return "low";
}

// Round half up for display. Stored values stay exact.
function show(value, places = 3) {
  if (value === null) return "";
  let text = D.toFixed(D.quantize(value, places));
  if (text.includes(".")) text = text.replace(/0+$/, "").replace(/\.$/, "");
  return text === "-0" || text === "" ? "0" : text;
}

const exact = (value) => (value === null ? "" : D.toFixed(value));
const keyText = (key) => key.map((p) => p || "-").join("/");

const cmpText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
function cmpKey(a, b) {
  for (let i = 0; i < a.length; i++) {
    const c = cmpText(a[i], b[i]);
    if (c) return c;
  }
  return 0;
}

// Add the base-unit value to each row. A row with no factor is excluded.
function convert(rows, factors, badKeys) {
  for (const r of rows) {
    const f = r.uom === "EA" ? D.fromInt(1) : factors.get(`${r.key[0]}\u0001${r.uom}`);
    r.excluded = f === undefined;
    r.base = r.excluded ? null : D.mul(r.value, f);
    if (r.excluded) badKeys.set(r.kid, r.key);
  }
}

// Sum the base quantity per key and collect the UoM labels.
function aggregate(rows) {
  const agg = new Map();
  for (const r of rows) {
    if (r.excluded) continue;
    const cur = agg.get(r.kid) || { key: r.key, total: D.ZERO, uoms: new Set() };
    cur.total = D.add(cur.total, r.base);
    cur.uoms.add(r.uom);
    agg.set(r.kid, cur);
  }
  return agg;
}

const effRef = (r) => r.ref || L.isoDate(r.time);
const sameSet = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));
const pyList = (set) => `[${[...set].sort().map((x) => `'${x}'`).join(", ")}]`;
// Positive exponents change to 0, as the original does when it stores a number as text.
const flat = (v) => (v.e > 0 ? D.parse(D.toFixed(v)) : v);

function reconcile(paths, params = defaultParams()) {
  const alias = paths.alias ? L.loadAlias(paths.alias) : null;
  const costInfo = paths.cost ? L.loadCost(paths.cost) : null;
  if (paths.tolOverrides) {
    params = { ...params, tolOverrides: new Map([...params.tolOverrides, ...L.loadTol(paths.tolOverrides)]) };
  }
  const side = (s) => (alias ? alias[s] : null);
  const stock = {
    wms: L.loadStock(paths.wmsStock, "sku", side("wms")),
    erp: L.loadStock(paths.erpStock, "item", side("erp")),
  };
  const adj = {
    wms: L.loadAdj(paths.wmsAdj, "adj_id", "sku", "reason", side("wms")),
    erp: L.loadAdj(paths.erpAdj, "txn_id", "item", "reason_code", side("erp")),
  };
  const uomRows = L.loadUom(paths.uom);
  const factors = new Map(uomRows.map((u) => [`${u.item}\u0001${u.uom}`, u.factor]));
  const itemFactors = new Map();
  for (const u of uomRows) {
    if (u.uom !== "EA" && D.gt(u.factor, D.fromInt(1))) {
      itemFactors.set(u.item, [...(itemFactors.get(u.item) || []), u.factor]);
    }
  }

  const findings = [];
  const add = (rule, sev, key, message, o = {}) => {
    findings.push({
      rule, name: RULE_NAMES[rule], severity: sev,
      item: key ? key[0] : "", warehouse: key ? key[1] : "", lot: key ? key[2] : "",
      status: o.status || "",
      wms_qty: exact(o.w ?? null), erp_qty: exact(o.e ?? null), drift: exact(o.d ?? null),
      explained: exact(o.explained ?? null), residual: exact(o.residual ?? null),
      message,
    });
  };

  // Convert to base units. Collect keys with an unknown UoM (REC010).
  const badUom = new Map();
  convert(stock.wms, factors, badUom);
  convert(stock.erp, factors, badUom);
  convert(adj.wms, factors, new Map());
  convert(adj.erp, factors, new Map());
  const agg = { wms: aggregate(stock.wms), erp: aggregate(stock.erp) };
  const skip = new Set([...badUom.keys()].filter((id) => !agg.wms.has(id) || !agg.erp.has(id)));

  // Join both sides on the key (a full outer join), without the skipped keys.
  const keys = new Map();
  for (const id of new Set([...agg.wms.keys(), ...agg.erp.keys()])) {
    if (skip.has(id)) continue;
    const w = agg.wms.get(id);
    const e = agg.erp.get(id);
    keys.set(id, {
      key: (w || e).key,
      w: w ? flat(w.total) : null, e: e ? flat(e.total) : null,
      wu: w ? w.uoms : new Set(), eu: e ? e.uoms : new Set(),
      rules: [], status: "", tol: null, drift: null, explained: null, residual: null,
      value: null, scale: false,
    });
  }
  const ordered = [...keys.values()].sort((a, b) => cmpKey(a.key, b.key));
  const sortedKeys = new Map(ordered.map((r) => [L.keyId(r.key), r]));

  // REC010: unknown UoM, once per key.
  for (const k of [...badUom.values()].sort(cmpKey)) {
    add("REC010", "medium", k, "UoM has no factor row; row excluded from the comparison");
  }

  // REC001, REC002, REC009, REC004, REC005 per key.
  for (const rec of ordered) {
    const { key: k, w, e } = rec;
    rec.tol = tolerance(w, e, params, k[0]);
    const note = params.tolOverrides.has(k[0]) ? " (item tolerance)" : "";
    if (w !== null && e === null && !D.isZero(w)) {
      add("REC001", "high", k, "Key is in WMS only", { w });
      rec.rules.push("REC001");
    }
    if (e !== null && w === null && !D.isZero(e)) {
      add("REC002", "high", k, "Key is in ERP only", { e });
      rec.rules.push("REC002");
    }
    if ((w !== null && D.lt(w, D.ZERO)) || (e !== null && D.lt(e, D.ZERO))) {
      add("REC009", "medium", k, "Negative on hand", { w, e, d: w !== null && e !== null ? D.sub(w, e) : null });
      rec.rules.push("REC009");
    }
    if (w === null || e === null) continue;
    const d = D.sub(w, e);
    rec.drift = d;
    if (!sameSet(rec.wu, rec.eu)) {
      add("REC004", "info", k, `UoM labels differ: WMS ${pyList(rec.wu)}, ERP ${pyList(rec.eu)}`, { w, e, d });
      rec.rules.push("REC004");
    }
    if (D.gt(D.abs(d), rec.tol) && !D.isZero(w) && !D.isZero(e)) {
      for (const f of itemFactors.get(k[0]) || []) {
        if (D.le(D.abs(D.sub(D.mul(w, f), e)), rec.tol) || D.le(D.abs(D.sub(w, D.mul(e, f))), rec.tol)) {
          rec.scale = true;
          add("REC005", "high", k, `Quantities match after a factor of ${show(f)}${note}`, { w, e, d });
          rec.rules.push("REC005");
          break;
        }
      }
    }
  }

  // Adjustment work: REC006 (double posts) and REC007 (unmatched).
  const double = { wms: new Map(), erp: new Map() };
  const unmatched = { wms: new Map(), erp: new Map() };
  const contrib = new Map();
  const mark = (s, id, field) => {
    const id2 = `${s}|${id}`;
    contrib.set(id2, { ...(contrib.get(id2) || { fired: false, pending: false }), [field]: true });
  };
  const bump = (map, id, v) => map.set(id, D.add(map.get(id) || D.ZERO, v));

  for (const s of ["wms", "erp"]) {
    const groups = new Map();
    for (const r of adj[s]) {
      if (r.excluded) continue;
      const gid = `${r.kid}\u0002${effRef(r)}\u0002${D.canon(r.base)}`;
      if (!groups.has(gid)) groups.set(gid, { r, members: [] });
      groups.get(gid).members.push(r);
    }
    for (const { r: first, members } of groups.values()) {
      const n = members.length;
      if (n < 2) continue;
      const delta = first.base;
      const x = D.mul(D.fromInt(n - 1), delta);
      bump(double[s], first.kid, x);
      if (!D.isZero(x)) mark(s, first.kid, "fired");
      add("REC006", "medium", first.key,
        `${s.toUpperCase()} adjustment ref ${effRef(first)} posted ${n} times, ` +
        `delta ${show(delta)}, surplus ${show(x)}`);
      if (sortedKeys.has(first.kid)) sortedKeys.get(first.kid).rules.push("REC006");
    }
  }

  const asof = {};
  for (const s of ["wms", "erp"]) {
    asof[s] = stock[s].reduce((m, r) => (m === null || r.time > m ? r.time : m), null);
  }
  const known = Object.values(asof).filter((v) => v !== null);
  const refTime = known.length ? known.reduce((a, b) => (b < a ? b : a)) : null;
  const graceSec = D.mul(params.graceHours, D.fromInt(3600));
  for (const [s, other] of [["wms", "erp"], ["erp", "wms"]]) {
    const index = new Map();
    for (const r of adj[other]) {
      if (r.excluded) continue;
      const id = `${r.kid}\u0002${effRef(r)}`;
      index.set(id, [...(index.get(id) || []), r.base]);
    }
    for (const r of adj[s]) {
      if (r.excluded) continue;
      const rec = sortedKeys.get(r.kid);
      const tol = rec ? rec.tol : tolerance(null, null, params, r.key[0]);
      const others = index.get(`${r.kid}\u0002${effRef(r)}`) || [];
      if (others.some((o) => D.le(D.abs(D.sub(r.base, o)), tol))) {
        r.status = "MATCHED";
        continue;
      }
      bump(unmatched[s], r.kid, r.base);
      const age = refTime === null ? null : D.fromInt((refTime - r.time) / 1000000n);
      if (age === null || D.ge(age, graceSec)) {
        r.status = "UNMATCHED";
        mark(s, r.kid, "fired");
        add("REC007", "medium", r.key,
          `${s.toUpperCase()} adjustment ${r.adjId} ref ${effRef(r)} ` +
          `delta ${show(r.base)} has no match in ${other.toUpperCase()}`,
          { status: "UNMATCHED" });
        if (rec) rec.rules.push("REC007");
      } else {
        r.status = "PENDING";
        mark(s, r.kid, "pending");
      }
    }
  }

  // REC003: drift and its explanation.
  const zeroAt = (map, id) => map.get(id) || D.ZERO;
  for (const rec of ordered) {
    const { key: k, w, e } = rec;
    if (w === null || e === null) continue;
    const id = L.keyId(k);
    const d = rec.drift;
    if (D.le(D.abs(d), rec.tol) || rec.scale) continue;
    const explained = D.add(D.add(D.sub(zeroAt(double.wms, id), zeroAt(double.erp, id)),
      zeroAt(unmatched.wms, id)), D.neg(zeroAt(unmatched.erp, id)));
    const residual = D.sub(d, explained);
    const cw = contrib.get(`wms|${id}`) || {};
    const ce = contrib.get(`erp|${id}`) || {};
    const small = D.le(D.abs(residual), rec.tol);
    let status = "UNEXPLAINED";
    if (small && (cw.fired || ce.fired)) status = "EXPLAINED";
    else if (small && (cw.pending || ce.pending)) status = "EXPLAINED_PENDING";
    Object.assign(rec, { status, explained, residual });
    add("REC003", severity(d, w, e), k,
      `WMS ${show(w)} vs ERP ${show(e)}, drift ${show(d)}, residual ${show(residual)}` +
      (params.tolOverrides.has(k[0]) ? " (item tolerance)" : ""),
      { status, w, e, d, explained, residual });
    rec.rules.push("REC003");
  }

  // REC008: file-level as-of skew.
  if (asof.wms !== null && asof.erp !== null) {
    const diff = asof.wms - asof.erp;
    const secs = (diff < 0n ? -diff : diff) / 1000000n;
    if (D.gt(D.fromInt(secs), D.mul(params.skewHours, D.fromInt(3600)))) {
      const hours = { c: (secs * 2000n + 3600n) / 7200n, e: -3 }; // secs / 3600, half up
      add("REC008", "low", null,
        `Stock files differ by ${show(hours)} h (limit ${show(params.skewHours)} h)`);
    }
  }

  const active = RULES.slice(0, 10);

  // REC011: alias applied, once per canonical key.
  if (alias) {
    active.push("REC011");
    const applied = new Map();
    for (const s of ["wms", "erp"]) {
      for (const r of [...stock[s], ...adj[s]]) {
        if (!r.aliasFrom) continue;
        const text = `alias ${r.aliasFrom} applied on ${s.toUpperCase()}`;
        const entry = applied.get(r.kid) || { key: r.key, texts: [] };
        if (!entry.texts.includes(text)) entry.texts.push(text);
        applied.set(r.kid, entry);
      }
    }
    for (const { key, texts } of [...applied.values()].sort((a, b) => cmpKey(a.key, b.key))) {
      add("REC011", "info", key, texts.join("; "));
    }
  }

  // REC013: lot drifts that cancel inside one item and warehouse.
  if (params.lotRollup) {
    active.push("REC013");
    const groups = new Map();
    for (const rec of ordered) {
      const gid = `${rec.key[0]}\u0001${rec.key[1]}`;
      groups.set(gid, [...(groups.get(gid) || []), rec]);
    }
    const net = (r) => D.sub(r.w || D.ZERO, r.e || D.ZERO);
    const groupList = [...groups.values()].sort((a, b) => cmpKey(a[0].key.slice(0, 2), b[0].key.slice(0, 2)));
    for (const recs of groupList) {
      const [item, wh] = recs[0].key;
      const hits = recs
        .filter((r) => r.rules.includes("REC001") || r.rules.includes("REC002") || r.status === "UNEXPLAINED")
        .map((r) => ({ lot: r.key[2], d: net(r) }));
      const total = D.sum(recs.map(net));
      const sumW = D.sum(recs.map((r) => r.w || D.ZERO));
      const sumE = D.sum(recs.map((r) => r.e || D.ZERO));
      if (hits.some((h) => D.gt(h.d, D.ZERO)) && hits.some((h) => D.lt(h.d, D.ZERO)) &&
          D.le(D.abs(total), tolerance(sumW, sumE, params, item))) {
        const lots = hits.map((h) => `${h.lot || "-"} ${D.gt(h.d, D.ZERO) ? "+" : ""}${show(h.d)}`).join(", ");
        add("REC013", "medium", [item, wh, ""], `Lot drifts net to ${show(total)} in the group: ${lots}`,
          { status: "RELOT_SUSPECTED" });
      }
    }
  }

  // Cost and value of drift (REC012).
  let cost = null;
  if (costInfo) {
    active.push("REC012");
    const missing = new Set();
    const values = [];
    for (const f of findings) {
      if (!VALUE_RULES.includes(f.rule)) continue;
      const unit = costInfo.cost.get(f.item);
      if (unit === undefined) {
        missing.add(f.item);
        f.unit_cost = "";
        f.value = "";
        continue;
      }
      const qty = { REC001: f.wms_qty, REC002: f.erp_qty }[f.rule] ?? f.drift;
      const value = D.mul(D.abs(D.parse(qty)), unit);
      f.unit_cost = exact(unit);
      f.value = exact(value);
      values.push(value);
      if (f.rule === "REC003") {
        sortedKeys.get(L.keyId([f.item, f.warehouse, f.lot])).value = value;
      }
    }
    for (const item of [...missing].sort()) {
      add("REC012", "low", [item, "", ""], "No cost row for this item; value left out of the totals");
    }
    for (const f of findings) {
      f.unit_cost ??= "";
      f.value ??= "";
    }
    const part = { EXPLAINED: D.ZERO, EXPLAINED_PENDING: D.ZERO, UNEXPLAINED: D.ZERO };
    for (const f of findings) {
      if (f.rule === "REC003" && f.value) part[f.status] = D.add(part[f.status], D.parse(f.value));
    }
    cost = {
      currency: costInfo.currency, total: D.sum(values),
      explained: part.EXPLAINED, pending: part.EXPLAINED_PENDING, unexplained: part.UNEXPLAINED,
    };
  }

  findings.sort((a, b) =>
    RULES.indexOf(a.rule) - RULES.indexOf(b.rule) || cmpText(a.item, b.item) ||
    cmpText(a.warehouse, b.warehouse) || cmpText(a.lot, b.lot) || cmpText(a.message, b.message));

  const counts = {};
  const statuses = {};
  for (const f of findings) {
    counts[f.rule] = (counts[f.rule] || 0) + 1;
    if (f.rule === "REC003") statuses[f.status] = (statuses[f.status] || 0) + 1;
  }
  const waterfall = { EXPLAINED: D.ZERO, EXPLAINED_PENDING: D.ZERO, UNEXPLAINED: D.ZERO };
  for (const r of ordered) {
    if (r.status) waterfall[r.status] = D.add(waterfall[r.status], D.abs(r.drift));
  }
  // The original reads these counters in this order, and each read adds a zero entry
  // to the report. Keep the same reads so the JSON report stays equal.
  const read = (obj, key) => (obj[key] ??= 0);
  const blocking = read(statuses, "UNEXPLAINED") || read(counts, "REC001") || read(counts, "REC002") ||
    findings.some((f) => f.severity === "high" || f.severity === "medium");
  return {
    findings, keys: ordered, counts, statuses, waterfall,
    exitCode: blocking ? 1 : 0, asof, params, active, cost,
    warehouses: [...new Set(ordered.map((r) => r.key[1]))].sort(),
  };
}

module.exports = {
  RULE_NAMES, RULES, BASE_FIELDS, STATUSES, defaultParams, tolerance, severity,
  show, money, exact, keyText, reconcile,
};
