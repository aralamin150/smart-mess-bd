import test from "node:test";
import assert from "node:assert/strict";

import {
  MAX_ALLOCATION_MEMBERS,
  assertExpenseCanBeEdited,
  assertFixedExpenseInput,
  assertPersonalExpenseInput,
  assertVoidReason,
  allocateExpense,
  canManageExpenses,
  getMemberFixedExpenseAllocationCents,
  isPersonalExpenseEnabled,
  parseAmountToCents
} from "../assets/js/expense-helpers.mjs";
import {
  calculateMonthlyMealSummary
} from "../assets/js/meal-helpers.mjs";

const tenantMembers = [
  { id: "m-2", data: { name: "Karim" } },
  { id: "m-1", data: { name: "Rahim" } },
  { id: "m-3", data: { name: "Nila" } }
];

test("parses positive amounts exactly to integer cents", ()=>{
  assert.equal(parseAmountToCents("12"), 1200);
  assert.equal(parseAmountToCents("12.3"), 1230);
  assert.equal(parseAmountToCents("12.34"), 1234);
  for(const value of ["0", "0.00", "-1", "1.001", "1,000", "NaN", ""]){
    assert.throws(()=>parseAmountToCents(value));
  }
});

test("equal and selected-member splits distribute remainder deterministically", ()=>{
  for(const method of ["equal", "selected"]){
    const result = allocateExpense({
      amountCents: 10001,
      method,
      selectedMembers: [{ memberId: "m-2" }, { memberId: "m-1" }, { memberId: "m-3" }],
      tenantMembers,
      allocatedAt: "2026-12-12T00:00:00.000Z"
    });
    assert.deepEqual(
      result.map(({ memberId, amountCents })=>[memberId, amountCents]),
      [["m-1", 3334], ["m-2", 3334], ["m-3", 3333]]
    );
    assert.equal(result.reduce((sum, item)=>sum + item.amountCents, 0), 10001);
    assert.ok(result.every((item)=>item.allocatedAt === "2026-12-12T00:00:00.000Z"));
  }
});

test("custom split must reconcile exactly and retain member snapshots", ()=>{
  const snapshot = allocateExpense({
    amountCents: 1000,
    method: "custom",
    selectedMembers: [
      { memberId: "m-2", amountCents: 650 },
      { memberId: "m-1", amountCents: 350 }
    ],
    tenantMembers
  });
  assert.deepEqual(
    snapshot.map(({ memberId, memberName, amountCents, allocationMethod })=>
      [memberId, memberName, amountCents, allocationMethod]
    ),
    [["m-1", "Rahim", 350, "custom"], ["m-2", "Karim", 650, "custom"]]
  );
  assert.throws(()=>allocateExpense({
    amountCents: 1000,
    method: "custom",
    selectedMembers: [
      { memberId: "m-1", amountCents: 300 },
      { memberId: "m-2", amountCents: 650 }
    ],
    tenantMembers
  }), /exactly equal/);
  assert.throws(()=>allocateExpense({
    amountCents: Number.MAX_SAFE_INTEGER,
    method: "custom",
    selectedMembers: [
      { memberId: "m-1", amountCents: Number.MAX_SAFE_INTEGER },
      { memberId: "m-2", amountCents: 2 }
    ],
    tenantMembers
  }), /exactly equal/);
});

test("member fixed-expense share follows allocation snapshots and rejects unallocated history", ()=>{
  const expenses = [
    {
      expenseType: "fixed",
      status: "active",
      amountCents: 1001,
      allocationSnapshot: [
        { memberId: "m-1", amountCents: 501 },
        { memberId: "m-2", amountCents: 500 }
      ]
    },
    {
      expenseType: "fixed",
      status: "void",
      amountCents: 250,
      allocationSnapshot: [{ memberId: "m-1", amountCents: 250 }]
    }
  ];
  assert.equal(getMemberFixedExpenseAllocationCents(expenses, "m-1"), 501);
  assert.equal(getMemberFixedExpenseAllocationCents(expenses, "m-3"), 0);
  assert.equal(getMemberFixedExpenseAllocationCents([
    ...expenses,
    { expenseType: "legacy", amount: 20, status: "active" }
  ], "m-1"), null);
  assert.equal(getMemberFixedExpenseAllocationCents([{
    ...expenses[0],
    allocationSnapshot: [{ memberId: "m-1", amountCents: 500 }]
  }], "m-1"), null);
});

test("rejects invalid amounts, methods, members, duplicates and over-limit selection", ()=>{
  const base = {
    amountCents: 500,
    method: "equal",
    selectedMembers: [{ memberId: "m-1" }],
    tenantMembers
  };
  for(const amountCents of [-1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1]){
    assert.throws(()=>allocateExpense({ ...base, amountCents }));
  }
  assert.throws(()=>allocateExpense({ ...base, method: "other" }));
  assert.throws(()=>allocateExpense({ ...base, selectedMembers: [] }));
  assert.throws(()=>allocateExpense({
    ...base,
    selectedMembers: [{ memberId: "unknown" }]
  }), /tenant/);
  assert.throws(()=>allocateExpense({
    ...base,
    selectedMembers: [{ memberId: "m-1" }, { memberId: "m-1" }]
  }), /Duplicate/);
  assert.throws(()=>allocateExpense({
    ...base,
    selectedMembers: Array.from({ length: MAX_ALLOCATION_MEMBERS + 1 }, (_, index)=>({
      memberId: `m-${index}`
    }))
  }), /no more than/);
  assert.throws(()=>allocateExpense({
    ...base,
    method: "custom",
    selectedMembers: [{ memberId: "m-1", amountCents: 0 }]
  }), /positive/);
});

test("fixed expenses validate category, month, payment source and tenant payer", ()=>{
  const fixed = assertFixedExpenseInput({
    title: "Internet bill",
    category: "Internet",
    amount: "1250.75",
    date: "2026-12-10",
    billingMonth: "2026-12",
    paymentSource: "member_personal_money",
    payingMemberId: "m-1",
    selectedMembers: [{ memberId: "m-1" }, { memberId: "m-2" }],
    allocationMethod: "selected"
  }, tenantMembers, "2026-12-12T00:00:00.000Z");
  assert.equal(fixed.amountCents, 125075);
  assert.equal(fixed.amount, 1250.75);
  assert.equal(fixed.payingMemberName, "Rahim");
  assert.equal(fixed.fundIntegrationStatus, "unavailable");
  assert.equal(fixed.reimbursementStatus, "unavailable");
  assert.equal(fixed.allocationSnapshot.length, 2);

  assert.throws(()=>assertFixedExpenseInput({
    title: "Wrong month",
    category: "Internet",
    amount: "20",
    date: "2026-12-10",
    billingMonth: "2026-11",
    paymentSource: "mess_fund",
    selectedMembers: [{ memberId: "m-1" }],
    allocationMethod: "equal"
  }, tenantMembers), /Billing month/);
  assert.throws(()=>assertFixedExpenseInput({
    title: "Cross tenant",
    category: "Internet",
    amount: "20",
    date: "2026-12-10",
    billingMonth: "2026-12",
    paymentSource: "member_personal_money",
    payingMemberId: "other-mess",
    selectedMembers: [{ memberId: "m-1" }],
    allocationMethod: "equal"
  }, tenantMembers), /Paying member/);
});

test("personal expense belongs to one tenant member and cannot create allocations", ()=>{
  const expense = assertPersonalExpenseInput({
    title: "Medicine",
    category: "Medicine",
    amount: "80.25",
    date: "2026-12-01",
    billingMonth: "2026-12",
    memberId: "m-1",
    paymentSource: "member_personal_money",
    payingMemberId: "m-2"
  }, tenantMembers);
  assert.equal(expense.memberId, "m-1");
  assert.equal(expense.memberName, "Rahim");
  assert.equal(expense.payingMemberName, "Karim");
  assert.equal(expense.amountCents, 8025);
  assert.equal(expense.reimbursementStatus, "unavailable");
  assert.equal(Object.hasOwn(expense, "allocationSnapshot"), false);

  assert.throws(()=>assertPersonalExpenseInput({
    title: "Medicine",
    category: "Medicine",
    amount: "80",
    date: "2026-12-01",
    billingMonth: "2026-12",
    memberId: "",
    paymentSource: "mess_fund"
  }, tenantMembers), /No|member/);
  assert.throws(()=>assertPersonalExpenseInput({
    title: "Medicine",
    category: "Medicine",
    amount: "80",
    date: "2026-12-01",
    billingMonth: "2026-12",
    memberId: "unknown",
    paymentSource: "mess_fund"
  }, tenantMembers), /tenant/);
});

test("fixed expense edit cannot alter amounts, payment or allocation history", ()=>{
  const before = {
    expenseType: "fixed",
    status: "active",
    title: "Rent",
    category: "House Rent",
    amountCents: 30000,
    paymentSource: "mess_fund",
    allocationSnapshot: [{ memberId: "m-1", amountCents: 30000 }],
    date: "2026-12-01",
    billingMonth: "2026-12"
  };
  const next = assertExpenseCanBeEdited(before, { title: "Monthly rent" });
  assert.equal(next.amountCents, before.amountCents);
  assert.equal(next.allocationSnapshot, before.allocationSnapshot);
  assert.throws(()=>assertExpenseCanBeEdited(before, { amountCents: 1 }), /cannot be edited/);
  assert.throws(()=>assertExpenseCanBeEdited(before, { allocationSnapshot: [] }), /cannot be edited/);
});

test("void reasons and optional personal expense settings fail closed", ()=>{
  assert.equal(assertVoidReason("Duplicate entry"), "Duplicate entry");
  assert.throws(()=>assertVoidReason(""), /reason/);
  assert.throws(()=>assertVoidReason("x".repeat(501)), /reason/);
  assert.equal(isPersonalExpenseEnabled(undefined), false);
  assert.equal(isPersonalExpenseEnabled({ enabled: false }), false);
  assert.equal(isPersonalExpenseEnabled({ enabled: true }), true);
});

test("only active tenant managers can use expense controls", ()=>{
  assert.equal(canManageExpenses({
    role: "manager",
    messId: "mess-a",
    status: "active"
  }, "mess-a"), true);
  assert.equal(canManageExpenses({
    role: "admin",
    messId: "mess-a",
    status: "active"
  }, "mess-a"), true);
  assert.equal(canManageExpenses({ role: "viewer", messId: "mess-a" }, "mess-a"), false);
  assert.equal(canManageExpenses({ role: "manager", messId: "mess-b" }, "mess-a"), false);
  assert.equal(canManageExpenses({
    role: "manager",
    messId: "mess-a",
    status: "disabled"
  }, "mess-a"), false);
  assert.equal(canManageExpenses({
    role: "manager",
    messId: "mess-a",
    status: "Disabled"
  }, "mess-a"), false);
});

test("fixed and personal expense lifecycle does not feed P03 meal-rate input", ()=>{
  const meals = [
    { memberId:"m-1", member:"Rahim", date:"2026-12-01", total:2 }
  ];
  const fixedExpense = {
    expenseType:"fixed",
    amountCents:10000,
    category:"House Rent",
    status:"active"
  };
  const personalExpense = {
    expenseType:"personal",
    amountCents:2000,
    category:"Personal Food",
    status:"active"
  };
  const baseline = calculateMonthlyMealSummary(meals, "2026-12");
  assert.equal(baseline.mealRateCents, null);
  for(const expense of [fixedExpense, personalExpense]){
    for(const lifecycle of [
      expense,
      { ...expense, title:"Edited" },
      { ...expense, status:"void", voidReason:"duplicate" }
    ]){
      assert.deepEqual(calculateMonthlyMealSummary(meals, "2026-12"), baseline);
      assert.equal(lifecycle.amountCents, expense.amountCents);
    }
  }
  assert.equal(calculateMonthlyMealSummary(meals, "2026-12", {
    kind:"expense_purchase",
    month:"2026-12",
    totalCostCents:10000,
    sourceIds:["purchase-1"]
  }).mealRateCents, null);
});
