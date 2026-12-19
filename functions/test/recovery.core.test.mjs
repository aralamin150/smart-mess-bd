import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyRecovery,
  normalizeBackup,
  validateRecoveryApproval,
  summarizeClassification,
  validateFinancialRelationships,
  withDocumentId
} from "../lib/core/recovery.js";

function backup(overrides = {}) {
  return {
    metadata: { schemaVersion: "2.7.1-P09", tenantId: "mess-a" },
    collections: {
      members: [{ id: "member-1", name: "Rahim", messId: "mess-a" }],
      deposits: [{ id: "deposit-1", memberId: "member-1", amountCents: 1000, messId: "mess-a", fundTransactionId: "member_deposit__dep-1" }],
      fundTransactions: [{
        id: "member_deposit__dep-1", transactionId: "member_deposit__dep-1", type: "member_deposit",
        relatedType: "deposit", relatedRecordId: "deposit-1", memberId: "member-1", amountCents: 1000, messId: "mess-a"
      }],
      ...overrides
    }
  };
}

test("recovery validation rejects cross-Mess records, unsafe IDs, and invalid cents", () => {
  const result = normalizeBackup(backup({ expenses: [{ id: "../unsafe", messId: "mess-a" }] }), "mess-a");
  assert.equal(result.report.valid, false);
  assert.ok(result.report.issues.some(({ code }) => code === "invalid_document_id"));

  const mismatch = normalizeBackup(backup({ personalExpenses: [{ id: "personal-1", messId: "mess-b", amountCents: 10 }] }), "mess-a");
  assert.equal(mismatch.report.valid, false);
  assert.ok(mismatch.report.issues.some(({ code }) => code === "record_tenant_mismatch"));

  const badAmount = normalizeBackup(backup({ expenses: [{ id: "expense-1", amountCents: 1.5 }] }), "mess-a");
  assert.equal(badAmount.report.valid, false);
  assert.ok(badAmount.report.issues.some(({ code }) => code === "invalid_amount"));

  const zeroReconciliation = normalizeBackup(backup({
    fundReconciliations: [{ id: "recon-1", differenceCents: 0, messId: "mess-a" }]
  }), "mess-a");
  assert.equal(zeroReconciliation.report.valid, true);
});

test("financial relationships must point to tenant records in the backup or target", () => {
  const normalized = normalizeBackup(backup({
    deposits: [{ id: "deposit-1", memberId: "missing-member", amountCents: 1000, messId: "mess-a" }]
  }), "mess-a");
  assert.ok(normalized.payload);
  const issues = validateFinancialRelationships(normalized.payload, new Map([
    ["members", new Set()], ["fundTransactions", new Set()], ["deposits", new Set(["deposit-1"])]
  ]));
  assert.ok(issues.some(({ code }) => code === "missing_member"));

  const orphanDeposit = normalizeBackup(backup({
    deposits: [{ id: "deposit-2", memberId: "member-1", amountCents: 1000, messId: "mess-a" }]
  }), "mess-a");
  assert.ok(orphanDeposit.payload);
  const orphanDepositIssues = validateFinancialRelationships(orphanDeposit.payload, new Map([
    ["members", new Set(["member-1"])], ["fundTransactions", new Set()], ["deposits", new Set(["deposit-2"])]
  ]));
  assert.ok(orphanDepositIssues.some(({ code }) => code === "missing_fund_transaction"));
});

test("duplicate restoration is idempotent and conflicting records are never overwritten", () => {
  const normalized = normalizeBackup(backup(), "mess-a");
  assert.ok(normalized.payload);
  const existing = new Map([
    ["members/member-1", { name: "Rahim", messId: "mess-a" }],
    ["deposits/deposit-1", { memberId: "member-1", amountCents: 999, messId: "mess-a" }]
  ]);
  const classification = classifyRecovery(normalized.payload, existing);
  assert.ok(classification.duplicate.some(({ id }) => id === "member-1"));
  assert.ok(classification.conflicts.some(({ id }) => id === "deposit-1"));
  assert.ok(classification.restore.some(({ record }) => record.id === "member_deposit__dep-1"));
  const report = summarizeClassification(normalized.report, classification);
  assert.equal(report.valid, false);
  assert.equal(report.candidates, 1);
});

test("immutable audit history conflicts are create-only and a concurrent retry cannot overwrite it", () => {
  const normalized = normalizeBackup(backup({
    membershipAudit: [{ id: "audit-1", recordType: "role", action: "role_changed", messId: "mess-a" }]
  }), "mess-a");
  assert.ok(normalized.payload);
  const firstClassification = classifyRecovery(normalized.payload, new Map());
  assert.equal(firstClassification.conflicts.length, 0);
  const committed = new Map([["membershipAudit/audit-1", { recordType: "role", action: "role_changed", messId: "mess-a" }]]);
  const concurrentClassification = classifyRecovery(normalized.payload, committed);
  assert.ok(concurrentClassification.duplicate.some(({ id }) => id === "audit-1"));

  const tampered = classifyRecovery(normalized.payload, new Map([
    ["membershipAudit/audit-1", { recordType: "role", action: "tampered", messId: "mess-a" }]
  ]));
  assert.ok(tampered.conflicts.some(({ code }) => code === "conflicting_existing_record"));
});

test("unsupported user profiles are reported but never restored", () => {
  const normalized = normalizeBackup({ metadata: { schemaVersion: "2.7.1-P09", tenantId: "mess-a" }, collections: {
    users: [{ id: "user-1", messId: "mess-a", role: "admin" }]
  } }, "mess-a");
  assert.equal(normalized.report.valid, true);
  assert.deepEqual(normalized.report.unsupported, [{ collection: "users", count: 1 }]);
  assert.equal(normalized.payload.collections.users, undefined);
});

test("financial records require tenant fields and linked transaction relationships", () => {
  const missingTenant = normalizeBackup(backup({
    fundTransactions: [{
      id: "market_payment__expense-1", transactionId: "market_payment__expense-1",
      type: "market_payment", relatedType: "marketPurchase", relatedRecordId: "expense-1",
      amountCents: 100, messId: undefined
    }]
  }), "mess-a");
  assert.equal(missingTenant.report.valid, false);
  assert.ok(missingTenant.report.issues.some(({ code }) => code === "missing_required_tenant_field"));

  const missingLink = normalizeBackup(backup({
    fundTransactions: [{
      id: "market_payment__expense-1", transactionId: "market_payment__expense-1",
      type: "market_payment", relatedType: "marketPurchase", amountCents: 100, messId: "mess-a"
    }]
  }), "mess-a");
  assert.equal(missingLink.report.valid, false);
  assert.ok(missingLink.report.issues.some(({ code }) => code === "missing_related_record"));
});

test("deposit and adjustment relationships must be reciprocal", () => {
  const normalized = normalizeBackup(backup({
    deposits: [{ id: "deposit-1", memberId: "member-1", amountCents: 1000, messId: "mess-a", fundTransactionId: "wrong-tx" }],
    fundTransactions: [{
      id: "wrong-tx", transactionId: "wrong-tx", type: "member_deposit", relatedType: "deposit",
      relatedRecordId: "different-deposit", memberId: "member-1", amountCents: 1000, messId: "mess-a"
    }]
  }), "mess-a");
  assert.ok(normalized.payload);
  const issues = validateFinancialRelationships(normalized.payload, new Map([
    ["members", new Set(["member-1"])],
    ["fundTransactions", new Set(["wrong-tx"])],
    ["deposits", new Set(["deposit-1"])]
  ]));
  assert.ok(issues.some(({ code }) => code === "missing_fund_transaction" || code === "broken_fund_relationship"));

  const reconciliation = normalizeBackup(backup({
    fundReconciliations: [{
      id: "recon-1", differenceCents: 100, messId: "mess-a", adjustmentTransactionId: "adjustment_in__other"
    }],
    fundTransactions: [{
      id: "adjustment_in__other", transactionId: "adjustment_in__other", type: "adjustment_in",
      relatedType: "reconciliation", relatedRecordId: "different-reconciliation", amountCents: 100, messId: "mess-a"
    }]
  }), "mess-a");
  assert.ok(reconciliation.payload);
  const reconciliationIssues = validateFinancialRelationships(reconciliation.payload, new Map([
    ["fundTransactions", new Set(["adjustment_in__other"])],
    ["fundReconciliations", new Set(["recon-1"])]
  ]));
  assert.ok(reconciliationIssues.some(({ code }) => code === "broken_adjustment_relationship"));

  const wrongAmount = normalizeBackup(backup({
    fundReconciliations: [{
      id: "recon-2", differenceCents: -100, messId: "mess-a", adjustmentTransactionId: "adjustment_out__recon-2"
    }],
    fundTransactions: [{
      id: "adjustment_out__recon-2", transactionId: "adjustment_out__recon-2", type: "adjustment_out",
      relatedType: "reconciliation", relatedRecordId: "recon-2", amountCents: 50, messId: "mess-a"
    }]
  }), "mess-a");
  assert.ok(wrongAmount.payload);
  const amountIssues = validateFinancialRelationships(wrongAmount.payload, new Map([
    ["fundTransactions", new Set(["adjustment_out__recon-2"])],
    ["fundReconciliations", new Set(["recon-2"])]
  ]));
  assert.ok(amountIssues.some(({ code }) => code === "adjustment_amount_mismatch"));

  const orphanReconciliation = normalizeBackup(backup({
    fundReconciliations: [{ id: "recon-3", differenceCents: 100, messId: "mess-a" }]
  }), "mess-a");
  assert.ok(orphanReconciliation.payload);
  const orphanIssues = validateFinancialRelationships(orphanReconciliation.payload, new Map([
    ["fundTransactions", new Set()],
    ["fundReconciliations", new Set(["recon-3"])]
  ]));
  assert.ok(orphanIssues.some(({ code }) => code === "missing_adjustment_transaction"));
});

test("backup document IDs always win over a stored id field", () => {
  assert.deepEqual(withDocumentId("actual-document", { id: "forged-document", messId: "mess-a" }), {
    id: "actual-document", messId: "mess-a"
  });
});

test("recovery requires a different active Admin to approve", () => {
  const initiator = { uid: "admin-1", messId: "mess-a", role: "admin", status: "active" };
  const secondAdmin = { uid: "admin-2", messId: "mess-a", role: "admin", status: "active" };
  assert.throws(() => validateRecoveryApproval(initiator, initiator, "mess-a"), /cannot approve/i);
  assert.doesNotThrow(() => validateRecoveryApproval(initiator, secondAdmin, "mess-a"));
  assert.doesNotThrow(() => validateRecoveryApproval(
    { uid: "manager-1", messId: "mess-a", role: "manager", status: "active" },
    secondAdmin,
    "mess-a"
  ));
  assert.throws(() => validateRecoveryApproval(
    initiator,
    { uid: "admin-3", messId: "mess-a", role: "admin", status: "disabled" },
    "mess-a"
  ), /active/i);
});
