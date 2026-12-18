const PROTECTED_COLLECTIONS = [
  "deposits",
  "personalExpenses",
  "membershipAudit",
  "fundTransactions",
  "fundReconciliations"
];

/**
 * Return preflight errors for backups that cannot be safely replayed under
 * the audit-linked Firestore rules. This must run before the first DB write.
 */
export function getRestorePreflightIssues(collections = {}) {
  if (!collections || typeof collections !== "object" || Array.isArray(collections)) {
    return ["Invalid backup collections structure."];
  }

  const issues = [];
  const supported = new Set([
    "members", "meals", "expenses", "deposits", "menus", "activities",
    "settings", "bills", "invoices", "payments", "rooms", "notices",
    "reports", "personalExpenses", "moduleSettings", "membershipAudit",
    "fundTransactions", "fundReconciliations"
  ]);
  for (const [name, records] of Object.entries(collections)) {
    if (!supported.has(name)) {
      issues.push(`Unsupported backup collection "${name}"; restore stopped before writing.`);
      continue;
    }
    if (!Array.isArray(records)) {
      issues.push(`Invalid backup collection "${name}": expected an array; restore stopped before writing.`);
      continue;
    }
    if (records.some(record => !record || typeof record !== "object" || Array.isArray(record))) {
      issues.push(`Invalid backup collection "${name}": every record must be an object; restore stopped before writing.`);
      continue;
    }
    const ids = records.map(record => record.id);
    if (ids.some(id => typeof id !== "string" || !id.trim())) {
      issues.push(`Invalid backup collection "${name}": every record needs a non-empty string ID; restore stopped before writing.`);
    } else if (new Set(ids).size !== ids.length) {
      issues.push(`Invalid backup collection "${name}": duplicate record IDs found; restore stopped before writing.`);
    }
  }

  for (const name of PROTECTED_COLLECTIONS) {
    const records = collections[name];
    if (Array.isArray(records) && records.length > 0) {
      issues.push(
        `Safe restore stopped before writing: ${name} contains ${records.length} record(s) that require an atomic audit-linked restore workflow.`
      );
    }
  }

  const expenses = collections.expenses;
  const fixedExpenses = Array.isArray(expenses)
    ? expenses.filter(record => record?.expenseType === "fixed")
    : [];
  if (fixedExpenses.length > 0) {
    issues.push(
      `Safe restore stopped before writing: expenses contains ${fixedExpenses.length} fixed expense record(s) that require paired audit/allocation writes.`
    );
  }

  return issues;
}


/** Require explicit tenant and known schema before recovery can start. */
export function getRestoreIdentityIssues(metadata, messId, supportedSchemaVersion = "2.7.1-P09") {
  const issues = [];
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return ["Backup metadata is missing or invalid; restore stopped before writing."];
  }
  if (typeof messId !== "string" || !messId.trim() || metadata.tenantId !== messId) {
    issues.push("Backup tenant does not exactly match the selected mess; restore stopped before writing.");
  }
  if (metadata.schemaVersion !== supportedSchemaVersion) {
    issues.push("Unsupported backup schema version; expected " + supportedSchemaVersion + "; restore stopped before writing.");
  }
  return issues;
}
