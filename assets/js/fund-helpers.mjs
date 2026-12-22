export const FUND_TRANSACTION_TYPES = Object.freeze({
  opening_balance: "inflow",
  member_deposit: "inflow",
  other_income: "inflow",
  market_payment: "outflow",
  fixed_expense_payment: "outflow",
  personal_reimbursement: "outflow",
  adjustment_in: "inflow",
  adjustment_out: "outflow"
});

const REFERENCE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,79}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function parseFundAmountToCents(value, { allowZero = false } = {}){
  if(typeof value !== "string" && typeof value !== "number"){
    throw new Error("Enter a valid amount.");
  }
  const text = String(value).trim();
  if(!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text)){
    throw new Error("Amount must use digits and no more than two decimal places.");
  }
  const [whole, fraction = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if(
    !Number.isSafeInteger(cents) ||
    (allowZero ? cents < 0 : cents <= 0)
  ){
    throw new Error(allowZero ? "Amount is outside the supported range." : "Amount must be positive.");
  }
  return cents;
}

export function normalizeFundReference(value){
  const reference = typeof value === "string" ? value.trim() : "";
  if(!REFERENCE_PATTERN.test(reference)){
    throw new Error("Reference must be 3–80 letters, digits, dots, underscores or hyphens.");
  }
  return reference;
}

export function makeFundTransactionId(type, reference, currencyPeriodId = null){
  if(type === "opening_balance") return typeof currencyPeriodId === "string" && currencyPeriodId
    ? `opening_balance__${currencyPeriodId}` : "opening_balance";
  if(type === "member_deposit" || type === "other_income"){
    return `${type}__${normalizeFundReference(reference).toLowerCase()}`;
  }
  if([
    "market_payment",
    "fixed_expense_payment",
    "personal_reimbursement",
    "adjustment_in",
    "adjustment_out"
  ].includes(type)){
    if(typeof reference !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(reference)){
      throw new Error("A valid linked record ID is required.");
    }
    return `${type}__${reference}`;
  }
  throw new Error("Unsupported Fund transaction type.");
}

export function canManageFund(profile, messId){
  const expiry = profile?.subscriptionExpiresAt;
  const expiryMs = typeof expiry?.toMillis === "function" ? expiry.toMillis()
    : expiry instanceof Date ? expiry.getTime()
      : typeof expiry === "number" ? expiry : null;
  return Boolean(
    profile &&
    profile.messId === messId &&
    ["admin", "manager"].includes(profile.role) &&
    ["active", "Active", undefined].includes(profile.status) &&
    (profile.subscriptionStatus === undefined || ["active", "trial", "paid"].includes(profile.subscriptionStatus)) &&
    (expiryMs === null || expiryMs >= Date.now())
  );
}

export function buildFundTransaction({
  messId,
  type,
  amountCents,
  date,
  createdBy,
  createdByName = createdBy,
  description,
  reference,
  relatedType = null,
  relatedRecordId = null,
  member = null,
  auditId,
  createdAt,
  confirmedActual = false,
  currencyPeriodId = null,
  currencyCode = "BDT",
  currencySymbol = "৳",
  currencyVersion = 1
}){
  const allowedTypes = Object.keys(FUND_TRANSACTION_TYPES);
  if(!allowedTypes.includes(type)){
    throw new Error("Unsupported Fund transaction type.");
  }
  const transactionId = type === "opening_balance"
    ? makeFundTransactionId(type, null, currencyPeriodId)
    : makeFundTransactionId(
      type,
      ["member_deposit", "other_income"].includes(type)
        ? reference
        : relatedRecordId
    );
  const amountValid = Number.isSafeInteger(amountCents) &&
    (type === "opening_balance" ? amountCents >= 0 : amountCents > 0);
  if(!amountValid){
    throw new Error("Fund transaction amount is invalid.");
  }
  if(
    typeof messId !== "string" || !messId ||
    typeof createdBy !== "string" || !createdBy ||
    typeof createdByName !== "string" ||
    !createdByName.trim() ||
    createdByName.trim().length > 120 ||
    typeof auditId !== "string" || !auditId ||
    !isValidDate(date) ||
    typeof description !== "string" ||
    !description.trim() ||
    description.trim().length > 500
  ){
    throw new Error("Fund transaction details are incomplete.");
  }
  if(type !== "opening_balance" && confirmedActual !== true){
    throw new Error("Confirm that the money was actually received or paid.");
  }
  if(type === "opening_balance" && confirmedActual !== true){
    throw new Error("Confirm the verified opening balance.");
  }
  if(type === "member_deposit" && (
    !member ||
    typeof member.id !== "string" ||
    typeof member.name !== "string" ||
    !member.id ||
    !member.name.trim()
  )){
    throw new Error("Select a valid tenant member.");
  }
  if(
    [
      "market_payment",
      "fixed_expense_payment",
      "personal_reimbursement",
      "adjustment_in",
      "adjustment_out"
    ].includes(type) &&
    (typeof relatedType !== "string" || !relatedType || !relatedRecordId)
  ){
    throw new Error("A linked business record is required.");
  }
  const normalizedReference = type === "opening_balance"
    ? "OPENING_BALANCE"
    : type === "member_deposit"
      ? normalizeFundReference(reference).toLowerCase()
      : type === "other_income"
        ? normalizeFundReference(reference)
        : String(reference || relatedRecordId || "");
  const record = {
    transactionId,
    messId,
    type,
    direction: FUND_TRANSACTION_TYPES[type],
    amountCents,
    currency: currencyCode,
    currencyCode,
    currencySymbol,
    currencyVersion,
    ...(typeof currencyPeriodId === "string" && currencyPeriodId ? { currencyPeriodId } : {}),
    date,
    description: description.trim(),
    reference: normalizedReference,
    idempotencyKey: transactionId,
    createdAt,
    createdBy,
    createdByName: createdByName.trim(),
    auditId,
    status: "verified",
    confirmedActual
  };
  record.relatedType = relatedType;
  record.relatedRecordId = relatedRecordId;
  if(type === "member_deposit" || type === "other_income"){
    record.referenceKey = normalizeFundReference(reference).toLowerCase();
  }
  if(type === "member_deposit" || type === "personal_reimbursement"){
    if(
      !member ||
      typeof member.id !== "string" ||
      !member.id ||
      typeof member.name !== "string" ||
      !member.name.trim()
    ){
      throw new Error("A valid member snapshot is required.");
    }
    record.memberId = member.id;
    record.memberName = member.name.trim();
  }
  return record;
}

function isValidDate(value){
  if(typeof value !== "string" || !ISO_DATE_PATTERN.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isValidTransaction(transaction){
  if(!transaction || typeof transaction !== "object") return false;
  const direction = FUND_TRANSACTION_TYPES[transaction.type];
  if(
    !direction ||
    transaction.direction !== direction ||
    !Number.isSafeInteger(transaction.amountCents) ||
    transaction.amountCents < (transaction.type === "opening_balance" ? 0 : 1) ||
    typeof (transaction.currencyCode ?? transaction.currency) !== "string" ||
    !/^[A-Z]{3}$/.test(transaction.currencyCode ?? transaction.currency) ||
    transaction.currency !== (transaction.currencyCode ?? transaction.currency) ||
    (transaction.currencyCode !== undefined && (typeof transaction.currencySymbol !== "string" || !transaction.currencySymbol.trim() || !Number.isSafeInteger(transaction.currencyVersion) || transaction.currencyVersion < 1)) ||
    (transaction.currencyPeriodId !== undefined && (typeof transaction.currencyPeriodId !== "string" || !transaction.currencyPeriodId)) ||
    ((transaction.currencyCode ?? transaction.currency) !== "BDT" && !transaction.currencyPeriodId) ||
    !isValidDate(transaction.date) ||
    transaction.status !== "verified" ||
    transaction.confirmedActual !== true ||
    typeof transaction.messId !== "string" ||
    !transaction.messId ||
    typeof transaction.createdBy !== "string" ||
    !transaction.createdBy ||
    typeof transaction.createdByName !== "string" ||
    !transaction.createdByName.trim() ||
    transaction.createdByName.trim().length > 120 ||
    typeof transaction.auditId !== "string" ||
    !transaction.auditId ||
    !transaction.createdAt ||
    typeof transaction.description !== "string" ||
    !transaction.description.trim() ||
    transaction.description.length > 500 ||
    typeof transaction.reference !== "string" ||
    !transaction.reference.trim() ||
    transaction.reference.length > 120 ||
    typeof transaction.transactionId !== "string" ||
    transaction.idempotencyKey !== transaction.transactionId
  ){
    return false;
  }
  if(transaction.type === "opening_balance"){
    return transaction.transactionId === makeFundTransactionId("opening_balance", null, transaction.currencyPeriodId || null) &&
      transaction.reference === "OPENING_BALANCE" &&
      !transaction.relatedRecordId &&
      !transaction.relatedType;
  }
  if(transaction.type === "member_deposit"){
    return transaction.relatedType === "deposit" &&
      transaction.relatedRecordId === transaction.transactionId &&
      typeof transaction.memberId === "string" &&
      Boolean(transaction.memberId) &&
      typeof transaction.memberName === "string" &&
      Boolean(transaction.memberName.trim()) &&
      transaction.referenceKey === transaction.reference &&
      REFERENCE_PATTERN.test(transaction.referenceKey) &&
      transaction.transactionId === `member_deposit__${transaction.referenceKey}`;
  }
  if(transaction.type === "other_income"){
    return typeof transaction.referenceKey === "string" &&
      REFERENCE_PATTERN.test(transaction.referenceKey) &&
      transaction.transactionId === `other_income__${transaction.referenceKey}` &&
      !transaction.relatedRecordId &&
      !transaction.relatedType;
  }
  return typeof transaction.relatedType === "string" &&
    Boolean(transaction.relatedType) &&
    typeof transaction.relatedRecordId === "string" &&
    Boolean(transaction.relatedRecordId) &&
    transaction.transactionId === `${transaction.type}__${transaction.relatedRecordId}` &&
    (
      transaction.type !== "personal_reimbursement" ||
      typeof transaction.memberId === "string" &&
        Boolean(transaction.memberId) &&
        typeof transaction.memberName === "string" &&
        Boolean(transaction.memberName.trim())
    );
}

export function summarizeFundLedger(transactions){
  if(!Array.isArray(transactions)){
    throw new Error("Fund transactions must be a list.");
  }
  const ids = new Set();
  let ledgerMessId = null;
  let ledgerCurrencyCode = null;
  let ledgerCurrencyPeriodId = null;
  let openingBalanceCents = null;
  let inflowsCents = 0;
  let outflowsCents = 0;

  for(const transaction of transactions){
    if(!isValidTransaction(transaction)){
      return {
        verified: false,
        reason: "invalid_transaction",
        openingBalanceCents: null,
        inflowsCents: null,
        outflowsCents: null,
        balanceCents: null
      };
    }
    if(ledgerMessId !== null && transaction.messId !== ledgerMessId){
      return {
        verified: false,
        reason: "cross_tenant_transaction",
        openingBalanceCents: null,
        inflowsCents: null,
        outflowsCents: null,
        balanceCents: null
      };
    }
    const currencyCode = transaction.currencyCode ?? transaction.currency ?? "BDT";
    const periodId = transaction.currencyPeriodId ?? null;
    if((ledgerCurrencyCode !== null && currencyCode !== ledgerCurrencyCode) ||
      (ledgerCurrencyPeriodId !== null && periodId !== ledgerCurrencyPeriodId) ||
      (ledgerCurrencyPeriodId === null && periodId !== null && ledgerCurrencyCode !== null)){
      return { verified:false, reason:"mixed_currency_period", openingBalanceCents:null, inflowsCents:null, outflowsCents:null, balanceCents:null };
    }
    ledgerMessId = transaction.messId;
    ledgerCurrencyCode = currencyCode;
    ledgerCurrencyPeriodId = periodId;
    if(transaction.type === "opening_balance" && openingBalanceCents !== null){
      return {
        verified: false,
        reason: "duplicate_opening_balance",
        openingBalanceCents: null,
        inflowsCents: null,
        outflowsCents: null,
        balanceCents: null
      };
    }
    if(ids.has(transaction.transactionId)){
      return {
        verified: false,
        reason: "duplicate_transaction",
        openingBalanceCents: null,
        inflowsCents: null,
        outflowsCents: null,
        balanceCents: null
      };
    }
    ids.add(transaction.transactionId);

    if(transaction.type === "opening_balance"){
      openingBalanceCents = transaction.amountCents;
      continue;
    }

    if(transaction.direction === "inflow"){
      inflowsCents += transaction.amountCents;
    }else{
      outflowsCents += transaction.amountCents;
    }
    if(!Number.isSafeInteger(inflowsCents) || !Number.isSafeInteger(outflowsCents)){
      return {
        verified: false,
        reason: "balance_overflow",
        openingBalanceCents: null,
        inflowsCents: null,
        outflowsCents: null,
        balanceCents: null
      };
    }
  }

  if(openingBalanceCents === null){
    return {
      verified: false,
      reason: "opening_balance_required",
      openingBalanceCents: null,
      inflowsCents,
      outflowsCents,
      balanceCents: null
    };
  }
  const balanceCents = openingBalanceCents + inflowsCents - outflowsCents;
  if(!Number.isSafeInteger(balanceCents)){
    return {
      verified: false,
      reason: "balance_overflow",
      openingBalanceCents: null,
      inflowsCents: null,
      outflowsCents: null,
      balanceCents: null
    };
  }
  return {
    verified: true,
    reason: null,
    openingBalanceCents,
    inflowsCents,
    outflowsCents,
    balanceCents
  };
}

export function calculateReconciliation(ledgerSummary, physicalBalanceCents){
  if(!ledgerSummary?.verified || !Number.isSafeInteger(physicalBalanceCents) ||
    physicalBalanceCents < 0){
    throw new Error("A verified ledger and valid physical balance are required.");
  }
  const differenceCents = physicalBalanceCents - ledgerSummary.balanceCents;
  if(!Number.isSafeInteger(differenceCents)){
    throw new Error("Reconciliation difference exceeds the supported range.");
  }
  return {
    ledgerBalanceCents: ledgerSummary.balanceCents,
    physicalBalanceCents,
    differenceCents,
    adjustmentType: differenceCents > 0
      ? "adjustment_in"
      : differenceCents < 0
        ? "adjustment_out"
        : null,
    adjustmentCents: Math.abs(differenceCents)
  };
}

export function assertFundOutflowAvailable(ledgerSummary, amountCents){
  if(
    !ledgerSummary?.verified ||
    !Number.isSafeInteger(amountCents) ||
    amountCents <= 0
  ){
    throw new Error("A verified Fund balance and valid payment amount are required.");
  }
  if(amountCents > ledgerSummary.balanceCents){
    throw new Error("Fund balance is insufficient for this payment.");
  }
  return ledgerSummary.balanceCents - amountCents;
}

export function assertExpenseEligibleForFundPayment(expense, messId){
  if(
    !expense ||
    expense.messId !== messId ||
    expense.status === "void" ||
    expense.paymentSource !== "mess_fund" ||
    expense.fundPaymentStatus === "paid" ||
    !Number.isSafeInteger(expense.amountCents) ||
    expense.amountCents <= 0
  ){
    throw new Error("This expense is not eligible for a Fund payment.");
  }
  return expense.amountCents;
}

export function assertReimbursementPending(expense, messId){
  if(
    !expense ||
    expense.messId !== messId ||
    expense.status === "void" ||
    expense.paymentSource !== "member_personal_money" ||
    expense.reimbursementStatus !== "pending" ||
    !Number.isSafeInteger(expense.reimbursementPayableCents) ||
    expense.reimbursementPayableCents <= 0 ||
    expense.reimbursementPayableCents > expense.personallyPaidCents ||
    expense.reimbursementTransactionId
  ){
    throw new Error("This expense has no valid pending reimbursement.");
  }
  return expense.reimbursementPayableCents;
}

export function validateFundDepositMember(member, messId){
  if(
    !member ||
    member.messId !== messId ||
    typeof member.id !== "string" ||
    !member.id ||
    typeof member.name !== "string" ||
    !member.name.trim() ||
    !["Active", "active"].includes(member.status)
  ){
    throw new Error("Choose an active member from this mess.");
  }
  return { id: member.id, name: member.name.trim() };
}

export function formatFundMoney(cents, symbol = "৳"){
  if(!Number.isSafeInteger(cents)){
    throw new Error("Invalid Fund amount.");
  }
  return `${(cents / 100).toFixed(2)} ${symbol || "৳"}`;
}
