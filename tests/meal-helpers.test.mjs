import test from "node:test";
import assert from "node:assert/strict";

import {
  calculateAllTimeMealSummary,
  calculateMonthlyMealSummary,
  canManageMeals,
  formatCents,
  hasMealRecordChanged,
  isValidMealDate,
  mealQuantityToMilliUnits,
  mealRecordId,
  mealUnitsFromRecord,
  normalizeMealEntry,
  validateMealEntry
} from "../assets/js/meal-helpers.mjs";

const validEntry = {
  memberId: "member-1",
  member: "Rahim",
  date: "2026-06-15",
  breakfast: 1,
  lunch: 0,
  dinner: 1,
  guestMeals: 1
};

test("validates and normalizes meal entries and preserves existing meal units", ()=>{
  assert.deepEqual(normalizeMealEntry(validEntry), {
    memberId: "member-1",
    member: "Rahim",
    date: "2026-06-15",
    breakfast: 1,
    lunch: 0,
    dinner: 1,
    guestMeals: 1,
    total: 3,
    month: "2026-06"
  });
  assert.equal(mealUnitsFromRecord({
    breakfast: 1,
    lunch: 1,
    dinner: 0,
    guestMeal: 1,
    total: 3
  }), 3000);
  assert.equal(mealUnitsFromRecord({ total: 1.5 }), 1500);
  assert.equal(mealQuantityToMilliUnits("0.125"), 125);
  assert.throws(
    ()=>normalizeMealEntry({ ...validEntry, guestMeals: 0.5 }),
    /whole meal unit/
  );
});

test("rejects negative, invalid, excessive and inconsistent meal quantities", ()=>{
  assert.throws(
    ()=>normalizeMealEntry({ ...validEntry, guestMeals: -1 }),
    /between 0 and 1000/
  );
  assert.throws(
    ()=>normalizeMealEntry({ ...validEntry, guestMeals: "invalid" }),
    /between 0 and 1000/
  );
  assert.throws(
    ()=>normalizeMealEntry({ ...validEntry, breakfast: 0.5 }),
    /either 0 or 1/
  );
  assert.throws(
    ()=>normalizeMealEntry({ ...validEntry, guestMeals: 1001 }),
    /between 0 and 1000/
  );
  assert.throws(
    ()=>normalizeMealEntry({ ...validEntry, guestMeals: 0.1234 }),
    /three decimal places/
  );
  assert.throws(
    ()=>mealUnitsFromRecord({ breakfast: 1, dinner: 1, total: 1 }),
    /does not match/
  );
});

test("validates calendar dates and rejects duplicate member-day records", ()=>{
  assert.equal(isValidMealDate("2026-02-28"), true);
  assert.equal(isValidMealDate("2026-02-29"), false);
  assert.throws(
    ()=>normalizeMealEntry({ ...validEntry, date: "2026-02-30" }),
    /valid meal date/
  );
  assert.throws(
    ()=>validateMealEntry(validEntry, [{
      id: "existing",
      memberId: "member-1",
      member: "Rahim",
      date: "2026-06-15"
    }]),
    /already exists/
  );
  assert.equal(
    validateMealEntry(validEntry, [{
      id: "existing",
      memberId: "member-1",
      member: "Rahim",
      date: "2026-06-15"
    }], "existing").total,
    3
  );
});

test("detects stale concurrent edits without changing meal records", ()=>{
  const original = {
    memberId: "member-1",
    member: "Rahim",
    date: "2026-06-15",
    breakfast: 1,
    lunch: 0,
    dinner: 0,
    guestMeals: 0,
    total: 1,
    createdAt: "2026-06-15T08:00:00.000Z"
  };
  assert.equal(hasMealRecordChanged(original, { ...original }), false);
  assert.equal(hasMealRecordChanged(
    { ...original, updatedAt: new Date("2026-06-15T08:00:00.000Z") },
    { ...original, updatedAt: new Date("2026-06-15T08:00:00.000Z") }
  ), false);
  assert.equal(hasMealRecordChanged(
    { ...original, updatedAt: { toMillis: ()=>1000 } },
    { ...original, updatedAt: { toMillis: ()=>1000 } }
  ), false);
  assert.equal(
    hasMealRecordChanged(original, { ...original, lunch: 1, total: 2 }),
    true
  );
});

test("generates stable tenant-local record keys and gates manager actions", ()=>{
  assert.equal(
    mealRecordId("member/1", "2026-06-15", "Rahim"),
    "Rahim_2026-06-15"
  );
  assert.equal(
    mealRecordId("member/1", "2026-06-15", "R/Ahim"),
    "R%2FAhim_2026-06-15"
  );
  assert.equal(canManageMeals("admin"), true);
  assert.equal(canManageMeals("manager"), true);
  assert.equal(canManageMeals("viewer"), false);
  assert.equal(canManageMeals(undefined), false);
});

test("summarizes real month meal units by member and local date", ()=>{
  const summary = calculateMonthlyMealSummary([
    {
      id: "a",
      memberId: "m-1",
      member: "Rahim",
      date: "2026-06-01",
      breakfast: 1,
      lunch: 1,
      dinner: 0,
      guestMeals: 0,
      total: 2
    },
    {
      id: "b",
      memberId: "m-2",
      member: "Rahim",
      date: "2026-06-01",
      total: 1
    },
    {
      id: "c",
      memberId: "m-1",
      member: "Rahim",
      date: "2026-06-02",
      total: 0.5
    },
    {
      id: "other-month",
      memberId: "m-1",
      member: "Rahim",
      date: "2026-07-01",
      total: 8
    }
  ], "2026-06");

  assert.equal(summary.mealUnits, 3.5);
  assert.deepEqual(
    summary.members.map(({ memberId, mealUnits })=>[memberId, mealUnits]),
    [["m-1", 2.5], ["m-2", 1]]
  );
  assert.deepEqual(
    summary.daily.map(({ date, mealUnits })=>[date, mealUnits]),
    [["2026-06-01", 3], ["2026-06-02", 0.5]]
  );
  assert.equal(summary.costStatus, "unavailable");
  assert.equal(summary.mealRateCents, null);
});

test("aggregates legacy and current meal formats across real record months", ()=>{
  const summary = calculateAllTimeMealSummary([
    {
      id: "legacy",
      member: "Rahim",
      date: "2026-01-31",
      total: 1.5
    },
    {
      id: "current",
      memberId: "m-1",
      member: "Rahim",
      date: "2026-02-01",
      breakfast: 1,
      lunch: 0,
      dinner: 1,
      guestMeals: 0,
      total: 2
    }
  ]);

  assert.equal(summary.mealUnits, 3.5);
  assert.equal(summary.daily.length, 2);
  assert.equal(summary.warnings.length, 0);
});

test("accepts only a unique, verified consumed-food cost source", ()=>{
  const meals = [
    { memberId: "m-1", member: "Rahim", date: "2026-06-01", total: 2 },
    { memberId: "m-2", member: "Karim", date: "2026-06-01", total: 1 }
  ];
  const source = {
    kind: "verified_consumed_food",
    month: "2026-06",
    totalCostCents: 12345,
    sourceIds: ["consumption-1"]
  };
  const summary = calculateMonthlyMealSummary(meals, "2026-06", source);

  assert.equal(summary.costStatus, "verified");
  assert.equal(summary.verifiedFoodCostCents, 12345);
  assert.equal(summary.mealRateCents, 4115);
  assert.deepEqual(
    summary.members.map(({ memberId, mealCostCents })=>[memberId, mealCostCents]),
    [["m-2", 4115], ["m-1", 8230]]
  );

  const purchase = calculateMonthlyMealSummary(meals, "2026-06", {
    ...source,
    kind: "expense_purchase"
  });
  assert.equal(purchase.costStatus, "provisional");
  assert.equal(purchase.mealRateCents, null);

  const duplicated = calculateMonthlyMealSummary(meals, "2026-06", {
    ...source,
    sourceIds: [" same ", "same"]
  });
  assert.equal(duplicated.costStatus, "invalid");
  assert.equal(duplicated.mealRateCents, null);
});

test("uses deterministic cent rounding and protects zero-unit months", ()=>{
  const summary = calculateMonthlyMealSummary([
    { memberId: "m-1", member: "Rahim", date: "2026-06-01", total: 1 },
    { memberId: "m-2", member: "Karim", date: "2026-06-01", total: 2 }
  ], "2026-06", {
    kind: "verified_consumed_food",
    month: "2026-06",
    totalCostCents: 10000,
    sourceIds: ["consumption-1"]
  });
  assert.equal(summary.mealRateCents, 3333);
  assert.deepEqual(
    summary.members.map(({ member, mealCostCents })=>[member, mealCostCents]),
    [["Karim", 6666], ["Rahim", 3333]]
  );
  assert.equal(formatCents(10000), "100.00");
  assert.equal(formatCents(10005), "100.05");

  const zeroMeals = calculateMonthlyMealSummary([], "2026-06", {
    kind: "verified_consumed_food",
    month: "2026-06",
    totalCostCents: 0,
    sourceIds: ["consumption-empty"]
  });
  assert.equal(zeroMeals.mealRateCents, null);
  assert.ok(zeroMeals.warnings.some((warning)=>warning.includes("no meal units")));
});

test("omits corrupt or duplicate records and reports incomplete monthly data", ()=>{
  const summary = calculateMonthlyMealSummary([
    { id: "invalid-date", member: "Rahim", date: "2026-06-40", total: 1, month: "2026-06" },
    { id: "invalid-total", member: "Karim", date: "2026-06-01", total: -1 },
    { id: "duplicate-a", member: "Samir", date: "2026-06-02", total: 1 },
    { id: "duplicate-b", member: "Samir", date: "2026-06-02", total: 1 }
  ], "2026-06");

  assert.equal(summary.mealUnits, 0);
  assert.ok(summary.warnings.length >= 3);
});
