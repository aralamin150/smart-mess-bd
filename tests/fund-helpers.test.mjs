import test from "node:test";
import assert from "node:assert/strict";

import {
  FUND_TRANSACTION_TYPES,
  assertFundOutflowAvailable,
  assertExpenseEligibleForFundPayment,
  assertReimbursementPending,
  buildFundTransaction,
  calculateReconciliation,
  canManageFund,
  makeFundTransactionId,
  normalizeFundReference,
  parseFundAmountToCents,
  reverseLegacyDepositAdvance,
  summarizeFundLedger,
  validateFundDepositLinks,
  validateFundDepositMember
} from "../assets/js/fund-helpers.mjs";

const opening = (amountCents = 0)=>({
  transactionId: "opening_balance",
  idempotencyKey: "opening_balance",
  messId:"mess-a",
  type: "opening_balance",
  direction: "inflow",
  amountCents,
  currency: "BDT",
  date: "2026-12-01",
  description:"Verified opening balance",
  reference:"OPENING_BALANCE",
  createdBy:"manager-1",
  createdByName:"Manager",
  createdAt:"server-timestamp",
  auditId:"audit-opening",
  confirmedActual:true,
  status: "verified"
});

const tx = (type, amountCents, reference)=>{
  const transactionId = makeFundTransactionId(type, reference);
  const record = {
    transactionId,
    idempotencyKey: transactionId,
    messId:"mess-a",
    type,
    direction: FUND_TRANSACTION_TYPES[type],
    amountCents,
    currency: "BDT",
    date: "2026-12-02",
    description:`Verified ${type}`,
    reference:type === "member_deposit" ? reference.toLowerCase() : reference,
    createdBy:"manager-1",
    createdByName:"Manager",
    createdAt:"server-timestamp",
    auditId:`audit-${transactionId}`,
    confirmedActual:true,
    status: "verified"
  };
  if(type === "member_deposit"){
    record.relatedType = "deposit";
    record.relatedRecordId = transactionId;
    record.memberId = "member-1";
    record.memberName = "Rahim";
    record.referenceKey = reference.toLowerCase();
  }else if(type === "other_income"){
    record.referenceKey = reference.toLowerCase();
  }else{
    record.relatedType = type === "market_payment"
      ? "marketPurchase"
      : type === "fixed_expense_payment"
        ? "fixedExpense"
        : type === "personal_reimbursement"
          ? "personalExpense"
          : "reconciliation";
    record.relatedRecordId = reference;
    if(type === "personal_reimbursement"){
      record.memberId = "member-1";
      record.memberName = "Rahim";
    }
  }
  return record;
};

test("parses exact cents and supports a confirmed zero opening balance", ()=>{
  assert.equal(parseFundAmountToCents("0", { allowZero:true }), 0);
  assert.equal(parseFundAmountToCents("123.45"), 12345);
  for(const amount of ["-1", "1.001", "1,000", "01", ""]){
    assert.throws(()=>parseFundAmountToCents(amount));
  }
  assert.throws(()=>parseFundAmountToCents("-1", { allowZero:true }));
});

test("requires valid deterministic references for retry-safe transactions", ()=>{
  assert.equal(normalizeFundReference("  CASH-001  "), "CASH-001");
  assert.equal(makeFundTransactionId("member_deposit", "CASH-001"),
    "member_deposit__cash-001");
  assert.throws(()=>normalizeFundReference("../unsafe"));
  assert.throws(()=>normalizeFundReference("ab"));
});

test("rejects unconfirmed openings and reuses the same member-deposit key on retry", ()=>{
  const openingInput = {
    messId:"mess-a",
    type:"opening_balance",
    amountCents:0,
    date:"2026-12-01",
    createdBy:"manager-1",
    description:"Starting cash",
    auditId:"audit-0",
    createdAt:"server-timestamp",
    confirmedActual:false
  };
  assert.throws(()=>buildFundTransaction(openingInput), /Confirm/);
  const verifiedOpening = buildFundTransaction({ ...openingInput, confirmedActual:true });
  assert.equal(verifiedOpening.relatedType, null);
  assert.equal(verifiedOpening.relatedRecordId, null);
  const firstAttempt = makeFundTransactionId("member_deposit", "RECEIPT-8");
  const retry = makeFundTransactionId("member_deposit", "receipt-8");
  assert.equal(firstAttempt, retry);
});

test("opening balance remains unavailable until one verified opening is present", ()=>{
  assert.equal(summarizeFundLedger([]).reason, "opening_balance_required");
  const zeroBalance = summarizeFundLedger([opening(0)]);
  assert.equal(zeroBalance.verified, true);
  assert.equal(zeroBalance.balanceCents, 0);
  assert.equal(summarizeFundLedger([opening(), opening()]).reason,
    "duplicate_opening_balance");
});

test("calculates ledger balance from validated inflows and outflows only", ()=>{
  const summary = summarizeFundLedger([
    opening(10000),
    tx("member_deposit", 3000, "DEP-01"),
    tx("other_income", 500, "INC-01"),
    tx("market_payment", 2000, "marketId1"),
    tx("adjustment_out", 250, "reconciliation1")
  ]);
  assert.deepEqual(
    [summary.verified, summary.openingBalanceCents, summary.inflowsCents,
      summary.outflowsCents, summary.balanceCents],
    [true, 10000, 3500, 2250, 11250]
  );
  assert.equal(summarizeFundLedger([
    opening(),
    { ...tx("member_deposit", 10, "DEP-02"), direction:"outflow" }
  ]).verified, false);
  assert.equal(summarizeFundLedger([
    opening(),
    tx("member_deposit", Number.MAX_SAFE_INTEGER, "DEP-03"),
    tx("other_income", 1, "INC-02")
  ]).reason, "balance_overflow");
});

test("requires a transaction ID equal to its idempotency key and rejects duplicates", ()=>{
  const deposit = tx("member_deposit", 100, "DEP-04");
  assert.equal(summarizeFundLedger([opening(), deposit, deposit]).reason,
    "duplicate_transaction");
  assert.equal(summarizeFundLedger([
    opening(),
    { ...deposit, idempotencyKey:"different-key" }
  ]).verified, false);
  assert.equal(summarizeFundLedger([
    opening(),
    { ...deposit, messId:"another-mess" }
  ]).reason, "cross_tenant_transaction");
});

test("records a reconciliation difference without modifying the ledger", ()=>{
  const ledger = [opening(5000), tx("market_payment", 1000, "marketId2")];
  const before = summarizeFundLedger(ledger);
  const reconciliation = calculateReconciliation(before, 3500);
  assert.deepEqual(
    [reconciliation.ledgerBalanceCents, reconciliation.physicalBalanceCents,
      reconciliation.differenceCents, reconciliation.adjustmentType,
      reconciliation.adjustmentCents],
    [4000, 3500, -500, "adjustment_out", 500]
  );
  assert.equal(summarizeFundLedger(ledger).balanceCents, 4000);
  assert.throws(()=>calculateReconciliation(
    summarizeFundLedger([]), 100
  ));
});

test("rejects outflows above the verified balance and returns exact cents remaining", ()=>{
  const summary = summarizeFundLedger([
    opening(1500),
    tx("member_deposit", 250, "DEP-10")
  ]);
  assert.equal(assertFundOutflowAvailable(summary, 1750), 0);
  assert.throws(()=>assertFundOutflowAvailable(summary, 1751), /insufficient/);
  assert.throws(()=>assertFundOutflowAvailable(
    summarizeFundLedger([]),
    100
  ), /verified Fund balance/);
});

test("allows only valid active same-tenant member deposits and managers", ()=>{
  const member = {
    id:"member-1",
    messId:"mess-a",
    name:"Rahim",
    status:"Active"
  };
  assert.deepEqual(validateFundDepositMember(member, "mess-a"), {
    id:"member-1",
    name:"Rahim"
  });
  assert.throws(()=>validateFundDepositMember({
    ...member,
    messId:"mess-b"
  }, "mess-a"));
  assert.throws(()=>validateFundDepositMember({
    ...member,
    status:"Inactive"
  }, "mess-a"));
  assert.equal(canManageFund({
    role:"manager",
    messId:"mess-a",
    status:"active"
  }, "mess-a"), true);
  assert.equal(canManageFund({
    role:"viewer",
    messId:"mess-a"
  }, "mess-a"), false);
  assert.equal(canManageFund({
    role:"manager",
    messId:"mess-b"
  }, "mess-a"), false);
});

test("only explicit eligible expense states allow payments and reimbursements", ()=>{
  const fixed = {
    messId:"mess-a",
    status:"active",
    paymentSource:"mess_fund",
    amountCents:1000
  };
  assert.equal(assertExpenseEligibleForFundPayment(fixed, "mess-a"), 1000);
  assert.throws(()=>assertExpenseEligibleForFundPayment({
    ...fixed,
    status:"void"
  }, "mess-a"));
  assert.throws(()=>assertExpenseEligibleForFundPayment({
    ...fixed,
    messId:"mess-b"
  }, "mess-a"));
  assert.throws(()=>assertExpenseEligibleForFundPayment({
    ...fixed,
    fundPaymentStatus:"paid"
  }, "mess-a"));
  assert.throws(()=>assertExpenseEligibleForFundPayment({
    ...fixed,
    paymentSource:"member_personal_money"
  }, "mess-a"));

  const personal = {
    messId:"mess-a",
    status:"active",
    paymentSource:"member_personal_money",
    reimbursementStatus:"pending",
    reimbursementPayableCents:700,
    personallyPaidCents:1000
  };
  assert.equal(assertReimbursementPending(personal, "mess-a"), 700);
  assert.throws(()=>assertReimbursementPending({
    ...personal,
    reimbursementPayableCents:1001
  }, "mess-a"));
  assert.throws(()=>assertReimbursementPending({
    ...personal,
    reimbursementTransactionId:"already-settled"
  }, "mess-a"));
  assert.throws(()=>assertReimbursementPending({
    ...personal,
    status:"void"
  }, "mess-a"));
});

test("reconciliation proposals never change the ledger without a separate transaction", ()=>{
  const ledger = [opening(10000), tx("member_deposit", 3000, "DEP-30")];
  const before = summarizeFundLedger(ledger);
  const proposal = calculateReconciliation(before, 12000);
  assert.equal(proposal.adjustmentType, "adjustment_out");
  assert.equal(proposal.adjustmentCents, 1000);
  assert.equal(summarizeFundLedger(ledger).balanceCents, 13000);
});

test("builds confirmed, tenant-scoped Fund transactions with explicit snapshots", ()=>{
  const record = buildFundTransaction({
    messId:"mess-a",
    type:"member_deposit",
    amountCents:1250,
    date:"2026-12-12",
    createdBy:"manager-1",
    description:"Cash deposit received",
    reference:"CASH-12",
    relatedType:"deposit",
    relatedRecordId:"member_deposit__cash-12",
    member:{ id:"member-1", name:"Rahim" },
    auditId:"audit-1",
    createdAt:"server-timestamp",
    confirmedActual:true
  });
  assert.equal(record.transactionId, "member_deposit__cash-12");
  assert.equal(record.memberId, "member-1");
  assert.equal(record.direction, "inflow");
  assert.equal(record.status, "verified");
  assert.throws(()=>buildFundTransaction({
    messId:"mess-a",
    type:"member_deposit",
    amountCents:1250,
    date:"2026-12-12",
    createdBy:"manager-1",
    description:"Not confirmed",
    reference:"CASH-13",
    relatedType:"deposit",
    relatedRecordId:"member_deposit__cash-13",
    member:{ id:"member-1", name:"Rahim" },
    auditId:"audit-2",
    createdAt:"server-timestamp",
    confirmedActual:false
  }), /Confirm/);
});


test("legacy deposit reversal refuses to hide member-advance shortfalls", ()=>{
  assert.equal(reverseLegacyDepositAdvance(5000, 1250), 3750);
  assert.equal(reverseLegacyDepositAdvance(1250, 1250), 0);
  assert.throws(()=>reverseLegacyDepositAdvance(1000, 1250), /lower than this deposit/);
  assert.throws(()=>reverseLegacyDepositAdvance(1000, 0), /amounts are invalid/);
  assert.throws(()=>reverseLegacyDepositAdvance(-1, 100), /amounts are invalid/);
});


test("Fund ledger requires every member-deposit transaction to match its tenant deposit record", ()=>{
  const memberDeposit = tx("member_deposit", 2500, "DEP-LINK-1");
  const ledger = [opening(10000), memberDeposit];
  const summary = summarizeFundLedger(ledger);
  const linkedDeposit = {
    id:memberDeposit.transactionId,
    messId:"mess-a",
    fundTransactionId:memberDeposit.transactionId,
    memberId:"member-1",
    member:"Rahim",
    amountCents:2500,
    trxId:memberDeposit.reference,
    status:"PAID"
  };
  assert.equal(validateFundDepositLinks(summary, ledger, [linkedDeposit]).verified, true);
  assert.equal(validateFundDepositLinks(summary, ledger, []).reason, "deposit_link_mismatch");
  assert.equal(validateFundDepositLinks(summary, [
    { ...opening(10000), documentId:"forged-opening-id" }, memberDeposit
  ], [linkedDeposit]).reason, "deposit_link_mismatch");
  assert.equal(validateFundDepositLinks(summary, ledger, [{
    ...linkedDeposit, amountCents:2499
  }]).reason, "deposit_link_mismatch");
  assert.equal(validateFundDepositLinks(summary, ledger, [{
    ...linkedDeposit, messId:"mess-b"
  }]).reason, "deposit_link_mismatch");
  assert.equal(validateFundDepositLinks(summary, ledger, [
    linkedDeposit,
    { id:"old-legacy-deposit", amount:25, member:"Rahim" }
  ]).verified, true);
});
