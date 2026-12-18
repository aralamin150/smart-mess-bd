import test from "node:test";
import assert from "node:assert/strict";
import { getRestorePreflightIssues } from "../assets/js/backup-restore-safety.mjs";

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
