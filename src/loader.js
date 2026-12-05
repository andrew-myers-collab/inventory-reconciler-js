"use strict";
// Read and validate the CSV input files.
const fs = require("node:fs");
const D = require("./decimal");
const { parseRecords } = require("./csv");

class InputError extends Error {}

const normKey = (item, warehouse, lot) => [item.trim().toUpperCase(), warehouse.trim().toUpperCase(), lot.trim()];
const keyId = (key) => key.join("\u0001");

function toDec(text, where) {
  const value = D.parse(text || "");
  if (value === null) throw new InputError(`${where}: bad number '${text}'`);
  return value;
}

const TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?)?(Z|[+-]\d{2}(?::?\d{2})?)?$/;

// Parse an ISO 8601 time into microseconds since the epoch (BigInt, UTC). A missing zone means UTC.
function toTime(text, where) {
  const bad = () => new InputError(`${where}: bad timestamp '${text}'`);
  const m = TIME_RE.exec((text || "").trim());
  if (!m) throw bad();
  const [Y, M, Dd, H, Mi, S] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)];
  const date = new Date(0);
  date.setUTCFullYear(Y, M - 1, Dd);
  if (M < 1 || M > 12 || date.getUTCMonth() !== M - 1 || date.getUTCDate() !== Dd) throw bad();
  if (H > 23 || Mi > 59 || S > 59) throw bad();
  let offset = 0;
  if (m[8] && m[8] !== "Z") {
    const digits = m[8].replace(":", "");
    const oh = Number(digits.slice(1, 3));
    const om = Number(digits.slice(3, 5) || 0);
    if (oh > 23 || om > 59) throw bad();
    offset = (oh * 60 + om) * (digits[0] === "-" ? -1 : 1);
  }
  const micros = BigInt((m[7] || "").padEnd(6, "0").slice(0, 6) || 0);
  const secs = BigInt(Math.floor(date.getTime() / 1000)) + BigInt(H * 3600 + Mi * 60 + S - offset * 60);
  return secs * 1000000n + micros;
}

const isoSeconds = (micros) =>
  new Date(Number(micros / 1000000n) * 1000).toISOString().slice(0, 19) + "Z";
const isoDate = (micros) => isoSeconds(micros).slice(0, 10);

// Return [line number, row object] pairs. Check that all columns exist.
function readRows(path, columns) {
  let text;
  try {
    text = fs.readFileSync(path, "utf8");
  } catch {
    throw new InputError(`cannot read file ${path}`);
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const records = parseRecords(text);
  const header = (records[0] || []).map((h) => h.trim());
  for (const col of columns) {
    if (!header.includes(col)) throw new InputError(`${path}: missing column '${col}'`);
  }
  const rows = [];
  let line = 2;
  for (const rec of records.slice(1)) {
    if (rec.length === 0) continue; // blank line
    const row = {};
    header.forEach((h, i) => {
      row[h] = rec[i] ?? "";
    });
    rows.push([line++, row]);
  }
  return { header, rows };
}

// Replace the item code by its alias target. One level only.
function applyAlias(item, alias) {
  const code = item.trim().toUpperCase();
  if (alias && alias.has(code) && alias.get(code) !== code) return [alias.get(code), code];
  return [code, null];
}

function loadStock(path, itemCol, alias) {
  const cols = [itemCol, "warehouse", "lot", "qty", "uom", "as_of"];
  return readRows(path, cols).rows.map(([n, r]) => {
    const where = `${path} line ${n}`;
    const [item, used] = applyAlias(r[itemCol], alias);
    const key = normKey(item, r.warehouse, r.lot);
    return {
      aliasFrom: used, key, kid: keyId(key),
      value: toDec(r.qty, where),
      uom: r.uom.trim().toUpperCase(),
      time: toTime(r.as_of, where),
    };
  });
}

function loadAdj(path, idCol, itemCol, reasonCol, alias) {
  const cols = [idCol, itemCol, "warehouse", "lot", "qty_delta", "uom", reasonCol, "posted_at", "ref"];
  return readRows(path, cols).rows.map(([n, r]) => {
    const where = `${path} line ${n}`;
    const [item, used] = applyAlias(r[itemCol], alias);
    const key = normKey(item, r.warehouse, r.lot);
    return {
      adjId: r[idCol].trim(), aliasFrom: used, key, kid: keyId(key),
      value: toDec(r.qty_delta, where),
      uom: r.uom.trim().toUpperCase(),
      time: toTime(r.posted_at, where),
      ref: r.ref.trim(),
    };
  });
}

function loadUom(path) {
  return readRows(path, ["item", "uom", "base_per_uom"]).rows.map(([n, r]) => {
    const where = `${path} line ${n}`;
    const factor = toDec(r.base_per_uom, where);
    if (D.le(factor, D.ZERO)) throw new InputError(`${where}: factor must be above zero`);
    return { item: r.item.trim().toUpperCase(), uom: r.uom.trim().toUpperCase(), factor };
  });
}

// Return { wms: Map(alias -> item), erp: Map(...) }. Reject chains and clashes.
function loadAlias(path) {
  const side = { wms: new Map(), erp: new Map() };
  const pairs = [];
  for (const [n, r] of readRows(path, ["alias", "item", "source"]).rows) {
    const where = `${path} line ${n}`;
    const alias = r.alias.trim().toUpperCase();
    const item = r.item.trim().toUpperCase();
    if (!alias || !item) throw new InputError(`${where}: alias and item must not be blank`);
    const source = r.source.trim().toLowerCase() || "both";
    if (!["wms", "erp", "both"].includes(source)) {
      throw new InputError(`${where}: source must be wms, erp, or both`);
    }
    pairs.push([alias, item]);
    for (const s of source === "both" ? ["wms", "erp"] : [source]) {
      if (side[s].has(alias) && side[s].get(alias) !== item) {
        throw new InputError(`${where}: alias '${alias}' maps to two items for ${s}`);
      }
      side[s].set(alias, item);
    }
  }
  const items = new Set(pairs.map((p) => p[1]));
  for (const [alias] of pairs) {
    if (items.has(alias)) throw new InputError(`${path}: alias '${alias}' is also an item (chain)`);
  }
  return side;
}

// Return { cost: Map(item -> unit cost), currency }.
function loadCost(path) {
  const { header, rows } = readRows(path, ["item", "unit_cost_base"]);
  const hasCurrency = header.includes("currency");
  const cost = new Map();
  const currencies = new Set();
  for (const [n, r] of rows) {
    const where = `${path} line ${n}`;
    const item = r.item.trim().toUpperCase();
    const value = toDec(r.unit_cost_base, where);
    if (D.lt(value, D.ZERO)) throw new InputError(`${where}: cost must be 0 or more`);
    if (cost.has(item) && !D.eq(cost.get(item), value)) {
      throw new InputError(`${where}: item '${item}' has two costs`);
    }
    cost.set(item, value);
    if (hasCurrency) currencies.add((r.currency || "").trim().toUpperCase());
  }
  if (currencies.size > 1) throw new InputError(`${path}: currency differs between rows`);
  return { cost, currency: [...currencies][0] || "" };
}

// Return Map(item -> { pct, abs }). A blank cell (null) keeps the global value.
function loadTol(path) {
  const out = new Map();
  for (const [n, r] of readRows(path, ["item", "pct_tol", "abs_tol"]).rows) {
    const where = `${path} line ${n}`;
    const item = r.item.trim().toUpperCase();
    if (!item) throw new InputError(`${where}: item must not be blank`);
    const vals = ["pct_tol", "abs_tol"].map((col) => {
      const text = r[col].trim();
      const v = text ? toDec(text, where) : null;
      if (v !== null && D.lt(v, D.ZERO)) throw new InputError(`${where}: ${col} must be 0 or more`);
      return v;
    });
    const same = (a, b) => (a === null || b === null ? a === b : D.eq(a, b));
    const old = out.get(item);
    if (old && !(same(old.pct, vals[0]) && same(old.abs, vals[1]))) {
      throw new InputError(`${where}: item '${item}' appears twice`);
    }
    if (vals.some((v) => v !== null)) out.set(item, { pct: vals[0], abs: vals[1] });
  }
  return out;
}

module.exports = {
  InputError, keyId, toTime, isoSeconds, isoDate,
  loadStock, loadAdj, loadUom, loadAlias, loadCost, loadTol,
};
