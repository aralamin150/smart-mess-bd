import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { assertFails, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { createMockUserToken } from "@firebase/util";
import {
  collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, runTransaction,
  serverTimestamp, setDoc, updateDoc, writeBatch
} from "firebase/firestore";
import { buildMonthlyCloseSnapshot } from "../assets/js/monthly-close-helpers.mjs";
import { closeWrites, monthlyCloseStore, reopenWrites } from "../assets/js/monthly-close-store.mjs";
import { buildFundTransaction, makeFundTransactionId } from "../assets/js/fund-helpers.mjs";

const month = "2025-05";
const openMonth = "2025-06";
const projectId = "demo-smart-mess";
let env;

before(async () => {
  const host = /^(localhost|127\.0\.0\.1):(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST ?? "");
  assert.ok(host, "Run this suite through the loopback Firestore Emulator for demo-smart-mess.");
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({ projectId, firestore: { host: host[1], port: Number(host[2]), rules } });
});
after(async () => env?.cleanup());

function controlData(baselineMonth = month) {
  return { baselineMonth, initializedAt: serverTimestamp(), initializedBy: "operator@example.test" };
}

async function fixture({ provisioned = true } = {}) {
  const messId = `close-audit-${randomUUID()}`;
  const path = `messes/${messId}`;
  const users = {};
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const batch = writeBatch(db);
    for (const [key, role, tenant, status, verified] of [
      ["manager", "manager", messId, "active", true],
      ["admin", "admin", messId, "Active", true],
      ["viewer", "viewer", messId, "active", true],
      ["unverified", "manager", messId, "active", false],
      ["disabled", "manager", messId, "disabled", true],
      ["outsider", "admin", `${messId}-other`, "active", true],
      ["legacy", "manager", "legacy_default", "active", true]
    ]) {
      const uid = `${key}-${randomUUID()}`;
      batch.set(doc(db, "users", uid), { role, messId: tenant, status });
      users[key] = { db: env.authenticatedContext(uid, { email_verified: verified }).firestore(), uid, role };
    }
    batch.set(doc(db, path), { name: "Synthetic Mess" });
    if (provisioned) batch.set(doc(db, `${path}/monthlyCloseControl/sequence`), controlData());
    batch.set(doc(db, `${path}/members/member-one`), { name: "Member One", status: "Active", advance: 0 });
    batch.set(doc(db, `${path}/fundTransactions/opening_balance`), { amountCents: 0, status: "verified" });
    batch.set(doc(db, `${path}/meals/seeded`), { date: `${month}-02`, memberId: "member-one", total: 1 });
    batch.set(doc(db, `${path}/expenses/seeded`), { date: `${month}-02`, month, category: "Bazaar", amount: 10 });
    batch.set(doc(db, `${path}/deposits/seeded`), {
      date: `${month}-02`, month, status: "PAID", amount: 10, memberId: "member-one", trxId: "legacy-seeded"
    });
    await batch.commit();
  });
  return { messId, path, ...users };
}

function stageClose(writer, path, actor, version, eventId, periodMonth = month, previousCloseId = null) {
  const { db, uid, role } = actor;
  const snapshot = buildMonthlyCloseSnapshot({
    period: {
      month: periodMonth, previousCloseId,
      members: [{ memberId: "member-one", name: "Member One", openingDueCents: 0,
        openingCreditCents: 0, periodDepositCents: 1000 }],
      periodSummary: { expenseCents: 0, activeExpenseCount: 0, mealRecordCount: 0, mealUnitsMilli: 0 }
    },
    version, actor: { uid, name: uid }, entries: [{ memberId: "member-one", confirmedChargeCents: 1000 }]
  });
  const writeState = version === 1 ? writer.set.bind(writer) : writer.update.bind(writer);
  writeState(doc(db, `${path}/monthlyCloses/${periodMonth}`), {
    ...snapshot, eventId, closedAt: serverTimestamp(), lastAction: "close"
  });
  writer.set(doc(db, `${path}/monthlyCloseEvents/${eventId}`), {
    action: "close", month: periodMonth, version, actorUid: uid, actorRole: role, actorName: uid,
    reason: null, snapshot, createdAt: serverTimestamp()
  });
}

function close(path, actor, version, eventId) {
  const batch = writeBatch(actor.db);
  stageClose(batch, path, actor, version, eventId);
  return batch.commit();
}

async function seedClosed({ path, manager }) {
  await env.withSecurityRulesDisabled((context) =>
    close(path, { ...manager, db: context.firestore() }, 1, "historical-close"));
}

function stageReopen(writer, path, actor, reason, eventId, version = 1, periodMonth = month) {
  const { db, uid, role } = actor;
  writer.update(doc(db, `${path}/monthlyCloses/${periodMonth}`), {
    status: "reopened", lastAction: "reopen", lastEventId: eventId,
    reopenedAt: serverTimestamp(), reopenedBy: uid, reopenReason: reason
  });
  writer.set(doc(db, `${path}/monthlyCloseEvents/${eventId}`), {
    action: "reopen", month: periodMonth, version, actorUid: uid, actorRole: role,
    actorName: uid, reason, createdAt: serverTimestamp()
  });
}

function reopen(path, actor, reason, version = 1) {
  const batch = writeBatch(actor.db);
  stageReopen(batch, path, actor, reason, "reopen-v" + version, version);
  return batch.commit();
}

test("only an active, verified manager or admin of the same tenant can close, reopen and read history", async () => {
  const setup = await fixture();
  const { path, manager, admin } = setup;
  for (const role of ["viewer", "unverified", "disabled", "outsider"]) {
    await assertFails(close(path, setup[role], 1, "close-v1"));
  }
  await close(path, manager, 1, "close-v1");
  const unauthenticated = env.unauthenticatedContext().firestore();
  for (const db of [unauthenticated, setup.viewer.db, setup.unverified.db, setup.disabled.db, setup.outsider.db]) {
    await assertFails(getDocFromServer(doc(db, `${path}/monthlyCloses/${month}`)));
    await assertFails(getDocFromServer(doc(db, `${path}/monthlyCloseEvents/close-v1`)));
    await assertFails(getDocsFromServer(collection(db, `${path}/monthlyCloseEvents`)));
  }
  for (const role of ["viewer", "unverified", "disabled", "outsider"]) {
    await assertFails(reopen(path, setup[role], "Correct confirmed charge"));
  }
  await assertFails(reopen(path, admin, ""));
  await assertFails(reopen(path, admin, "          "));
  await reopen(path, admin, "Correct confirmed charge");
  assert.equal((await getDocsFromServer(collection(manager.db, `${path}/monthlyCloseEvents`))).size, 2);
});

async function assertBaselineProtection(setup) {
  const { path, manager, admin, outsider, viewer, disabled, unverified } = setup;
  const baselineRef = (actor) => doc(actor.db, `${path}/monthlyCloseControl/sequence`);
  const original = (await getDocFromServer(baselineRef(manager))).data();
  assert.equal(original.baselineMonth, month);
  for (const actor of [outsider, viewer, disabled, unverified]) {
    await assertFails(getDocFromServer(baselineRef(actor)));
  }
  for (const actor of [manager, admin, outsider]) {
    await assertFails(setDoc(baselineRef(actor), controlData(openMonth)));
    await assertFails(updateDoc(baselineRef(actor), { baselineMonth: openMonth }));
    await assertFails(deleteDoc(baselineRef(actor)));
  }
  assert.deepEqual((await getDocFromServer(baselineRef(admin))).data(), original);
}

test("only a trusted provisioner can initialize, and tenant clients cannot change or delete the baseline", async () => {
  const setup = await fixture({ provisioned: false });
  for (const actor of [setup.manager, setup.admin, setup.outsider]) {
    await assertFails(setDoc(doc(actor.db, `${setup.path}/monthlyCloseControl/sequence`), controlData()));
    await assertFails(close(setup.path, actor, 1, "before-provisioning"));
  }
  await env.withSecurityRulesDisabled((context) =>
    setDoc(doc(context.firestore(), `${setup.path}/monthlyCloseControl/sequence`), controlData()));
  await assertBaselineProtection(setup);
  await close(setup.path, setup.manager, 1, "first-close");
});

test("baseline tenant read isolation and immutability hold independently of a close", async () => {
  await assertBaselineProtection(await fixture());
});

test("the approved baseline is the only initial close and gaps are rejected after initialization", async () => {
  const { path, manager } = await fixture();
  for (const ineligible of ["2025-04", openMonth, "2025-07"]) {
    const batch = writeBatch(manager.db);
    stageClose(batch, path, manager, 1, `blocked-${ineligible}`, ineligible);
    await assertFails(batch.commit());
  }
  await close(path, manager, 1, "close-may");
  const skip = writeBatch(manager.db);
  stageClose(skip, path, manager, 1, "skip-june", "2025-07");
  await assertFails(skip.commit());
  const next = writeBatch(manager.db);
  stageClose(next, path, manager, 1, "close-june", openMonth, "close-may");
  await next.commit();
  await assertFails(reopen(path, manager, "Earlier month is not the final close"));
});

test("historical snapshots and events remain readable while an uninitialized Mess cannot reopen", async () => {
  const setup = await fixture({ provisioned: false });
  const { path, manager } = setup;
  await seedClosed(setup);
  const state = doc(manager.db, `${path}/monthlyCloses/${month}`);
  const history = doc(manager.db, `${path}/monthlyCloseEvents/historical-close`);
  assert.equal((await getDocFromServer(state)).data().version, 1);
  assert.equal((await getDocFromServer(history)).data().snapshot.month, month);
  await assertFails(reopen(path, manager, "Needs operator baseline first"));
  assert.equal((await getDocFromServer(state)).data().status, "closed");
});

test("an adjacent close racing a reopen produces only one valid state and event transition", async (t) => {
  const { path, manager, admin } = await fixture();
  await close(path, manager, 1, "close-may");
  const next = writeBatch(manager.db);
  stageClose(next, path, manager, 1, "close-june", openMonth, "close-may");
  const results = await Promise.allSettled([next.commit(), reopen(path, admin, "Review opening balances again")]);
  const committed = results.filter((result) => result.status === "fulfilled").length;
  for (const [index, result] of results.entries()) {
    t.diagnostic(`${index === 0 ? "Next close" : "Prior reopen"}: ${result.reason?.message ?? "committed"}`);
  }
  const may = (await getDocFromServer(doc(manager.db, `${path}/monthlyCloses/${month}`))).data();
  const june = await getDocFromServer(doc(manager.db, `${path}/monthlyCloses/${openMonth}`));
  assert.equal(may.status, june.exists() || committed === 0 ? "closed" : "reopened");
  assert.equal((await getDocsFromServer(collection(manager.db, `${path}/monthlyCloseEvents`))).size, 1 + committed);
  assert.equal(committed, 1);
});

test("closed snapshot and event reject edits, deletes and a duplicate close", async () => {
  const { path, manager } = await fixture();
  for (const collectionName of ["monthlyCloses", "monthlyCloseEvents"]) {
    const batch = writeBatch(manager.db);
    stageClose({ set(ref, data) {
      if (ref.parent.id === collectionName) batch.set(ref, data);
    } }, path, manager, 1, "unpaired");
    await assertFails(batch.commit());
  }
  for (const alteration of [
    { month: openMonth }, { actorRole: "admin" },
    { version: 2 }, { snapshot: { contents: "Different from state" } }
  ]) {
    const batch = writeBatch(manager.db);
    stageClose({ set(ref, data) {
      batch.set(ref, ref.parent.id === "monthlyCloseEvents" ? { ...data, ...alteration } : data);
    } }, path, manager, 1, "mismatched");
    await assertFails(batch.commit());
  }
  await close(path, manager, 1, "close-v1");
  const state = doc(manager.db, `${path}/monthlyCloses/${month}`);
  const event = doc(manager.db, `${path}/monthlyCloseEvents/close-v1`);
  const original = (await getDocFromServer(event)).data();
  await assertFails(updateDoc(state, { totals: {} }));
  await assertFails(deleteDoc(state));
  await assertFails(updateDoc(event, { actorName: "Edited" }));
  await assertFails(deleteDoc(event));
  await assertFails(close(path, manager, 1, "duplicate"));
  assert.deepEqual((await getDocFromServer(event)).data(), original);
  assert.equal((await getDocsFromServer(collection(manager.db, `${path}/monthlyCloseEvents`))).size, 1);
});

test("two re-closes advance once each and preserve all earlier snapshots and reopen events", async () => {
  const { path, manager, admin } = await fixture();
  await close(path, manager, 1, "close-v1");
  const firstEvent = doc(manager.db, `${path}/monthlyCloseEvents/close-v1`);
  const original = (await getDocFromServer(firstEvent)).data();
  await assertFails(reopen(path, manager, "Manager cannot reopen a closed month"));
  await reopen(path, admin, "Correct confirmed charge");
  await close(path, manager, 2, "close-v2");
  const stale = writeBatch(manager.db);
  stageReopen(stale, path, admin, "This reason was entered for version one", "unique-stale-attempt", 1);
  await assertFails(stale.commit());
  const secondEvent = doc(manager.db, `${path}/monthlyCloseEvents/close-v2`);
  const second = (await getDocFromServer(secondEvent)).data();
  await reopen(path, admin, "Second authorized correction", 2);
  const attempts = await Promise.allSettled([
    close(path, manager, 3, "close-v3-a"), close(path, manager, 3, "close-v3-b")
  ]);
  assert.equal(attempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
  const state = (await getDocFromServer(doc(manager.db, `${path}/monthlyCloses/${month}`))).data();
  assert.equal(state.version, 3);
  assert.equal(state.reopenReason, "Second authorized correction");
  assert.deepEqual((await getDocFromServer(firstEvent)).data(), original);
  assert.deepEqual((await getDocFromServer(secondEvent)).data(), second);
  assert.equal((await getDocsFromServer(collection(manager.db, `${path}/monthlyCloseEvents`))).size, 5);
});

test("an authorized re-close with both adjacent states present fits the local Rules access budget", async () => {
  const { path, manager, admin } = await fixture();
  const july = "2025-07";
  await close(path, manager, 1, "close-may");
  for (const [periodMonth, eventId, predecessor] of [
    [openMonth, "close-june", "close-may"], [july, "close-july", "close-june"]
  ]) {
    const batch = writeBatch(admin.db);
    stageClose(batch, path, admin, 1, eventId, periodMonth, predecessor);
    await batch.commit();
  }
  for (const [periodMonth, eventId] of [[july, "reopen-july"], [openMonth, "reopen-june"]]) {
    // The Admin actor must write through the same Firestore instance as the batch.
    const batch = writeBatch(admin.db);
    stageReopen(batch, path, admin, "Verify adjacent period balance", eventId, 1, periodMonth);
    await batch.commit();
  }
  const reclose = writeBatch(admin.db);
  stageClose(reclose, path, admin, 2, "reclose-june", openMonth, "close-may");
  await reclose.commit();
  const june = (await getDocFromServer(doc(manager.db, `${path}/monthlyCloses/${openMonth}`))).data();
  const later = (await getDocFromServer(doc(manager.db, `${path}/monthlyCloses/${july}`))).data();
  assert.equal(june.version, 2);
  assert.equal(later.status, "reopened");
  assert.equal((await getDocsFromServer(collection(manager.db, `${path}/monthlyCloseEvents`))).size, 6);
});

test("concurrent closes and reopens of one month each commit one matching event", async () => {
  const { path, manager, admin } = await fixture();
  const stateRef = doc(manager.db, `${path}/monthlyCloses/${month}`);
  const eventsRef = collection(manager.db, `${path}/monthlyCloseEvents`);
  const attempts = [manager, admin].map((actor, index) => runTransaction(actor.db, async (transaction) => {
    const state = await transaction.get(doc(actor.db, `${path}/monthlyCloses/${month}`));
    if (state.exists()) throw new Error("Month already closed");
    stageClose(transaction, path, actor, 1, `close-${index}`);
  }));
  const results = await Promise.allSettled(attempts);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const state = (await getDocFromServer(stateRef)).data();
  const events = await getDocsFromServer(eventsRef);
  assert.deepEqual(events.docs.map((item) => item.id), [state.eventId]);

  const managerReopen = writeBatch(manager.db);
  stageReopen(managerReopen, path, manager, "Manager must not reopen", "reopen-manager-denied");
  await assertFails(managerReopen.commit());
  const reopens = [admin].map((actor, index) => runTransaction(actor.db, async (transaction) => {
    const live = await transaction.get(doc(actor.db, `${path}/monthlyCloses/${month}`));
    if (live.data().status !== "closed") throw new Error("Month already reopened");
    stageReopen(transaction, path, actor, "Correct confirmed charge", `reopen-${index}`);
  }));
  const reopenResults = await Promise.allSettled(reopens);
  assert.equal(reopenResults.filter((result) => result.status === "fulfilled").length, 1);
  const reopened = (await getDocFromServer(stateRef)).data();
  const history = await getDocsFromServer(eventsRef);
  assert.equal(reopened.status, "reopened");
  assert.deepEqual(history.docs.map((item) => item.id), [state.eventId, reopened.lastEventId]);
});

async function assertOrdinarySourceLocks({ path, manager, legacy }) {
  const { db } = manager;
  for (const name of ["meals", "expenses", "deposits"]) {
    const existing = doc(db, `${path}/${name}/seeded`);
    const newRecord = doc(db, `${path}/${name}/new`);
    const original = (await getDocFromServer(existing)).data();
    await assertFails(setDoc(newRecord, original));
    await assertFails(updateDoc(existing, { note: "Correction" }));
    await assertFails(deleteDoc(existing));
    await assertFails(setDoc(doc(legacy.db, name, "top-level"), original));
    assert.deepEqual((await getDocFromServer(existing)).data(), original);
  }
  const openMeal = doc(db, `${path}/meals/open`);
  const closedMeal = doc(db, `${path}/meals/seeded`);
  const batch = writeBatch(db);
  batch.set(openMeal, { date: `${openMonth}-01`, total: 1, createdBy: manager.uid });
  batch.update(closedMeal, { total: 2 });
  await assertFails(batch.commit());
  await assertFails(runTransaction(db, async (transaction) => {
    await transaction.get(closedMeal);
    transaction.update(closedMeal, { total: 2 });
  }));
  assert.equal((await getDocFromServer(openMeal)).exists(), false);
  await setDoc(openMeal, { date: `${openMonth}-01`, total: 1, createdBy: manager.uid });
  await setDoc(doc(db, `${path}/expenses/open`), { date: `${openMonth}-01`, category: "Bazaar", amount: 10 });
}

test("closed meals, expenses and legacy deposits reject ordinary CRUD and atomic writes", async () => {
  const setup = await fixture();
  await close(setup.path, setup.manager, 1, "close-v1");
  await assertOrdinarySourceLocks(setup);
});

test("an existing closed snapshot locks source writes independently of a new close", async () => {
  const setup = await fixture();
  await seedClosed(setup);
  await assertOrdinarySourceLocks(setup);
});

function depositBatch(setup, period, reference) {
  const { messId, path, manager: { db, uid, role } } = setup;
  const date = `${period}-03`;
  const amountCents = 1025;
  const amount = amountCents / 100;
  const transactionId = makeFundTransactionId("member_deposit", reference);
  const auditId = `audit-${reference}`;
  const member = { id: "member-one", name: "Member One" };
  const note = "Verified deposit receipt";
  const batch = writeBatch(db);
  batch.set(doc(db, `${path}/deposits/${transactionId}`), {
    messId, member: member.name, memberId: member.id, amount, amountCents, method: "Cash",
    trxId: reference, receiptNo: `RCT-${reference}`, note, status: "PAID", date, month: period,
    fundTransactionId: transactionId, createdBy: uid, createdAt: serverTimestamp()
  });
  batch.set(doc(db, `${path}/fundTransactions/${transactionId}`), buildFundTransaction({
    messId, type: "member_deposit", amountCents, date, createdBy: uid, createdByName: uid,
    description: note, reference, relatedType: "deposit", relatedRecordId: transactionId,
    member, auditId, createdAt: serverTimestamp(), confirmedActual: true
  }));
  batch.set(doc(db, `${path}/membershipAudit/${auditId}`), {
    recordType: "fund", messId, actorUid: uid, actorRole: role, recordId: transactionId,
    action: "fund_member_deposit", before: null, after: { amountCents }, reason: note, createdAt: serverTimestamp()
  });
  batch.update(doc(db, `${path}/members/${member.id}`), { advance: amount });
  return batch.commit();
}

function standaloneFundBatch(setup, period, reference) {
  const { messId, path, manager: { db, uid, role } } = setup;
  const date = `${period}-04`;
  const auditId = `audit-standalone-${reference}`;
  const transaction = buildFundTransaction({
    messId, type: "other_income", amountCents: 100, date, createdBy: uid,
    createdByName: uid, description: "Standalone period-lock check", reference,
    auditId, createdAt: serverTimestamp(), confirmedActual: true
  });
  const batch = writeBatch(db);
  batch.set(doc(db, `${path}/fundTransactions/${transaction.transactionId}`), transaction);
  batch.set(doc(db, `${path}/membershipAudit/${auditId}`), {
    recordType: "fund", messId, actorUid: uid, actorRole: role,
    recordId: transaction.transactionId, action: "fund_other_income",
    before: null, after: { amountCents: 100 }, reason: "Standalone period-lock check",
    createdAt: serverTimestamp()
  });
  return batch.commit();
}

function standaloneReconciliationBatch(setup, period, suffix) {
  const { messId, path, manager: { db, uid, role } } = setup;
  const reconciliationId = `20250504_${suffix}`;
  const auditId = `audit-reconciliation-${suffix}`;
  const batch = writeBatch(db);
  batch.set(doc(db, `${path}/fundReconciliations/${reconciliationId}`), {
    reconciliationId, messId, reference: "period-lock-check", date: `${period}-05`,
    ledgerBalanceCents: 100, physicalBalanceCents: 100, differenceCents: 0,
    note: "Standalone period-lock check", createdBy: uid, createdByName: uid,
    createdAt: serverTimestamp(), auditId, adjustmentTransactionId: null
  });
  batch.set(doc(db, `${path}/membershipAudit/${auditId}`), {
    recordType: "fund", messId, actorUid: uid, actorRole: role,
    recordId: reconciliationId, action: "fund_reconciliation_created",
    before: null, after: { differenceCents: 0 }, reason: "Standalone period-lock check",
    createdAt: serverTimestamp()
  });
  return batch.commit();
}

function personalExpenseBatch(setup, period, suffix) {
  const { messId, path, manager: { db, uid, role } } = setup;
  const expenseId = `personal-period-${suffix}`;
  const auditId = `audit-personal-period-${suffix}`;
  const batch = writeBatch(db);
  batch.set(doc(db, `${path}/personalExpenses/${expenseId}`), {
    expenseType: "personal", title: "Period lock check", category: "Personal Food",
    amount: 10, amountCents: 1000, date: `${period}-06`, month: period,
    billingMonth: period, description: "Standalone period-lock check", memberId: "member-one",
    memberName: "Member One", paymentSource: "mess_fund", payingMemberId: null,
    payingMemberName: null, personallyPaidCents: 0, fundIntegrationStatus: "unavailable",
    reimbursementStatus: "not_applicable", receiptReference: "", createdBy: uid,
    createdAt: serverTimestamp(), updatedAt: serverTimestamp(), status: "active", voidReason: null,
    lastAuditId: auditId, messId,
    reimbursementPayableCents: null, reimbursementApprovedBy: null,
    reimbursementApprovedAt: null, reimbursementTransactionId: null,
    reimbursementSettledAt: null, reimbursementSettledBy: null, reimbursementSettledCents: null
  });
  batch.set(doc(db, `${path}/membershipAudit/${auditId}`), {
    recordType: "expense", messId, actorUid: uid, actorRole: role, recordId: expenseId,
    action: "personal_created", before: null, after: { expenseType: "personal" },
    reason: null, createdAt: serverTimestamp()
  });
  return batch.commit();
}

test("closed periods reject standalone Fund, reconciliation and Personal Expense writes", async () => {
  const setup = await fixture();
  await env.withSecurityRulesDisabled((context) => setDoc(
    doc(context.firestore(), `${setup.path}/moduleSettings/personalExpense`),
    { messId: setup.messId, enabled: true }
  ));
  await env.withSecurityRulesDisabled((context) => setDoc(
    doc(context.firestore(), `${setup.path}/monthlyCloses/${month}`),
    { status: "closed" }
  ));
  await assertFails(standaloneFundBatch(setup, month, "closed-income"));
  await assertFails(standaloneReconciliationBatch(setup, month, "closed-reconciliation"));
  await assertFails(personalExpenseBatch(setup, month, "closed-personal"));
  await assertFails(depositBatch(setup, month, "closed-deposit-after-lock"));
  await standaloneFundBatch(setup, openMonth, "open-income");
  await standaloneReconciliationBatch(setup, openMonth, "open-reconciliation");
  await personalExpenseBatch(setup, openMonth, "open-personal");
  await depositBatch(setup, openMonth, "open-deposit-after-lock");
});

async function assertAuditedDepositLocks(setup) {
  const { path, manager } = setup;
  await assertFails(depositBatch(setup, month, "closed-deposit"));
  const closedId = makeFundTransactionId("member_deposit", "closed-deposit");
  for (const name of ["deposits", "fundTransactions"]) {
    assert.equal((await getDocFromServer(doc(manager.db, `${path}/${name}/${closedId}`))).exists(), false);
  }
  await depositBatch(setup, openMonth, "open-deposit");
  await assertFails(depositBatch(setup, openMonth, "open-deposit"));
}

test("closed periods reject the complete audited deposit and Fund batch", async () => {
  const setup = await fixture();
  await close(setup.path, setup.manager, 1, "close-v1");
  await assertAuditedDepositLocks(setup);
});

test("audited Fund batches respect an existing closed snapshot and still commit in an open period", async () => {
  const setup = await fixture();
  await seedClosed(setup);
  await assertAuditedDepositLocks(setup);
});

test("Rules use the server calendar and require the current adjacent predecessor event", async () => {
  const { path, manager } = await fixture();
  const initial = writeBatch(manager.db);
  const future = (new Date().getUTCFullYear() + 1) + "-01";
  stageClose(initial, path, manager, 1, "future-close", future);
  await assertFails(initial.commit());
  await close(path, manager, 1, "close-v1");
  for (const reference of [null, "unrelated-event"]) {
    const invalid = writeBatch(manager.db);
    stageClose(invalid, path, manager, 1, "close-next", openMonth, reference);
    await assertFails(invalid.commit());
  }
  const next = writeBatch(manager.db);
  stageClose(next, path, manager, 1, "close-next", openMonth, "close-v1");
  await next.commit();
  await assertFails(reopen(path, manager, "Adjacent month carries this balance"));
});

test("Rules reject an atomic commit that closes a month and inserts a source record in that month", async () => {
  const { path, manager } = await fixture();
  const batch = writeBatch(manager.db);
  stageClose(batch, path, manager, 1, "mixed-close");
  const expense = doc(manager.db, `${path}/expenses/mixed`);
  batch.set(expense, { date: `${month}-07`, category: "Bazaar", amount: 12 });
  await assertFails(batch.commit());
  assert.equal((await getDocFromServer(expense)).exists(), false);
  const state = doc(manager.db, `${path}/monthlyCloses/${month}`);
  assert.equal((await getDocFromServer(state)).exists(), false);
  await setDoc(expense, { date: `${month}-07`, category: "Bazaar", amount: 12 });
  await close(path, manager, 1, "separate-close");
});

function restStore({ messId, manager }, authActor = manager) {
  return monthlyCloseStore({
    projectId, messId, origin: "http://" + process.env.FIRESTORE_EMULATOR_HOST,
    getToken: async () => createMockUserToken({ sub: authActor.uid, email_verified: true }, projectId)
  });
}

function restClose({ manager }, reviewed, eventId) {
  return (sources) => closeWrites({
    month, reviewed, eventId, actor: { ...manager, name: manager.uid },
    entries: [{ memberId: "member-one", openingDueCents: 0, openingCreditCents: 0, confirmedChargeCents: 1000 }]
  }, sources);
}

test("the production REST workflow closes, reopens twice, and writes three immutable snapshots", async () => {
  const setup = await fixture();
  const store = restStore(setup);
  const storeAdmin = restStore(setup, setup.admin);
  const { path, manager, admin } = setup;
  const actor = { uid: admin.uid, role: admin.role, name: admin.uid };
  for (let version = 1; version <= 3; version++) {
    const preview = await store.read();
    await store.transact(restClose(setup, preview, "rest-close-" + version));
    const state = (await getDocFromServer(doc(manager.db, `${path}/monthlyCloses/${month}`))).data();
    assert.equal(state.version, version);
    assert.equal(state.members[0].closingDueCents, 0);
    if (version === 3) break;
    await storeAdmin.transact((sources) => reopenWrites({
      month, reviewed: state, eventId: "rest-reopen-" + version, actor, reason: "Confirm amended charge"
    }, sources), { lifecycleOnly: true });
  }
  const history = await getDocsFromServer(collection(manager.db, `${path}/monthlyCloseEvents`));
  assert.deepEqual(history.docs.map((item) => [item.data().action, item.data().version]), [
    ["close", 1], ["close", 2], ["close", 3], ["reopen", 1], ["reopen", 2]
  ]);
});

async function assertNoClose({ manager, path }) {
  const state = await getDocFromServer(doc(manager.db, `${path}/monthlyCloses/${month}`));
  assert.equal(state.exists(), false);
  const history = await getDocsFromServer(collection(manager.db, `${path}/monthlyCloseEvents`));
  assert.equal(history.size, 0);
}

async function runConcurrentSourceWrite(setup, competingWrite, eventId) {
  const store = restStore(setup);
  const preview = await store.read();
  const buildWrites = restClose(setup, preview, eventId);
  let competing;
  const [closeResult] = await Promise.allSettled([store.transact(async (sources) => {
    const writes = buildWrites(sources);
    competing = await competingWrite();
    return writes;
  })]);
  assert.ok(competing, closeResult.reason?.message);
  return { store, competing, closeResult };
}

async function competingWriteResult(token, write) {
  // The SDK retries ABORTED writes. Capture the competing request's first response for ordering evidence.
  const database = `projects/${projectId}/databases/(default)`;
  const host = process.env.FIRESTORE_EMULATOR_HOST ?? "";
  assert.match(host, /^(localhost|127\.0\.0\.1):\d+$/);
  const url = `http://${host}/v1/${database}/documents:commit`;
  const response = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ writes: [write(`${database}/documents`)] }),
    signal: AbortSignal.timeout(10000)
  });
  const result = await response.json();
  return { ok: response.ok, status: result.error?.status, message: result.error?.message };
}

async function commitCompetingWrite(token, write) {
  return competingWriteResult(token, write);
}

test("the REST close transaction serializes concurrent source edits and inserts", async (t) => {
  for (const operation of ["edit", "insert"]) {
    await t.test(`competing source ${operation}`, async () => {
      const setup = await fixture();
      const { admin, manager, path } = setup;
      const token = createMockUserToken({ sub: admin.uid, email_verified: true }, projectId);
      const outcome = await runConcurrentSourceWrite(setup, () => commitCompetingWrite(token, (documents) => operation === "edit"
        ? { update: { name: `${documents}/${path}/deposits/seeded`, fields: { amount: { integerValue: "12" } } },
          updateMask: { fieldPaths: ["amount"] }, currentDocument: { exists: true } }
        : { update: { name: `${documents}/${path}/expenses/concurrent`, fields: {
          date: { stringValue: `${month}-09` }, category: { stringValue: "Bazaar" }, amount: { integerValue: "30" }
        } }, currentDocument: { exists: false } }), "serialized-close");
      if (outcome.competing.ok) {
        assert.equal(outcome.closeResult.status, "rejected");
        assert.match(outcome.closeResult.reason.message, /conflicted/);
        await assertNoClose(setup);
      } else {
        assert.equal(outcome.closeResult.status, "fulfilled", outcome.closeResult.reason?.message);
        assert.ok(["ABORTED", "PERMISSION_DENIED"].includes(outcome.competing.status), outcome.competing.message);
        const state = await getDocFromServer(doc(manager.db, `${path}/monthlyCloses/${month}`));
        assert.equal(state.data().eventId, "serialized-close");
        if (operation === "edit") {
          assert.equal((await getDocFromServer(doc(manager.db, `${path}/deposits/seeded`))).data().amount, 10);
        } else {
          assert.equal((await getDocFromServer(doc(manager.db, `${path}/expenses/concurrent`))).exists(), false);
        }
      }
    });
  }
});

test("the REST close transaction serializes a concurrent source deletion", async () => {
  const setup = await fixture();
  const meal = doc(setup.manager.db, `${setup.path}/meals/seeded`);
  const token = createMockUserToken({ sub: setup.admin.uid, email_verified: true }, projectId);
  const outcome = await runConcurrentSourceWrite(setup, () => commitCompetingWrite(token, (documents) =>
    ({ delete: `${documents}/${meal.path}`, currentDocument: { exists: true } })), "serialized-delete-close");
  if (outcome.competing.ok) {
    assert.equal(outcome.closeResult.status, "rejected");
    assert.match(outcome.closeResult.reason.message, /conflicted/);
    await assertNoClose(setup);
    assert.equal((await getDocFromServer(meal)).exists(), false);
  } else {
    assert.equal(outcome.closeResult.status, "fulfilled", outcome.closeResult.reason?.message);
    assert.ok(["ABORTED", "PERMISSION_DENIED"].includes(outcome.competing.status), outcome.competing.message);
    assert.equal((await getDocFromServer(meal)).exists(), true);
    const state = await getDocFromServer(doc(setup.manager.db, `${setup.path}/monthlyCloses/${month}`));
    assert.equal(state.data().eventId, "serialized-delete-close");
  }
});

test("a concurrent duplicate legacy receipt cannot enter while the close transaction holds its source locks", async () => {
  const setup = await fixture();
  const outcome = await runConcurrentSourceWrite(setup, () => commitCompetingWrite("owner", (documents) => ({
    update: { name: `${documents}/${setup.path}/deposits/concurrent-receipt`, fields: {
      date: { stringValue: `${month}-02` }, month: { stringValue: month }, status: { stringValue: "PAID" },
      amount: { integerValue: "10" }, memberId: { stringValue: "member-one" }, trxId: { stringValue: "legacy-seeded" }
    } }, currentDocument: { exists: false }
  })), "serialized-receipt-close");
  if (outcome.competing.ok) {
    assert.equal(outcome.closeResult.status, "rejected");
    assert.match(outcome.closeResult.reason.message, /conflicted/);
    await assertNoClose(setup);
  } else {
    assert.equal(outcome.closeResult.status, "fulfilled", outcome.closeResult.reason?.message);
    assert.ok(["ABORTED", "PERMISSION_DENIED"].includes(outcome.competing.status), outcome.competing.message);
    const receipt = await getDocFromServer(doc(setup.manager.db, `${setup.path}/deposits/concurrent-receipt`));
    assert.equal(receipt.exists(), false);
    const state = await getDocFromServer(doc(setup.manager.db, `${setup.path}/monthlyCloses/${month}`));
    assert.equal(state.data().eventId, "serialized-receipt-close");
  }
});

test("an overlapping authorized period write and close cannot both commit", async (t) => {
  const mutations = {
    insert: (root) => ({ update: { name: `${root}/expenses/overlap`, fields: {
      date: { stringValue: `${month}-09` }, category: { stringValue: "Bazaar" }, amount: { integerValue: "30" }
    } }, currentDocument: { exists: false } }),
    update: (root) => ({ update: { name: `${root}/deposits/seeded`, fields: { amount: { integerValue: "12" } } },
      updateMask: { fieldPaths: ["amount"] }, currentDocument: { exists: true } }),
    delete: (root) => ({ delete: `${root}/meals/seeded`, currentDocument: { exists: true } })
  };

  for (const [operation, mutation] of Object.entries(mutations)) {
    await t.test(operation, async (scenario) => {
      const setup = await fixture();
      const { manager, admin, path } = setup;
      const token = createMockUserToken({ sub: admin.uid, email_verified: true }, projectId);
      const store = restStore(setup);
      const buildWrites = restClose(setup, await store.read(), `overlap-${operation}`);
      let competing;
      const [closeResult] = await Promise.allSettled([store.transact((sources) => {
        const writes = buildWrites(sources);
        // Start the competing request after the queries, but allow the close to proceed to commit.
        competing = competingWriteResult(token, (documents) => mutation(`${documents}/${path}`));
        void competing.catch(() => {});
        return writes;
      })]);
      assert.ok(competing, closeResult.reason?.message);
      const source = await competing;
      scenario.diagnostic(`Close ${closeResult.status}; source ${source.ok ? "committed" : source.status}`);
      if (source.ok) {
        assert.equal(closeResult.status, "rejected");
        assert.match(closeResult.reason.message, /conflicted/);
        await assertNoClose(setup);
      } else {
        assert.equal(closeResult.status, "fulfilled", closeResult.reason?.message);
        assert.ok(["PERMISSION_DENIED", "ABORTED"].includes(source.status), source.message);
        const state = await getDocFromServer(doc(manager.db, `${path}/monthlyCloses/${month}`));
        assert.equal(state.data().eventId, `overlap-${operation}`);
      }
    });
  }
});
