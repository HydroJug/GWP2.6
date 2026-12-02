// Run with `npm test`. The result mustn't depend on the machine's own zone,
// so the script runs it under TZ=UTC and TZ=Pacific/Auckland.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromShopLocal, toShopLocal } from "./shopTime.js";

const DENVER = "America/Denver";

// [entered in store time, expected UTC instant]
const cases = {
  "ordinary days": [
    ["2026-01-15T09:00", "2026-01-15T16:00:00.000Z"], // MST, UTC-7
    ["2026-07-04T18:30", "2026-07-05T00:30:00.000Z"], // MDT, UTC-6, next UTC day
  ],
  // 2026-03-08: 02:00 MST jumps to 03:00 MDT.
  "spring forward": [
    ["2026-03-08T00:00", "2026-03-08T07:00:00.000Z"],
    ["2026-03-08T01:59", "2026-03-08T08:59:00.000Z"],
    ["2026-03-08T02:30", "2026-03-08T09:30:00.000Z"], // skipped; becomes 03:30 MDT
    ["2026-03-08T03:00", "2026-03-08T09:00:00.000Z"],
    ["2026-03-08T03:30", "2026-03-08T09:30:00.000Z"],
    ["2026-03-08T05:00", "2026-03-08T11:00:00.000Z"],
    ["2026-03-08T09:00", "2026-03-08T15:00:00.000Z"],
    ["2026-03-08T23:30", "2026-03-09T05:30:00.000Z"],
  ],
  // 2026-11-01: 02:00 MDT falls back to 01:00 MST.
  "fall back": [
    ["2026-11-01T00:30", "2026-11-01T06:30:00.000Z"],
    ["2026-11-01T01:30", "2026-11-01T07:30:00.000Z"], // happens twice; first (MDT)
    ["2026-11-01T02:00", "2026-11-01T09:00:00.000Z"],
    ["2026-11-01T02:30", "2026-11-01T09:30:00.000Z"],
    ["2026-11-01T03:00", "2026-11-01T10:00:00.000Z"],
    ["2026-11-01T07:00", "2026-11-01T14:00:00.000Z"],
    ["2026-11-01T23:30", "2026-11-02T06:30:00.000Z"],
  ],
};

for (const [name, rows] of Object.entries(cases)) {
  test(`fromShopLocal: ${name} (Denver)`, () => {
    for (const [local, utc] of rows) assert.equal(fromShopLocal(local, DENVER), utc, local);
  });
}

test("every minute on both 2026 switch days round-trips, except the skipped hour", () => {
  for (const day of ["2026-03-08", "2026-11-01"]) {
    for (let m = 0; m < 24 * 60; m++) {
      const local = `${day}T${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      const skipped = day === "2026-03-08" && local >= `${day}T02:00` && local < `${day}T03:00`;
      if (!skipped) assert.equal(toShopLocal(fromShopLocal(local, DENVER), DENVER), local, local);
    }
  }
});

test("other zones", () => {
  assert.equal(fromShopLocal("2026-06-01T12:00", "UTC"), "2026-06-01T12:00:00.000Z");
  assert.equal(fromShopLocal("2026-06-01T12:00", "Asia/Kolkata"), "2026-06-01T06:30:00.000Z");
  // Southern hemisphere: Auckland springs forward 2026-09-27 02:00 -> 03:00.
  assert.equal(fromShopLocal("2026-09-27T03:30", "Pacific/Auckland"), "2026-09-26T14:30:00.000Z");
  assert.equal(fromShopLocal("2026-09-27T01:30", "Pacific/Auckland"), "2026-09-26T13:30:00.000Z");
});

test("bad input", () => {
  assert.equal(fromShopLocal("", DENVER), null);
  assert.equal(fromShopLocal(null, DENVER), null);
  assert.equal(fromShopLocal("not a date", DENVER), null);
  assert.equal(toShopLocal("", DENVER), "");
});
