"use strict";
// Small CSV reader with the same rules as Python's csv module defaults.

// Return a list of records. Each record is a list of strings.
function parseRecords(text) {
  const records = [];
  let row = [];
  let field = "";
  let quoted = false;
  let started = false; // true when the current record holds any character
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
      started = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
      started = true;
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      if (started) row.push(field);
      records.push(row);
      row = [];
      field = "";
      started = false;
    } else {
      field += ch;
      started = true;
    }
  }
  if (started) {
    row.push(field);
    records.push(row);
  }
  return records;
}

// Format one field: quote it only when needed.
function formatField(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function formatRows(rows) {
  return rows.map((r) => r.map(formatField).join(",") + "\n").join("");
}

module.exports = { parseRecords, formatRows };
