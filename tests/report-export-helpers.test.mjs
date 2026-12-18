import test from "node:test";
import assert from "node:assert/strict";

import {
  moneyToCents,
  normalizeWorksheetRows,
  reportFileName,
  sumMoneyInCents
} from "../assets/js/report-helpers.mjs";

test("removes action columns and empty rows before spreadsheet export", ()=>{
  const rows = normalizeWorksheetRows([
    ["Member", "Due", "Action"],
    ["  Rahim ", "500 ৳", "Edit Delete"],
    ["", "", ""]
  ], 0);

  assert.deepEqual(rows, [
    ["Member", "Due"],
    ["Rahim", "500 ৳"]
  ]);
});

test("recognizes the Bengali action column label", ()=>{
  const rows = normalizeWorksheetRows([
    ["সদস্য", "বাকি", "কার্যক্রম"],
    ["করিম", "২৫০ ৳", "সম্পাদনা"]
  ], 0);

  assert.deepEqual(rows, [
    ["সদস্য", "বাকি"],
    ["করিম", "২৫০ ৳"]
  ]);
});

test("creates safe report file names and a fallback for empty titles", ()=>{
  assert.equal(reportFileName("Monthly Report / জুন"), "monthly-report-জুন");
  assert.equal(reportFileName(""), "mess-report");
});

test("sums monetary values in cents without floating point drift", ()=>{
  assert.equal(sumMoneyInCents([0.1, 0.2, "1.25", 1.005]), 256);
  assert.equal(moneyToCents(2.345), 235);
  assert.equal(moneyToCents(".5"), 50);
});

test("rejects invalid or negative financial amounts", ()=>{
  assert.throws(()=>moneyToCents(-1), /non-negative monetary amount/);
  assert.throws(()=>moneyToCents("not money"), /non-negative monetary amount/);
  assert.throws(()=>moneyToCents(" "), /non-negative monetary amount/);
  assert.throws(
    ()=>sumMoneyInCents([-1], ["expense record amount"]),
    /expense record amount/
  );
  assert.throws(
    ()=>sumMoneyInCents(["45035996273704.96", "45035996273704.96"]),
    /exceeds the supported range/
  );
});

