import {
  assertDocumentId,
  canonicalize,
  isActiveMembership,
  isRole,
  type ProfileLike
} from "./security.js";

export const RECOVERY_COLLECTIONS = [
  "members",
  "meals",
  "expenses",
  "deposits",
  "personalExpenses",
  "fundTransactions",
  "fundReconciliations",
  "membershipAudit",
  "moduleSettings",
  "settings",
  "menus",
  "activities",
  "bills",
  "invoices",
  "payments",
  "rooms",
  "notices",
  "reports"
] as const;
export type RecoveryCollection = (typeof RECOVERY_COLLECTIONS)[number];

export const NON_RESTORABLE_COLLECTIONS = new Set(["users", "messes", "recoveryPlans"]);
export const MAX_RECOVERY_RECORDS = 300;
export const MAX_RECOVERY_REFERENCES = 450;

/**
 * Tenant ownership is path-based for ordinary Mess collections because the
 * existing client schema intentionally omits messId from those documents.
 * Financial collections carry messId and must provide it. A present messId
 * is checked for every collection, including legacy path-owned records.
 */
export const RECOVERY_TENANT_POLICY = Object.freeze({
  members: { source: "tenant_path", requiredFields: [] },
  meals: { source: "tenant_path", requiredFields: [] },
  expenses: { source: "tenant_path", requiredFields: [] },
  deposits: { source: "messId_field", requiredFields: ["messId", "memberId"] },
  personalExpenses: { source: "messId_field", requiredFields: ["messId", "memberId"] },
  fundTransactions: { source: "messId_field", requiredFields: ["messId", "transactionId", "type"] },
  fundReconciliations: { source: "messId_field", requiredFields: ["messId"] },
  membershipAudit: { source: "messId_field", requiredFields: ["messId"] },
  moduleSettings: { source: "tenant_path", requiredFields: [] },
  settings: { source: "tenant_path", requiredFields: [] },
  menus: { source: "tenant_path", requiredFields: [] },
  activities: { source: "tenant_path", requiredFields: [] },
  bills: { source: "tenant_path", requiredFields: [] },
  invoices: { source: "tenant_path", requiredFields: [] },
  payments: { source: "tenant_path", requiredFields: [] },
  rooms: { source: "tenant_path", requiredFields: [] },
  notices: { source: "tenant_path", requiredFields: [] },
  reports: { source: "tenant_path", requiredFields: [] }
} as const);

// Financial compatibility is deliberately narrow: only opening/other-income
// transactions and zero-difference reconciliations may be standalone. Deposits,
// settled reimbursements, expense payments, and non-zero reconciliations must
// have reciprocal records. Older path-owned ordinary records are covered by
// RECOVERY_TENANT_POLICY rather than by a financial relationship exemption.

export interface BackupRecord extends Record<string, unknown> {
  id: string;
  messId?: string;
}

export interface BackupPayload {
  metadata?: Record<string, unknown>;
  collections: Partial<Record<RecoveryCollection | "users", BackupRecord[]>>;
}

export interface RecoveryIssue {
  collection?: string;
  id?: string;
  code: string;
  message: string;
}

export interface RecoveryReport {
  valid: boolean;
  digest?: string;
  totalRecords: number;
  candidates: number;
  unsupported: Array<{ collection: string; count: number }>;
  issues: RecoveryIssue[];
  conflicts: RecoveryIssue[];
  byCollection: Record<string, { total: number; restore: number; duplicate: number; conflict: number }>;
}

export interface RecoveryClassification {
  restore: Array<{ collection: RecoveryCollection; record: BackupRecord }>;
  duplicate: Array<{ collection: RecoveryCollection; id: string }>;
  conflicts: RecoveryIssue[];
}

export function withDocumentId(id: string, data: Record<string, unknown>): BackupRecord {
  return { ...data, id: assertDocumentId(id, "document ID") };
}

export function validateRecoveryApproval(
  initiator: ProfileLike & { uid: string },
  approver: ProfileLike & { uid: string },
  messId: string
): void {
  assertDocumentId(messId, "messId");
  if (initiator.uid === approver.uid) throw new Error("The recovery initiator cannot approve the same recovery.");
  if (!isActiveMembership(initiator) || !isActiveMembership(approver)) {
    throw new Error("The recovery initiator and approver must both be active.");
  }
  if (initiator.messId !== messId || approver.messId !== messId) {
    throw new Error("Recovery approval must remain inside the same Mess.");
  }
  if (!isRole(initiator.role) || !["admin", "manager"].includes(initiator.role)) {
    throw new Error("The recovery initiator is not authorized for this Mess.");
  }
  if (approver.role !== "admin") throw new Error("A different active Admin must approve the recovery.");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function isIntegerCents(value: unknown): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isSignedIntegerCents(value: unknown): boolean {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function validateFinancialRecord(collection: string, record: BackupRecord, issues: RecoveryIssue[]): void {
  for (const field of ["memberId", "relatedRecordId", "fundTransactionId", "reimbursementTransactionId", "adjustmentTransactionId"]) {
    if (record[field] !== undefined && record[field] !== null) {
      try {
        assertDocumentId(record[field], `${collection}.${field}`);
      } catch (error) {
        issues.push({ collection, id: record.id, code: "invalid_reference_id", message: error instanceof Error ? error.message : `${field} is invalid.` });
      }
    }
  }
  const centsFields = [
    "amountCents", "differenceCents", "physicalBalanceCents", "ledgerBalanceCents",
    "reimbursementPayableCents", "reimbursementSettledCents", "personallyPaidCents",
    "fundPaidAmountCents"
  ];
  for (const field of centsFields) {
    const valid = field === "differenceCents"
      ? isSignedIntegerCents(record[field])
      : isIntegerCents(record[field]);
    if (record[field] !== undefined && !valid) {
      issues.push({ collection, id: record.id, code: "invalid_amount", message: `${field} must be a non-negative safe integer.` });
    }
  }
  if (collection === "fundTransactions") {
    const allowedTypes = [
      "opening_balance", "member_deposit", "other_income", "market_payment",
      "fixed_expense_payment", "personal_reimbursement", "adjustment_in", "adjustment_out"
    ];
    if (typeof record.type !== "string" || !allowedTypes.includes(record.type)) {
      issues.push({ collection, id: record.id, code: "invalid_fund_type", message: "Fund transaction type is invalid." });
    }
    if (record.transactionId !== undefined && record.transactionId !== record.id) {
      issues.push({ collection, id: record.id, code: "transaction_id_mismatch", message: "transactionId must match the document ID." });
    }
    const linkedTypes = [
      "member_deposit", "market_payment", "fixed_expense_payment",
      "personal_reimbursement", "adjustment_in", "adjustment_out"
    ];
    if (linkedTypes.includes(String(record.type)) &&
        (typeof record.relatedRecordId !== "string" || !record.relatedRecordId.trim())) {
      issues.push({ collection, id: record.id, code: "missing_related_record", message: "This fund transaction requires a related record ID." });
    }
    if (record.type === "member_deposit" &&
        (typeof record.memberId !== "string" || !record.memberId.trim())) {
      issues.push({ collection, id: record.id, code: "missing_member", message: "Member deposits require a member reference." });
    }
    if (record.type === "personal_reimbursement" &&
        (typeof record.memberId !== "string" || !record.memberId.trim())) {
      issues.push({ collection, id: record.id, code: "missing_member", message: "Personal reimbursements require a member reference." });
    }
  }
  if (collection === "fundReconciliations" && record.adjustmentTransactionId !== undefined &&
      typeof record.adjustmentTransactionId !== "string") {
    issues.push({ collection, id: record.id, code: "invalid_adjustment_reference", message: "adjustmentTransactionId must be a string." });
  }
}

function cloneRecord(record: BackupRecord): BackupRecord {
  return JSON.parse(JSON.stringify(record)) as BackupRecord;
}

export function normalizeBackup(input: unknown, messId: string): { payload: BackupPayload | null; report: RecoveryReport } {
  const report: RecoveryReport = {
    valid: true,
    totalRecords: 0,
    candidates: 0,
    unsupported: [],
    issues: [],
    conflicts: [],
    byCollection: {}
  };
  if (!isRecord(input) || !isRecord(input.collections)) {
    report.valid = false;
    report.issues.push({ code: "invalid_shape", message: "Backup must contain a collections object." });
    return { payload: null, report };
  }

  const metadata = isRecord(input.metadata) ? input.metadata : null;
  if (!metadata) {
    report.valid = false;
    report.issues.push({ code: "missing_metadata", message: "Backup metadata is required." });
  }
  try {
    assertDocumentId(messId, "messId");
  } catch (error) {
    report.valid = false;
    report.issues.push({ code: "invalid_tenant", message: error instanceof Error ? error.message : "Mess ID is invalid." });
  }
  if (typeof metadata?.tenantId !== "string" || metadata.tenantId !== messId) {
    report.valid = false;
    report.issues.push({ code: "tenant_mismatch", message: "Backup tenant does not match the authenticated Mess." });
  }
  const supportedSchemaVersions = new Set(["2.7.1-P09", "2.7.1-P10-backend"]);
  if (typeof metadata?.schemaVersion !== "string" || !supportedSchemaVersions.has(metadata.schemaVersion)) {
    report.valid = false;
    report.issues.push({ code: "invalid_schema_version", message: "Backup schemaVersion is missing or unsupported." });
  }

  const collections: Partial<Record<RecoveryCollection | "users", BackupRecord[]>> = {};
  for (const [collection, rawItems] of Object.entries(input.collections)) {
    if (!Array.isArray(rawItems)) {
      report.valid = false;
      report.issues.push({ collection, code: "invalid_collection", message: "Collection data must be an array." });
      continue;
    }
    if (NON_RESTORABLE_COLLECTIONS.has(collection)) {
      report.unsupported.push({ collection, count: rawItems.length });
      continue;
    }
    if (!(RECOVERY_COLLECTIONS as readonly string[]).includes(collection)) {
      report.unsupported.push({ collection, count: rawItems.length });
      continue;
    }
    const typedCollection = collection as RecoveryCollection;
    const records: BackupRecord[] = [];
    const seen = new Set<string>();
    const stats = { total: rawItems.length, restore: 0, duplicate: 0, conflict: 0 };
    report.byCollection[collection] = stats;
    report.totalRecords += rawItems.length;
    if (rawItems.length > MAX_RECOVERY_RECORDS) {
      report.valid = false;
      report.issues.push({ collection, code: "collection_too_large", message: `Collection exceeds ${MAX_RECOVERY_RECORDS} records.` });
    }
    for (const rawItem of rawItems) {
      if (!isRecord(rawItem)) {
        report.valid = false;
        report.issues.push({ collection, code: "invalid_record", message: "Every record must be an object." });
        continue;
      }
      let id: string;
      try {
        id = assertDocumentId(rawItem.id, `${collection} record ID`);
      } catch (error) {
        report.valid = false;
        report.issues.push({ collection, code: "invalid_document_id", message: error instanceof Error ? error.message : "Invalid document ID." });
        continue;
      }
      if (seen.has(id)) {
        report.valid = false;
        report.issues.push({ collection, id, code: "duplicate_backup_id", message: "The backup contains the same document ID more than once." });
        continue;
      }
      seen.add(id);
      const record = withDocumentId(id, cloneRecord(rawItem as BackupRecord));
      const policy = RECOVERY_TENANT_POLICY[typedCollection];
      if (policy.source === "messId_field") {
        for (const field of policy.requiredFields) {
          if (typeof record[field] !== "string" || !String(record[field]).trim()) {
            report.valid = false;
            report.issues.push({ collection, id, code: "missing_required_tenant_field", message: `${field} is required for this collection.` });
          }
        }
      }
      if (record.messId !== undefined && record.messId !== messId) {
        report.valid = false;
        report.issues.push({ collection, id, code: "record_tenant_mismatch", message: "Record messId does not match the authenticated Mess." });
      }
      const issueCountBeforeFinancialValidation = report.issues.length;
      validateFinancialRecord(collection, record, report.issues);
      if (report.issues.length > issueCountBeforeFinancialValidation) report.valid = false;
      records.push(record);
    }
    collections[typedCollection] = records;
  }
  if (report.totalRecords > MAX_RECOVERY_RECORDS) {
    report.valid = false;
    report.issues.push({ code: "backup_too_large", message: `Recovery is limited to ${MAX_RECOVERY_RECORDS} records per atomic operation.` });
  }
  report.candidates = report.totalRecords;
  return { payload: { metadata: metadata ?? {}, collections }, report };
}

export function stripDocumentId(record: BackupRecord): Record<string, unknown> {
  const { id: _id, ...data } = record;
  return data;
}

function comparableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(comparableValue);
  if (value && typeof value === "object") {
    const object = value as Record<string, unknown>;
    const seconds = object.seconds ?? object._seconds;
    const nanoseconds = object.nanoseconds ?? object._nanoseconds;
    if ((typeof seconds === "number" || typeof seconds === "string") &&
        (typeof nanoseconds === "number" || typeof nanoseconds === "string")) {
      return { __timestamp: `${seconds}:${nanoseconds}` };
    }
    return Object.fromEntries(Object.entries(object).map(([key, nested]) => [key, comparableValue(nested)]));
  }
  return value;
}

export function recordsEqual(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  return JSON.stringify(canonicalize(comparableValue(stripDocumentId(left as BackupRecord)))) ===
    JSON.stringify(canonicalize(comparableValue(stripDocumentId(right as BackupRecord))));
}

export function classifyRecovery(
  payload: BackupPayload,
  existing: Map<string, Record<string, unknown>>
): RecoveryClassification {
  const result: RecoveryClassification = { restore: [], duplicate: [], conflicts: [] };
  for (const collection of RECOVERY_COLLECTIONS) {
    for (const record of payload.collections[collection] ?? []) {
      const key = `${collection}/${record.id}`;
      const current = existing.get(key);
      if (!current) {
        result.restore.push({ collection, record });
      } else if (recordsEqual(current, record)) {
        result.duplicate.push({ collection, id: record.id });
      } else {
        result.conflicts.push({
          collection,
          id: record.id,
          code: "conflicting_existing_record",
          message: "An existing record has different content; it will not be overwritten."
        });
      }
    }
  }
  return result;
}

export function validateFinancialRelationships(
  payload: BackupPayload,
  available: Map<string, Set<string>>,
  existing: Map<string, Record<string, unknown>> = new Map()
): RecoveryIssue[] {
  const issues: RecoveryIssue[] = [];
  const backupRecords = new Map<string, Record<string, unknown>>();
  for (const collection of RECOVERY_COLLECTIONS) {
    for (const record of payload.collections[collection] ?? []) backupRecords.set(`${collection}/${record.id}`, record);
  }
  const lookup = (collection: string, id: unknown): Record<string, unknown> | undefined =>
    typeof id === "string" ? backupRecords.get(`${collection}/${id}`) ?? existing.get(`${collection}/${id}`) : undefined;
  const has = (collection: string, id: unknown): boolean =>
    typeof id === "string" && Boolean(available.get(collection)?.has(id));
  for (const deposit of payload.collections.deposits ?? []) {
    if (typeof deposit.fundTransactionId !== "string" || !deposit.fundTransactionId.trim()) {
      issues.push({ collection: "deposits", id: deposit.id, code: "missing_fund_transaction", message: "Every deposit must have a reciprocal member_deposit fund transaction." });
    }
    if (deposit.memberId !== undefined && !has("members", deposit.memberId)) {
      issues.push({ collection: "deposits", id: deposit.id, code: "missing_member", message: "Deposit references a missing tenant member." });
    }
    if (deposit.fundTransactionId !== undefined && !has("fundTransactions", deposit.fundTransactionId)) {
      issues.push({ collection: "deposits", id: deposit.id, code: "missing_fund_transaction", message: "Deposit references a missing fund transaction." });
    }
    const linkedTransaction = lookup("fundTransactions", deposit.fundTransactionId);
    if (linkedTransaction && linkedTransaction.relatedRecordId !== deposit.id) {
      issues.push({ collection: "deposits", id: deposit.id, code: "broken_fund_relationship", message: "Deposit and fund transaction do not point to each other." });
    }
    if (deposit.fundTransactionId !== undefined && linkedTransaction &&
        linkedTransaction.type !== "member_deposit") {
      issues.push({ collection: "deposits", id: deposit.id, code: "wrong_fund_transaction_type", message: "Deposit must link to a member_deposit transaction." });
    }
    if (deposit.fundTransactionId !== undefined && linkedTransaction &&
        linkedTransaction.memberId !== deposit.memberId) {
      issues.push({ collection: "deposits", id: deposit.id, code: "member_mismatch", message: "Deposit and fund transaction member references differ." });
    }
  }
  for (const expense of payload.collections.personalExpenses ?? []) {
    const memberId = expense.payingMemberId ?? expense.memberId;
    if (memberId !== undefined && !has("members", memberId)) {
      issues.push({ collection: "personalExpenses", id: expense.id, code: "missing_member", message: "Personal expense references a missing tenant member." });
    }
    if (expense.reimbursementTransactionId !== undefined &&
        !has("fundTransactions", expense.reimbursementTransactionId)) {
      issues.push({ collection: "personalExpenses", id: expense.id, code: "missing_reimbursement_transaction", message: "Personal expense references a missing reimbursement transaction." });
    }
    if (expense.reimbursementStatus === "settled" &&
        (typeof expense.reimbursementTransactionId !== "string" || !expense.reimbursementTransactionId.trim())) {
      issues.push({ collection: "personalExpenses", id: expense.id, code: "missing_reimbursement_transaction", message: "A settled personal expense must have a reciprocal reimbursement transaction." });
    }
    const reimbursement = lookup("fundTransactions", expense.reimbursementTransactionId);
    if (reimbursement && (reimbursement.type !== "personal_reimbursement" || reimbursement.relatedRecordId !== expense.id)) {
      issues.push({ collection: "personalExpenses", id: expense.id, code: "broken_reimbursement_relationship", message: "Personal expense and reimbursement transaction do not point to each other." });
    }
    if (reimbursement && memberId !== undefined && reimbursement.memberId !== memberId) {
      issues.push({ collection: "personalExpenses", id: expense.id, code: "member_mismatch", message: "Personal expense and reimbursement member references differ." });
    }
  }
  for (const transaction of payload.collections.fundTransactions ?? []) {
    const relation = transaction.relatedRecordId;
    const type = transaction.type;
    if (transaction.memberId !== undefined && !has("members", transaction.memberId)) {
      issues.push({ collection: "fundTransactions", id: transaction.id, code: "missing_member", message: "Fund transaction references a missing tenant member." });
    }
    const collection = type === "member_deposit"
      ? "deposits"
      : type === "personal_reimbursement"
        ? "personalExpenses"
        : ["market_payment", "fixed_expense_payment"].includes(String(type)) ? "expenses" :
          ["adjustment_in", "adjustment_out"].includes(String(type)) ? "fundReconciliations" : null;
    const expectedRelatedType = type === "member_deposit"
      ? "deposit"
      : type === "personal_reimbursement"
        ? "personalExpense"
        : type === "market_payment"
          ? "marketPurchase"
          : type === "fixed_expense_payment"
            ? "fixedExpense"
            : ["adjustment_in", "adjustment_out"].includes(String(type)) ? "reconciliation" : null;
    if (collection && transaction.relatedType !== expectedRelatedType) {
      issues.push({ collection: "fundTransactions", id: transaction.id, code: "invalid_related_type", message: `Fund transaction must use relatedType ${expectedRelatedType}.` });
    }
    if (collection && (relation === undefined || relation === null || relation === "")) {
      issues.push({ collection: "fundTransactions", id: transaction.id, code: "missing_related_record", message: `Fund transaction requires a related ${collection} record.` });
    } else if (collection && !has(collection, relation)) {
      issues.push({ collection: "fundTransactions", id: transaction.id, code: "missing_related_record", message: `Fund transaction references a missing ${collection} record.` });
    }
    if (collection === "deposits" && relation !== undefined) {
      const deposit = lookup("deposits", relation);
      if (deposit && deposit.fundTransactionId !== transaction.id) {
        issues.push({ collection: "fundTransactions", id: transaction.id, code: "broken_deposit_relationship", message: "Fund transaction and deposit do not point to each other." });
      }
      if (deposit && deposit.amountCents !== transaction.amountCents) {
        issues.push({ collection: "fundTransactions", id: transaction.id, code: "amount_mismatch", message: "Deposit and fund transaction amounts differ." });
      }
    }
    if (collection === "personalExpenses" && relation !== undefined) {
      const expense = lookup("personalExpenses", relation);
      if (expense && expense.reimbursementTransactionId !== transaction.id) {
        issues.push({ collection: "fundTransactions", id: transaction.id, code: "broken_reimbursement_relationship", message: "Fund transaction and personal expense do not point to each other." });
      }
      if (expense && expense.amountCents !== undefined && expense.amountCents !== transaction.amountCents) {
        issues.push({ collection: "fundTransactions", id: transaction.id, code: "amount_mismatch", message: "Personal expense and reimbursement amounts differ." });
      }
    }
    if (collection === "expenses" && relation !== undefined) {
      const expense = lookup("expenses", relation);
      if (expense && expense.fundTransactionId !== transaction.id) {
        issues.push({ collection: "fundTransactions", id: transaction.id, code: "broken_expense_relationship", message: "Fund transaction and expense do not point to each other." });
      }
      if (expense) {
        const expenseAmount = expense.fundPaidAmountCents ?? expense.amountCents;
        if (typeof expenseAmount === "number" && expenseAmount !== transaction.amountCents) {
          issues.push({ collection: "fundTransactions", id: transaction.id, code: "amount_mismatch", message: "Expense and fund transaction amounts differ." });
        }
      }
    }
    if (collection === "fundReconciliations" && relation !== undefined) {
      const reconciliation = lookup("fundReconciliations", relation);
      if (reconciliation && reconciliation.adjustmentTransactionId !== transaction.id) {
        issues.push({ collection: "fundTransactions", id: transaction.id, code: "broken_adjustment_relationship", message: "Adjustment transaction and reconciliation do not point to each other." });
      }
      if (reconciliation && typeof reconciliation.differenceCents === "number") {
        const expectedAmount = type === "adjustment_in"
          ? reconciliation.differenceCents
          : -reconciliation.differenceCents;
        if ((type === "adjustment_in" && reconciliation.differenceCents <= 0) ||
            (type === "adjustment_out" && reconciliation.differenceCents >= 0) ||
            transaction.amountCents !== expectedAmount) {
          issues.push({ collection: "fundTransactions", id: transaction.id, code: "adjustment_amount_mismatch", message: "Adjustment transaction direction and amount do not match the reconciliation difference." });
        }
      }
    }
  }
  for (const reconciliation of payload.collections.fundReconciliations ?? []) {
    if (typeof reconciliation.differenceCents === "number" && reconciliation.differenceCents !== 0 &&
        (typeof reconciliation.adjustmentTransactionId !== "string" || !reconciliation.adjustmentTransactionId.trim())) {
      issues.push({ collection: "fundReconciliations", id: reconciliation.id, code: "missing_adjustment_transaction", message: "A non-zero reconciliation requires an adjustment transaction." });
    }
    if (typeof reconciliation.differenceCents === "number" && reconciliation.differenceCents === 0 &&
        reconciliation.adjustmentTransactionId !== undefined && reconciliation.adjustmentTransactionId !== null) {
      issues.push({ collection: "fundReconciliations", id: reconciliation.id, code: "unexpected_adjustment_transaction", message: "A zero-difference reconciliation cannot have an adjustment transaction." });
    }
    if (reconciliation.adjustmentTransactionId !== undefined &&
        !has("fundTransactions", reconciliation.adjustmentTransactionId)) {
      issues.push({ collection: "fundReconciliations", id: reconciliation.id, code: "missing_adjustment_transaction", message: "Reconciliation references a missing adjustment transaction." });
    }
    const linkedAdjustment = lookup("fundTransactions", reconciliation.adjustmentTransactionId);
    if (linkedAdjustment && linkedAdjustment.relatedRecordId !== reconciliation.id) {
      issues.push({ collection: "fundReconciliations", id: reconciliation.id, code: "broken_adjustment_relationship", message: "Reconciliation and adjustment transaction do not point to each other." });
    }
    if (reconciliation.adjustmentTransactionId !== undefined && linkedAdjustment &&
        !["adjustment_in", "adjustment_out"].includes(String(linkedAdjustment.type))) {
      issues.push({ collection: "fundReconciliations", id: reconciliation.id, code: "wrong_adjustment_type", message: "Reconciliation must link to an adjustment transaction." });
    }
    if (linkedAdjustment && typeof reconciliation.differenceCents === "number") {
      const expectedAmount = linkedAdjustment.type === "adjustment_in"
        ? reconciliation.differenceCents
        : -reconciliation.differenceCents;
      if ((linkedAdjustment.type === "adjustment_in" && reconciliation.differenceCents <= 0) ||
          (linkedAdjustment.type === "adjustment_out" && reconciliation.differenceCents >= 0) ||
          linkedAdjustment.amountCents !== expectedAmount) {
        issues.push({ collection: "fundReconciliations", id: reconciliation.id, code: "adjustment_amount_mismatch", message: "Reconciliation difference does not match the linked adjustment transaction." });
      }
    }
  }
  return issues;
}

export function summarizeClassification(
  report: RecoveryReport,
  classification: RecoveryClassification
): RecoveryReport {
  const summary = { ...report, conflicts: classification.conflicts, candidates: classification.restore.length };
  for (const collection of Object.keys(summary.byCollection)) {
    const records = classification.restore.filter((entry) => entry.collection === collection).length;
    const duplicate = classification.duplicate.filter((entry) => entry.collection === collection).length;
    const conflict = classification.conflicts.filter((entry) => entry.collection === collection).length;
    summary.byCollection[collection] = { ...summary.byCollection[collection], restore: records, duplicate, conflict };
  }
  summary.valid = summary.valid && summary.issues.length === 0 && summary.conflicts.length === 0;
  return summary;
}
