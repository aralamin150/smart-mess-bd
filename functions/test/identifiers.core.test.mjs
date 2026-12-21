import test from "node:test";
import assert from "node:assert/strict";
import { buildMemberId, buildMessId } from "../src/core/identifiers.js";

test("Mess IDs use year, Mess initials, manager initial and a server serial", () => {
  assert.equal(buildMessId(2026, "Smart Mess BD", "Manager Alamin", 1), "26SMBM01");
  assert.equal(buildMessId(2026, "Smart Mess BD", "Manager Alamin", 12), "26SMBM12");
  assert.equal(buildMessId(2027, "Smart Mess BD", "Manager Alamin", 1), "27SMBM01");
});

test("Member IDs use a three-digit per-Mess serial", () => {
  assert.equal(buildMemberId("26SMBM02", 1), "26SMBM02-U001");
  assert.equal(buildMemberId("26SMBM02", 2), "26SMBM02-U002");
  assert.equal(buildMemberId("26SMBM02", 1000), "26SMBM02-U1000");
});

test("identifier builders reject invalid serials and identifiers", () => {
  assert.throws(() => buildMessId(2026, "Mess", "Manager", 0), /serial/);
  assert.throws(() => buildMemberId("bad/mess", 1), /messId/);
});
