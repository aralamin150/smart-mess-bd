const PROTECTED_COLLECTIONS = [
  "deposits",
  "personalExpenses",
  "membershipAudit",
  "fundTransactions",
  "fundReconciliations"
];

/**
 * Return preflight errors for records that cannot currently be restored
 * independently under the audit-linked Firestore security rules.
 * This check runs before the restore workflow performs its first write.
 */
export function getRestorePreflightIssues(collections = {}) {
  if (!collections || typeof collections !== "object" || Array.isArray(collections)) {
    return ["Invalid backup collections structure."];
  }

  const issues = [];
  for (const name of PROTECTED_COLLECTIONS) {
    const records = collections[name];
    if (Array.isArray(records) && records.length > 0) {
      issues.push(
        `Safe restore stopped before writing: ${name} contains ${records.length} record(s) that require an atomic audit-linked restore workflow.`
      );
    }
  }

  const fixedExpenses = Array.isArray(collections.expenses)
    ? collections.expenses.filter(record => record?.expenseType === "fixed")
    : [];
  if (fixedExpenses.length > 0) {
    issues.push(
      `Safe restore stopped before writing: expenses contains ${fixedExpenses.length} fixed expense record(s) that require paired audit/allocation writes.`
    );
  }

  return issues;
}
