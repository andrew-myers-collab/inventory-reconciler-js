"use strict";
// Exact decimal numbers: a BigInt coefficient and a power-of-ten exponent.
// The exponent rules match Python's decimal module, so formatted text matches.

const TEN = 10n;
const pow10 = (n) => TEN ** BigInt(n);

function make(c, e) {
  return { c, e };
}

const ZERO = make(0n, 0);

function fromInt(n) {
  return make(BigInt(n), 0);
}

// Parse text such as "12", "-0.50", ".5", or "1E+2". Return null when it is not a finite number.
function parse(text) {
  const m = /^([+-])?(\d+\.?\d*|\.\d+)(?:[eE]([+-]?\d+))?$/.exec(String(text).trim());
  if (!m) return null;
  const [intPart, fracPart = ""] = m[2].split(".");
  let c = BigInt(intPart + fracPart);
  if (m[1] === "-") c = -c;
  return make(c, Number(m[3] || 0) - fracPart.length);
}

function align(a, b) {
  const e = Math.min(a.e, b.e);
  return [a.c * pow10(a.e - e), b.c * pow10(b.e - e), e];
}

function add(a, b) {
  const [x, y, e] = align(a, b);
  return make(x + y, e);
}

function sub(a, b) {
  const [x, y, e] = align(a, b);
  return make(x - y, e);
}

function mul(a, b) {
  return make(a.c * b.c, a.e + b.e);
}

const neg = (a) => make(-a.c, a.e);
const abs = (a) => (a.c < 0n ? neg(a) : a);
const isZero = (a) => a.c === 0n;

function cmp(a, b) {
  const [x, y] = align(a, b);
  return x < y ? -1 : x > y ? 1 : 0;
}

const lt = (a, b) => cmp(a, b) < 0;
const gt = (a, b) => cmp(a, b) > 0;
const le = (a, b) => cmp(a, b) <= 0;
const ge = (a, b) => cmp(a, b) >= 0;
const eq = (a, b) => cmp(a, b) === 0;
const max = (a, b) => (cmp(a, b) >= 0 ? a : b);
const min = (a, b) => (cmp(a, b) <= 0 ? a : b);

function sum(list) {
  return list.reduce((t, x) => add(t, x), ZERO);
}

// Round up to a whole number (exponent 0).
function ceil(a) {
  if (a.e >= 0) return a;
  const p = pow10(-a.e);
  const q = a.c / p; // BigInt division truncates toward zero
  return make(a.c > 0n && a.c % p !== 0n ? q + 1n : q, 0);
}

// Round half up (ties away from zero) to the given number of decimal places.
function quantize(a, places) {
  const target = -places;
  if (a.e >= target) return make(a.c * pow10(a.e - target), target);
  const p = pow10(target - a.e);
  const mag = a.c < 0n ? -a.c : a.c;
  let q = mag / p;
  if ((mag % p) * 2n >= p) q += 1n;
  return make(a.c < 0n ? -q : q, target);
}

// Same text as Python format(value, "f").
function toFixed(a) {
  const digits = (a.c < 0n ? -a.c : a.c).toString();
  const sign = a.c < 0n ? "-" : "";
  if (a.e >= 0) return sign + digits + "0".repeat(a.e);
  const frac = -a.e;
  if (digits.length <= frac) return sign + "0." + "0".repeat(frac - digits.length) + digits;
  return sign + digits.slice(0, digits.length - frac) + "." + digits.slice(digits.length - frac);
}

// Same text as Python str(value).
function toString(a) {
  const digits = (a.c < 0n ? -a.c : a.c).toString();
  const adjusted = a.e + digits.length - 1;
  if (a.e <= 0 && adjusted >= -6) return toFixed(a);
  const sign = a.c < 0n ? "-" : "";
  const body = digits[0] + (digits.length > 1 ? "." + digits.slice(1) : "");
  return `${sign}${body}E${adjusted >= 0 ? "+" : "-"}${Math.abs(adjusted)}`;
}

// Canonical text for numeric equality, used as a map key.
function canon(a) {
  if (a.c === 0n) return "0";
  let { c, e } = a;
  while (c % TEN === 0n) {
    c /= TEN;
    e += 1;
  }
  return `${c}e${e}`;
}

module.exports = {
  ZERO, fromInt, parse, add, sub, mul, neg, abs, isZero, cmp, lt, gt, le, ge, eq,
  max, min, sum, ceil, quantize, toFixed, toString, canon,
};
