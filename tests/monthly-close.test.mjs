import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import {
  accountingMonth, amountToCents, buildMonthlyCloseSnapshot, calculateCloseTotals,
  calculateMemberCarryForward, centsToDecimal, committedCentsText, prepareMonthlyClose, reviewMonthState
} from "../assets/js/monthly-close-helpers.mjs";
import { closeWrites, reopenWrites } from "../assets/js/monthly-close-store.mjs";

const month = "2025-05";
const actor = { uid: "manager", name: "Manager", role: "manager" };
const row = { memberId: "m1", openingDueCents: 2000, openingCreditCents: 500, confirmedChargeCents: 3500 };
const receipt = {
  memberId: "m1", member: "Member One", date: "2025-05-05", month,
  amountCents: 2800, amount: 28, status: "PAID", trxId: "txn-123", receiptNo: "RCT-txn-123"
};
const record = (id, data, updateTime = "time-1") => ({ id, data, updateTime });
const baseline = (baselineMonth = month) => [record("sequence", {
  baselineMonth, initializedAt: "2025-04-01T00:00:00Z", initializedBy: "operator@example.test"
})];

function source(overrides = {}) {
  return {
    members: [record("m1", { name: "Member One", due: 90, advance: 120 })],
    meals: [record("meal-1", { date: "2025-05-06", member: "member one", total: 1.5 })],
    expenses: [
      record("expense-1", { billingMonth: month, amount: "12.91" }),
      record("void", { billingMonth: month, status: "void" })
    ],
    deposits: [record("receipt-1", receipt)],
    monthlyCloses: [],
    monthlyCloseControl: baseline(),
    ...overrides
  };
}

function build(sources = source(), entries = [row]) {
  return buildMonthlyCloseSnapshot({
    period: prepareMonthlyClose(month, sources), entries, actor, version: 1
  });
}

test("carry-forward handles partial, exact, overpaid and zero balances without floating-point loss", () => {
  for (const [paid, due, credit] of [[2800, 2200, 0], [5000, 0, 0], [5800, 0, 800]]) {
    assert.deepEqual(calculateMemberCarryForward({ ...row, periodDepositCents: paid }), {
      closingDueCents: due, closingCreditCents: credit
    });
  }
  assert.deepEqual(calculateMemberCarryForward({
    openingDueCents: 0, openingCreditCents: 0, confirmedChargeCents: 0, periodDepositCents: 0
  }), { closingDueCents: 0, closingCreditCents: 0 });
  const max = Number.MAX_SAFE_INTEGER;
  assert.equal(calculateMemberCarryForward({
    openingDueCents: max, openingCreditCents: 0, confirmedChargeCents: 2, periodDepositCents: max
  }).closingDueCents, 2);
  assert.equal(centsToDecimal(max), "90071992547409.91");
  assert.equal(amountToCents("90071992547409.91"), max);
  assert.throws(() => calculateMemberCarryForward({
    openingDueCents: max, openingCreditCents: 0, confirmedChargeCents: 1, periodDepositCents: 0
  }), /supported range/);
  assert.throws(() => calculateCloseTotals([
    { ...row, openingDueCents: max, periodDepositCents: 0, closingCreditCents: 0, closingDueCents: 0 },
    { ...row, periodDepositCents: 0, closingCreditCents: 0, closingDueCents: 0 }
  ]), /supported range/);
});

test("historical opening amounts require entries or come exactly from the previous close", () => {
  assert.equal(prepareMonthlyClose(month, source()).members[0].openingDueCents, null);
  assert.equal(prepareMonthlyClose(month, source()).members[0].openingCreditCents, null);
  assert.throws(() => build(source(), [{ ...row, openingDueCents: undefined }]), /Opening due/);
  const carried = build(source({ monthlyCloseControl: baseline("2025-04"), monthlyCloses: [record("2025-04", {
    status: "closed", eventId: "previous-close", members: [{ memberId: "m1", closingDueCents: 90, closingCreditCents: 0 }]
  })] }));
  assert.equal(carried.members[0].openingDueCents, 90);
  assert.equal(carried.members[0].openingCreditCents, 0);
  assert.equal(carried.previousCloseId, "previous-close");
});

test("allocated paid receipts, shared expense summary and validated meal units populate the snapshot", () => {
  const snapshot = build(source({ deposits: [
    record("receipt-1", receipt),
    record("legacy", { member: " MEMBER ONE ", billingMonth: month, amount: "0.29", status: "paid", receiptNo: "legacy-29" }),
    record("unpaid", { month, status: "PENDING", amount: 100, memberId: "m1" })
  ] }));
  assert.equal(snapshot.members[0].memberName, "Member One");
  assert.equal(snapshot.members[0].periodDepositCents, 2829);
  assert.equal(snapshot.members[0].closingDueCents, 2171);
  assert.deepEqual(snapshot.periodSummary, {
    activeExpenseCount: 1, expenseCents: 1291, mealRecordCount: 1, mealUnitsMilli: 1500
  });
  assert.equal(Object.hasOwn(snapshot, "mealRate"), false);
  assert.equal(Object.hasOwn(snapshot.members[0], "mealBill"), false);
});

test("duplicate receipt references block close, including a duplicate in a different period", () => {
  for (const duplicate of [
    { ...receipt, trxId: " TXN-123 ", receiptNo: "different" },
    { ...receipt, month: "2025-04", date: "2025-04-20", trxId: "different", receiptNo: "RCT-txn-123" }
  ]) {
    assert.throws(() => build(source({ deposits: [record("a", receipt), record("b", duplicate)] })), /Resolve the duplicate/);
  }
});

test("ambiguous and missing deposit identity require resolution", () => {
  const legacy = { billingMonth: month, member: "Member One", amount: 10, status: "PAID", trxId: "ref-legacy" };
  assert.throws(() => build(source({
    members: [record("m1", { name: "Member One" }), record("m2", { name: "Member One" })],
    deposits: [record("legacy", legacy)]
  })), /exactly one member/);
  assert.throws(() => build(source({ deposits: [record("unknown", { ...legacy, memberId: "deleted" })] })), /unknown member ID/);
  assert.throws(() => build(source({ deposits: [record("no-reference", { ...legacy, trxId: "" })] })), /missing a receipt/);
  assert.throws(() => build(source({ deposits: [record("wrong-id", { ...receipt, fundTransactionId: "wrong-id" })] })),
    /inconsistent Fund receipt identifiers/);
  const fundId = "member_deposit__txn-123";
  assert.equal(build(source({ deposits: [record(fundId, { ...receipt, fundTransactionId: fundId })] })).totals.periodDepositCents, 2800);
});

test("invalid, missing, negative and conflicting amounts cannot be rounded or ignored", () => {
  for (const value of [undefined, "", "-1", "1.005", "1e2", "90071992547409.92", null, Infinity]) {
    assert.throws(() => amountToCents(value));
    assert.throws(() => build(source({ expenses: [record("invalid", { month, amount: value })] })));
  }
  for (const invalid of [{ amountCents: NaN }, { amount: 2 }, { amountCents: -1 }, { amountCents: 0.5 },
    { amountCents: 9007199254740992 }, { status: null }]) {
    assert.throws(() => build(source({ deposits: [record("invalid", { ...receipt, ...invalid })] })));
  }
});

test("conflicting legacy period fields, invalid dates and duplicate or inconsistent meals block close", () => {
  assert.throws(() => build(source({
    deposits: [record("conflict", { ...receipt, billingMonth: "2025-04" })]
  })), /conflicting accounting period/);
  assert.throws(() => build(source({
    expenses: [record("invalid", { date: "2025-05-32", amount: 10 })]
  })), /invalid date/);
  const meal = { date: "2025-05-05", memberId: "m1", breakfast: 1, total: 1 };
  assert.throws(() => build(source({ meals: [record("a", meal), record("b", meal)] })), /duplicates/);
  assert.throws(() => build(source({ meals: [record("a", { ...meal, total: 2 })] })), /does not match/);
});

test("Dhaka calendar boundaries and historical gaps determine close eligibility", () => {
  assert.equal(accountingMonth(new Date("2025-05-31T17:59:59Z")), "2025-05");
  assert.equal(accountingMonth(new Date("2025-05-31T18:00:00Z")), "2025-06");
  assert.match(reviewMonthState(month, [], baseline(), new Date("2025-05-31T17:59:59Z")).closeBlock, /completed/);
  assert.match(reviewMonthState(month, [record("2025-03", { status: "closed" })], baseline("2025-03")).closeBlock, /preceding month/);
  assert.match(reviewMonthState(month, [record("2025-04", { status: "reopened" })], baseline("2025-04")).closeBlock, /earlier reopened/);
  assert.match(reviewMonthState(month, [record("2025-06", { status: "closed" })], baseline()).closeBlock, /later closed/);
});

test("the trusted baseline gates first close, skipped months and reopening", () => {
  assert.match(reviewMonthState(month, [], []).closeBlock, /waiting for a trusted baseline/);
  assert.match(reviewMonthState("2025-04", [], baseline()).closeBlock, /before the approved starting month/);
  assert.equal(reviewMonthState(month, [], baseline()).closeBlock, "");
  assert.match(reviewMonthState("2025-06", [], baseline()).closeBlock, /preceding month/);
  const current = record(month, { status: "closed", eventId: "close-may", version: 1, members: [] });
  assert.equal(reviewMonthState("2025-06", [current], baseline()).closeBlock, "");
  assert.match(reviewMonthState("2025-07", [current], baseline()).closeBlock, /preceding month/);
  assert.match(reviewMonthState(month, [current], []).reopenBlock, /trusted baseline/);
  assert.match(reviewMonthState(month, [current, record("2025-06", { status: "closed" })], baseline()).reopenBlock, /later closed/);
  assert.equal(reviewMonthState(month, [current], baseline()).reopenBlock, "");
});

test("close preparation rejects changed, inserted and removed records across all financial sources", () => {
  const reviewed = source();
  const action = (live) => closeWrites({ month, reviewed, entries: [row], actor, eventId: "close" }, live);
  for (const name of ["members", "deposits", "expenses", "meals"]) {
    const items = reviewed[name];
    assert.throws(() => action({ ...reviewed, [name]: [] }), /source data changed/);
    assert.throws(() => action({ ...reviewed, [name]: [...items, record("another", items[0].data)] }), /source data changed/);
    assert.throws(() => action({
      ...reviewed, [name]: [{ ...items[0], updateTime: "time-2" }, ...items.slice(1)]
    }), /source data changed/);
  }
  assert.throws(() => action({
    ...reviewed, monthlyCloses: [record("2025-04", { status: "closed", eventId: "live-previous" })]
  }), /source data changed/);
  assert.throws(() => action({ ...reviewed, monthlyCloses: [record(month, { status: "reopened", version: 1 })] }), /source data changed/);
  assert.throws(() => action({ ...reviewed, monthlyCloseControl: [] }), /source data changed/);
});

test("write plans retain reopen fields, advance one version and reject a stale exact-version reopen", () => {
  const reviewed = source({ monthlyCloses: [record(month, {
    status: "reopened", version: 2, eventId: "close-2", reopenReason: "Original correction"
  })] });
  const [state, event] = closeWrites({ month, reviewed, entries: [row], actor, eventId: "close-3" }, reviewed);
  assert.equal(state.update, true);
  assert.equal(state.data.version, 3);
  assert.equal(Object.hasOwn(state.data, "reopenReason"), false);
  assert.equal(event.update, false);
  assert.equal(event.data.version, 3);
  assert.throws(() => reopenWrites({
    month, actor, eventId: "stale-reopen", reason: "Correction for version two",
    reviewed: { version: 2, eventId: "close-2" }
  }, { monthlyCloses: [record(month, state.data)], monthlyCloseControl: baseline() }), /version or period order changed/);
});

test("closed view renders committed member identity, locked charge and all stored balances verbatim", () => {
  const code = readFileSync(new URL("../assets/js/monthly-close.js", import.meta.url), "utf8");
  const element = () => ({
    children: [], dataset: {},
    replaceChildren(...children) { this.children = children; },
    appendChild(child) { this.children.push(child); },
    closest: () => ({})
  });
  const rows = element();
  const sandbox = vm.createContext({
    committedCentsText, document: {
      getElementById: (id) => id === "closeMembers" ? rows : element(),
      createElement: element
    },
    onAuthStateChanged() {}, auth: {},
    committed: { members: [{
      memberId: "m1", memberName: "Saved Member Name", openingDueCents: 123,
      openingCreditCents: 45, confirmedChargeCents: 654, periodDepositCents: 10,
      closingDueCents: 909, closingCreditCents: 0
    }] }
  });
  vm.runInContext(code.slice(code.indexOf("const monthInput")), sandbox);
  vm.runInContext("renderCommitted(committed)", sandbox);
  assert.deepEqual(rows.children[0].children.map(({ textContent }) => textContent), [
    "Saved Member Name", "1.23", "0.45", "6.54", "0.10", "9.09", "0.00"
  ]);
});
