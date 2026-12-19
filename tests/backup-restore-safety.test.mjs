import test from "node:test";
import assert from "node:assert/strict";
import { getRestorePreflightIssues, getRestoreIdentityIssues } from "../assets/js/backup-restore-safety.mjs";

test("allows backup restore preflight when no protected records are present", () => {
  assert.deepEqual(getRestorePreflightIssues({ members: [{ id: "m1" }], expenses: [] }), []);
});

test("blocks financial collections that require atomic audit-linked writes", () => {
  const issues = getRestorePreflightIssues({
    deposits: [{ id: "d1" }],
    personalExpenses: [{ id: "p1" }],
    fundTransactions: [{ id: "f1" }],
    fundReconciliations: [{ id: "r1" }]
  });
  assert.equal(issues.length, 4);
  assert.ok(issues.every(issue => issue.includes("stopped before writing")));
});

test("blocks audit history that cannot be replayed as standalone records", () => {
  const issues = getRestorePreflightIssues({ membershipAudit: [{ id: "a1" }] });
  assert.equal(issues.length, 1);
  assert.match(issues[0], /membershipAudit/);
});

test("blocks fixed expenses that require paired audit and allocation writes", () => {
  const issues = getRestorePreflightIssues({
    expenses: [{ id: "e1", expenseType: "fixed" }, { id: "e2", expenseType: "bazaar" }]
  });
  assert.equal(issues.length, 1);
  assert.match(issues[0], /fixed expense/);
});

test("rejects malformed collections input", () => {
  assert.deepEqual(getRestorePreflightIssues([]), ["Invalid backup collections structure."]);
});

test("blocks non-array collection payloads before restore starts", () => {
  const issues = getRestorePreflightIssues({
    members: { id: "m1" },
    meals: "unexpected"
  });
  assert.equal(issues.length, 2);
  assert.ok(issues.every(issue => issue.includes("expected an array")));
});

test("blocks null and array entries inside collection records", () => {
  const issues = getRestorePreflightIssues({
    members: [{ id: "m1" }, null, ["not", "a", "record"]]
  });
  assert.equal(issues.length, 1);
  assert.match(issues[0], /every record must be an object/);
});


test("requires backup identity metadata to match the selected tenant and schema", () => {
  assert.deepEqual(getRestoreIdentityIssues({ tenantId: "mess-1", schemaVersion: "2.7.1-P09" }, "mess-1"), []);
  assert.match(getRestoreIdentityIssues({ tenantId: "mess-2", schemaVersion: "2.7.1-P09" }, "mess-1")[0], /tenant/);
  assert.match(getRestoreIdentityIssues({ tenantId: "mess-1", schemaVersion: "old" }, "mess-1")[0], /schema/);
  assert.ok(getRestoreIdentityIssues(null, "mess-1").length);
});

test("blocks unknown collections and duplicate record IDs", () => {
  const unknown = getRestorePreflightIssues({ users: [{ id: "u1" }] });
  assert.match(unknown[0], /Unsupported backup collection/);
  const duplicates = getRestorePreflightIssues({ members: [{ id: "m1" }, { id: "m1" }] });
  assert.match(duplicates[0], /duplicate record IDs/);
});

test("requires non-empty string IDs for every backup record", () => {
  const issues = getRestorePreflightIssues({ members: [{ id: "" }, { name: "No ID" }] });
  assert.match(issues[0], /non-empty string ID/);
});


test("rejects empty or whitespace tenant IDs and malformed backup metadata", () => {
  assert.match(getRestoreIdentityIssues({ tenantId: "mess-1", schemaVersion: "2.7.1-P09" }, "")[0], /tenant/);
  assert.match(getRestoreIdentityIssues({ tenantId: "mess-1", schemaVersion: "2.7.1-P09" }, "   ")[0], /tenant/);
  assert.match(getRestoreIdentityIssues([], "mess-1")[0], /metadata/);
  assert.match(getRestoreIdentityIssues({ tenantId: "mess-1" }, "mess-1")[0], /schema/);
});

test("blocks every protected financial collection before replay", () => {
  const collections = {
    deposits: [{ id: "deposit-1" }],
    personalExpenses: [{ id: "personal-1" }],
    membershipAudit: [{ id: "audit-1" }],
    fundTransactions: [{ id: "fund-1" }],
    fundReconciliations: [{ id: "reconciliation-1" }]
  };
  const issues = getRestorePreflightIssues(collections);
  assert.equal(issues.length, 5);
  for (const name of Object.keys(collections)) {
    assert.ok(issues.some(issue => issue.includes(name) && issue.includes("stopped before writing")));
  }
});

test("rejects records with non-string IDs instead of coercing them", () => {
  const issues = getRestorePreflightIssues({ members: [{ id: 123 }, { id: null }] });
  assert.equal(issues.length, 1);
  assert.match(issues[0], /non-empty string ID/);
});
