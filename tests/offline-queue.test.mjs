import "fake-indexeddb/auto";
import test from "node:test";
import assert from "node:assert/strict";

import {
  queueMealEntry,
  listPendingMealEntries,
  markPendingMealConflict,
  removePendingMealEntry,
  queueBazaarBill,
  listPendingBazaarBills,
  markPendingBazaarConflict,
  removePendingBazaarBill
} from "../assets/js/offline-queue.js";

const meal = (messId, uid, targetId, data) =>
  queueMealEntry({ messId, uid, targetId, data });
const mealOperationId = (messId, uid, targetId) =>
  JSON.stringify([messId, uid, targetId]);

test("Meal queue validates identity and isolates pending records by tenant and user", async () => {
  await assert.rejects(meal("", "user-a", "meal-a", { count: 1 }), /verified Mess/);
  await assert.rejects(meal("mess-a", "", "meal-a", { count: 1 }), /verified Mess/);
  await assert.rejects(meal("mess-a", "user-a", "", { count: 1 }), /verified Mess/);

  const first = await meal("mess-a", "user-a", "meal-a", { count: 2 });
  await meal("mess-b", "user-a", "meal-b", { count: 3 });
  await meal("mess-a", "user-b", "meal-c", { count: 4 });

  assert.equal(first.status, "pending");
  assert.deepEqual(
    (await listPendingMealEntries("mess-a", "user-a")).map(item => item.targetId),
    ["meal-a"]
  );
  assert.deepEqual(await listPendingMealEntries("mess-a", "unknown-user"), []);
});

test("Meal queue deduplicates identical retries and rejects changed or conflicted retries", async () => {
  const data = { count: 2, note: "Dinner" };
  const first = await meal("mess-meal-retry", "user-meal-retry", "meal-retry", data);
  const retry = await meal("mess-meal-retry", "user-meal-retry", "meal-retry", data);
  assert.equal(retry.operationId, first.operationId);
  assert.equal(retry.createdAt, first.createdAt);
  await assert.rejects(
    meal("mess-meal-retry", "user-meal-retry", "meal-retry", { count: 3 }),
    /already.*waiting|আগে সেটি Sync/
  );

  await markPendingMealConflict(first.operationId, "Server record changed");
  await assert.rejects(
    meal("mess-meal-retry", "user-meal-retry", "meal-retry", data),
    /Sync-এর অপেক্ষায়|Sync/
  );
  assert.equal((await listPendingMealEntries("mess-meal-retry", "user-meal-retry"))[0].status, "conflict");
  await removePendingMealEntry(first.operationId);
  assert.deepEqual(await listPendingMealEntries("mess-meal-retry", "user-meal-retry"), []);
});

test("Bazar queue validates identity, scopes records and deduplicates safe retries", async () => {
  await assert.rejects(
    queueBazaarBill({ messId: "", uid: "user-bazar", operationId: "bill-a", bill: { amount: 10 } }),
    /verified Mess/
  );
  const input = {
    messId: "mess-bazar",
    uid: "user-bazar",
    operationId: "bill-bazar-1",
    bill: { amount: 125, date: "2026-12-19" }
  };
  const first = await queueBazaarBill(input);
  const retry = await queueBazaarBill(input);
  assert.equal(first.createdAt, retry.createdAt);
  assert.equal(retry.status, "pending");
  await queueBazaarBill({ ...input, messId: "other-mess", operationId: "bill-bazar-2" });
  assert.deepEqual(
    (await listPendingBazaarBills("mess-bazar", "user-bazar")).map(item => item.operationId),
    ["bill-bazar-1"]
  );
  assert.deepEqual(await listPendingBazaarBills("mess-bazar", "other-user"), []);
});

test("Bazar queue rejects changed or conflicted retries and removes only the requested operation", async () => {
  const input = {
    messId: "mess-bazar-conflict",
    uid: "user-bazar-conflict",
    operationId: "bill-bazar-conflict",
    bill: { amount: 80 }
  };
  const first = await queueBazaarBill(input);
  await assert.rejects(
    queueBazaarBill({ ...input, bill: { amount: 81 } }),
    /already.*Queue|যাচাই প্রয়োজন/
  );
  await markPendingBazaarConflict(first.operationId, "Bill changed remotely");
  await assert.rejects(queueBazaarBill(input), /Queue-তে আছে|যাচাই প্রয়োজন/);
  assert.equal((await listPendingBazaarBills(input.messId, input.uid))[0].status, "conflict");
  await removePendingBazaarBill(first.operationId);
  assert.deepEqual(await listPendingBazaarBills(input.messId, input.uid), []);
});
