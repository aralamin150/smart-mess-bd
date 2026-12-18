import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, before, after } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment
} from "@firebase/rules-unit-testing";
import {
  doc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
  setDoc,
  writeBatch
} from "firebase/firestore";
import { assertFixedExpenseInput } from "../assets/js/expense-helpers.mjs";

const host = /^(localhost|127\.0\.0\.1):(\d+)$/.exec(
  process.env.FIRESTORE_EMULATOR_HOST ?? ""
);
assert.ok(host, "Run this suite through the loopback Firestore Emulator.");

let env;
before(async () => {
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({
    projectId: "demo-smart-mess-p25",
    firestore: { host: host[1], port: Number(host[2]), rules }
  });
});
after(async () => env?.cleanup());

function actor(uid, emailVerified = true) {
  return env.authenticatedContext(uid, { email_verified: emailVerified }).firestore();
}

function allocationsFor(members, count, method, amountCents) {
  const selected = members.slice(0, count).map((member) => ({ memberId: member.id }));
  if (method === "custom") {
    const amounts = selected.map((_, index) => index === 0
      ? amountCents - (count - 1)
      : 1);
    return selected.map((item, index) => ({ ...item, amountCents: amounts[index] }));
  }
  return selected;
}

function makeExpense({ members, count, method, messId, uid, id, auditId, role = "manager" }) {
  const amountCents = 3155;
  const input = assertFixedExpenseInput({
    title: `Fixed ${method} ${count}`,
    category: "Water",
    amountCents,
    date: "2026-12-10",
    billingMonth: "2026-12",
    description: "Rules matrix fixture",
    receiptReference: "P25",
    paymentSource: "mess_fund",
    allocationMethod: method,
    selectedMembers: allocationsFor(members, count, method, amountCents)
  }, members, "2026-12-10T08:00:00.000Z");
  const expense = {
    ...input,
    messId,
    status: "active",
    voidReason: null,
    createdBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastAuditId: auditId
  };
  const audit = {
    recordType: "expense",
    messId,
    actorUid: uid,
    actorRole: role,
    recordId: id,
    action: "fixed_created",
    before: null,
    after: {
      expenseType: "fixed",
      amountCents,
      category: input.category,
      status: "active",
      paymentSource: input.paymentSource,
      allocationMethod: input.allocationMethod,
      allocationSnapshot: input.allocationSnapshot,
      memberId: null
    },
    reason: null,
    createdAt: serverTimestamp()
  };
  const part = (partIndex) => ({
    recordType: "expense_allocation_part",
    messId,
    auditId,
    recordId: id,
    actorUid: uid,
    actorRole: role,
    action: "fixed_created",
    partIndex,
    allocations: input.allocationSnapshot
      .slice(partIndex === 0 ? 0 : 4, partIndex === 0 ? 4 : 7)
      .map((allocation) => ({ ...allocation })),
    allocationMethod: input.allocationMethod,
    amountCents,
    createdAt: serverTimestamp()
  });
  return { expense, audit, part0: part(0), part1: part(1) };
}

async function seedFixture(messId, members) {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const batch = writeBatch(db);
    for (const [uid, role, tenant] of [
      ["manager", "manager", messId],
      ["admin", "admin", messId],
      ["viewer", "viewer", messId],
      ["outsider", "manager", `${messId}-other`]
    ]) {
      batch.set(doc(db, "users", uid), { role, messId: tenant, status: "active" });
    }
    for (const member of members) {
      batch.set(doc(db, `messes/${messId}/members/${member.id}`), member.data);
    }
    batch.set(doc(db, `messes/${messId}/members/foreign`), {
      name: "Foreign", status: "active"
    });
    await batch.commit();
  });
}

async function pairedCreate(db, messId, id, auditId, payload) {
  const batch = writeBatch(db);
  batch.set(doc(db, `messes/${messId}/expenses/${id}`), payload.expense);
  batch.set(doc(db, `messes/${messId}/membershipAudit/${auditId}`), payload.audit);
  batch.set(doc(db, `messes/${messId}/membershipAudit/${auditId}/allocationParts/part0`), payload.part0);
  batch.set(doc(db, `messes/${messId}/membershipAudit/${auditId}/allocationParts/part1`), payload.part1);
  return batch.commit();
}

async function pairedCreateTransaction(db, messId, id, auditId, payload) {
  return runTransaction(db, async (transaction) => {
    transaction.set(doc(db, `messes/${messId}/expenses/${id}`), payload.expense);
    transaction.set(doc(db, `messes/${messId}/membershipAudit/${auditId}`), payload.audit);
    transaction.set(doc(db, `messes/${messId}/membershipAudit/${auditId}/allocationParts/part0`), payload.part0);
    transaction.set(doc(db, `messes/${messId}/membershipAudit/${auditId}/allocationParts/part1`), payload.part1);
  }, { maxAttempts: 1 });
}

test("Fixed Expense Rules matrix supports 1-7 members and denies invalid writes", async () => {
  const summary = [];
  const methods = ["equal", "selected", "custom"];
  for (const method of methods) {
    for (let count = 1; count <= 7; count += 1) {
      const messId = `p25-${method}-${count}-${randomUUID()}`;
      const members = Array.from({ length: 7 }, (_, index) => ({
        id: `member-${index}`,
        data: { name: `Member ${index}`, status: "active" }
      }));
      await seedFixture(messId, members);
      const manager = actor("manager");
      const admin = actor("admin");
      const viewer = actor("viewer");
      const outsider = actor("outsider");

      const id = `expense-${method}-${count}`;
      const auditId = `audit-${method}-${count}`;
      const payload = makeExpense({ members, count, method, messId, uid: "manager", id, auditId });
      await assertSucceeds(pairedCreate(manager, messId, id, auditId, payload));
      const saved = await getDocFromServer(doc(manager, `messes/${messId}/expenses/${id}`));
      assert.equal(saved.data().allocationSnapshot.length, count);

      const editAuditId = `${auditId}-edit`;
      const editBatch = writeBatch(manager);
      editBatch.update(doc(manager, `messes/${messId}/expenses/${id}`), {
        title: "Edited fixed expense",
        updatedAt: serverTimestamp(),
        lastAuditId: editAuditId
      });
      editBatch.set(doc(manager, `messes/${messId}/membershipAudit/${editAuditId}`), {
        recordType: "expense", messId, actorUid: "manager", actorRole: "manager",
        recordId: id, action: "fixed_updated", before: null, after: null,
        reason: "Correction", createdAt: serverTimestamp()
      });
      await assertSucceeds(editBatch.commit());
      assert.equal(
        (await getDocFromServer(doc(manager, `messes/${messId}/expenses/${id}`))).data().title,
        "Edited fixed expense"
      );

      const txId = `${id}-transaction`;
      const txAuditId = `${txId}-audit`;
      const txPayload = makeExpense({
        members, count, method, messId, uid: "manager", id: txId, auditId: txAuditId
      });
      await assertSucceeds(pairedCreateTransaction(
        manager, messId, txId, txAuditId, txPayload
      ));

      if (count === 7 && method === "custom") {
        const adminId = `${id}-admin`;
        const adminAuditId = `${adminId}-audit`;
        const adminPayload = makeExpense({
          members, count, method, messId, uid: "admin", role: "admin",
          id: adminId, auditId: adminAuditId
        });
        await assertSucceeds(pairedCreate(admin, messId, adminId, adminAuditId, adminPayload));
      }

      // Duplicate document/audit submission must not become an update.
      await assertFails(pairedCreate(manager, messId, id, auditId, payload));

      const invalidId = `${id}-invalid-total`;
      const invalid = makeExpense({
        members, count, method, messId, uid: "manager", id: invalidId, auditId: `${invalidId}-audit`
      });
      invalid.expense.allocationSnapshot[0].amountCents += 1;
      await assertFails(pairedCreate(
        manager, messId, invalidId, `${invalidId}-audit`, invalid
      ));

      if (method === "equal" && count > 1) {
        const unequalId = `${id}-unequal`;
        const unequal = makeExpense({
          members, count, method, messId, uid: "manager", id: unequalId,
          auditId: `${unequalId}-audit`
        });
        const first = unequal.expense.allocationSnapshot[0].amountCents;
        const second = unequal.expense.allocationSnapshot[1].amountCents;
        unequal.expense.allocationSnapshot[0].amountCents = first - 1;
        unequal.expense.allocationSnapshot[1].amountCents = second + 1;
        unequal.part0.allocations[0].amountCents -= 1;
        unequal.part0.allocations[1].amountCents += 1;
        await assertFails(pairedCreate(
          manager, messId, unequalId, `${unequalId}-audit`, unequal
        ));
      }

      const unauthorizedId = `${id}-viewer`;
      const unauthorized = makeExpense({
        members, count, method, messId, uid: "viewer", id: unauthorizedId,
        auditId: `${unauthorizedId}-audit`
      });
      unauthorized.audit.actorUid = "viewer";
      await assertFails(pairedCreate(
        viewer, messId, unauthorizedId, `${unauthorizedId}-audit`, unauthorized
      ));

      const crossId = `${id}-cross`;
      const cross = makeExpense({
        members, count, method, messId, uid: "outsider", id: crossId,
        auditId: `${crossId}-audit`
      });
      cross.audit.actorUid = "outsider";
      await assertFails(pairedCreate(
        outsider, messId, crossId, `${crossId}-audit`, cross
      ));

      const auditMismatchId = `${id}-audit-mismatch`;
      const auditMismatch = makeExpense({
        members, count, method, messId, uid: "manager", id: auditMismatchId,
        auditId: `${auditMismatchId}-audit`
      });
      auditMismatch.audit.recordId = `${auditMismatchId}-different`;
      await assertFails(pairedCreate(
        admin, messId, auditMismatchId, `${auditMismatchId}-audit`, auditMismatch
      ));

      summary.push(`${method}:${count}`);
    }
  }

  // A closed accounting period blocks a valid create (seven-member case).
  const closedMess = `p25-closed-${randomUUID()}`;
  const closedMembers = Array.from({ length: 7 }, (_, index) => ({
    id: `member-${index}`, data: { name: `Member ${index}`, status: "active" }
  }));
  await seedFixture(closedMess, closedMembers);
  await env.withSecurityRulesDisabled((context) => setDoc(
    doc(context.firestore(), `messes/${closedMess}/monthlyCloses/2026-12`),
    { status: "closed" }
  ));
  const closed = makeExpense({
    members: closedMembers, count: 7, method: "custom", messId: closedMess,
    uid: "manager", id: "closed-expense", auditId: "closed-audit"
  });
  await assertFails(pairedCreate(actor("manager"), closedMess, "closed-expense", "closed-audit", closed));

  assert.equal(summary.length, 21, "all allocation methods/counts must be exercised");
});
