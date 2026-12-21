export const FIXED_EXPENSE_CATEGORIES = Object.freeze([
  "Food Expense",
  "House Rent",
  "Electricity",
  "Gas",
  "Water",
  "Internet",
  "Cleaning",
  "Maintenance",
  "Caretaker",
  "Common Supplies",
  "Other Fixed Expense"
]);

export const PERSONAL_EXPENSE_CATEGORIES = Object.freeze([
  "Personal Food",
  "Medicine",
  "Personal Shopping",
  "Personal Items",
  "Personal Transport",
  "Other Personal Expense"
]);

export const MAX_ALLOCATION_MEMBERS = 7;

export function parseAmountToCents(value, label = "Amount"){
  if(typeof value !== "string" && typeof value !== "number"){
    throw new Error(`${label} must be a positive amount`);
  }
  const text = String(value).trim();
  if(!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text)){
    throw new Error(`${label} must have at most two decimal places`);
  }
  const [whole, fraction = ""] = text.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if(!Number.isSafeInteger(cents) || cents <= 0){
    throw new Error(`${label} must be a positive safe amount`);
  }
  return cents;
}

function assertMember(member, label = "Member"){
  if(
    !member ||
    typeof member.id !== "string" ||
    !member.id.trim() ||
    !member.data ||
    typeof member.data.name !== "string" ||
    !member.data.name.trim()
  ){
    throw new Error(`${label} is invalid`);
  }
  return {
    id: member.id.trim(),
    name: member.data.name.trim()
  };
}

function memberIndex(members){
  if(!Array.isArray(members)){
    throw new Error("Tenant members must be provided");
  }
  const index = new Map();
  members.forEach((member)=>{
    const valid = assertMember(member);
    if(index.has(valid.id)){
      throw new Error("Duplicate tenant member IDs");
    }
    index.set(valid.id, valid);
  });
  return index;
}

export function allocateExpense({
  amountCents,
  method,
  selectedMembers,
  tenantMembers,
  allocatedAt = new Date().toISOString()
}){
  if(!Number.isSafeInteger(amountCents) || amountCents <= 0){
    throw new Error("Expense amount must be positive integer cents");
  }
  if(!["equal", "selected", "custom"].includes(method)){
    throw new Error("Select a supported allocation method");
  }
  if(!Array.isArray(selectedMembers) || selectedMembers.length === 0){
    throw new Error("Select at least one eligible member");
  }
  if(selectedMembers.length > MAX_ALLOCATION_MEMBERS){
    throw new Error(`Select no more than ${MAX_ALLOCATION_MEMBERS} members`);
  }

  const availableMembers = memberIndex(tenantMembers);
  const selectedIds = new Set();
  const selected = selectedMembers.map((selection)=>{
    if(!selection || typeof selection.memberId !== "string"){
      throw new Error("Selected member ID is invalid");
    }
    const memberId = selection.memberId.trim();
    if(selectedIds.has(memberId)){
      throw new Error("Duplicate member selection");
    }
    selectedIds.add(memberId);
    const member = availableMembers.get(memberId);
    if(!member){
      throw new Error("Selected member does not belong to this tenant");
    }
    return {
      ...member,
      customAmountCents: selection.amountCents
    };
  }).sort((left, right)=>left.id < right.id ? -1 : left.id > right.id ? 1 : 0);

  let shares;
  if(method === "custom"){
    shares = selected.map((member)=>{
      if(!Number.isSafeInteger(member.customAmountCents) || member.customAmountCents <= 0){
        throw new Error("Each custom allocation must be positive integer cents");
      }
      return member.customAmountCents;
    });
    const customTotal = shares.reduce((sum, value)=>sum + value, 0);
    if(!Number.isSafeInteger(customTotal) || customTotal !== amountCents){
      throw new Error("Custom allocations must exactly equal the expense amount");
    }
  }else{
    const base = Math.floor(amountCents / selected.length);
    const remainder = amountCents % selected.length;
    shares = selected.map((_, index)=>base + (index < remainder ? 1 : 0));
  }

  return selected.map((member, index)=>({
    memberId: member.id,
    memberName: member.name,
    amountCents: shares[index],
    allocationMethod: method,
    allocatedAt
  }));
}

export function getMemberFixedExpenseAllocationCents(expenses, memberId){
  if(!Array.isArray(expenses) || typeof memberId !== "string" || !memberId){
    throw new Error("Fixed expenses and member ID are required");
  }
  let memberTotal = 0;
  for(const expense of expenses){
    if(expense?.status === "void") continue;
    if(
      expense?.expenseType !== "fixed" ||
      !Number.isSafeInteger(expense.amountCents) ||
      expense.amountCents <= 0 ||
      !Array.isArray(expense.allocationSnapshot) ||
      expense.allocationSnapshot.length === 0
    ){
      return null;
    }

    let expenseTotal = 0;
    const seenMembers = new Set();
    for(const allocation of expense.allocationSnapshot){
      if(
        !allocation ||
        typeof allocation.memberId !== "string" ||
        !allocation.memberId ||
        seenMembers.has(allocation.memberId) ||
        !Number.isSafeInteger(allocation.amountCents) ||
        allocation.amountCents <= 0
      ){
        return null;
      }
      seenMembers.add(allocation.memberId);
      expenseTotal += allocation.amountCents;
      if(!Number.isSafeInteger(expenseTotal)) return null;
      if(allocation.memberId === memberId){
        memberTotal += allocation.amountCents;
      }
    }
    if(
      expenseTotal !== expense.amountCents ||
      !Number.isSafeInteger(memberTotal)
    ){
      return null;
    }
  }
  return memberTotal;
}

export function normalizeExpenseDate(date, billingMonth){
  if(
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ||
    new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date
  ){
    throw new Error("Enter a valid expense date");
  }
  const dateMonth = date.slice(0, 7);
  if(billingMonth !== dateMonth){
    throw new Error("Billing month must match the expense date month");
  }
  return { date, billingMonth };
}

export function assertFixedExpenseInput(input, tenantMembers, allocatedAt, allowedCategories = FIXED_EXPENSE_CATEGORIES){
  if(!input || typeof input !== "object"){
    throw new Error("Fixed expense details are required");
  }
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if(!title || title.length > 120){
    throw new Error("Enter an expense title up to 120 characters");
  }
  if(!Array.isArray(allowedCategories) || !allowedCategories.includes(input.category)){
    throw new Error("Select a valid fixed expense category");
  }
  const amountCents = Number.isSafeInteger(input.amountCents)
    ? input.amountCents
    : parseAmountToCents(input.amount, "Expense amount");
  if(amountCents <= 0){
    throw new Error("Expense amount must be positive");
  }
  const { date, billingMonth } = normalizeExpenseDate(
    input.date,
    input.billingMonth
  );
  if(!["mess_fund", "member_personal_money"].includes(input.paymentSource)){
    throw new Error("Select a valid payment source");
  }
  let payer = null;
  let personallyPaidCents = 0;
  if(input.paymentSource === "member_personal_money"){
    if(!input.payingMemberId){
      throw new Error("Select the member who personally paid");
    }
    payer = assertMember(
      memberIndex(tenantMembers).has(input.payingMemberId)
        ? tenantMembers.find((member)=>member.id === input.payingMemberId)
        : null,
      "Paying member"
    );
    personallyPaidCents = Number.isSafeInteger(input.personallyPaidCents)
      ? input.personallyPaidCents
      : parseAmountToCents(input.personallyPaidAmount || input.amount, "Personal payment");
    if(personallyPaidCents !== amountCents){
      throw new Error("Personal payment must equal the expense amount");
    }
  }
  const allocationSnapshot = allocateExpense({
    amountCents,
    method: input.allocationMethod,
    selectedMembers: input.selectedMembers,
    tenantMembers,
    allocatedAt
  });
  return {
    expenseType: "fixed",
    title,
    category: input.category,
    amountCents,
    amount: amountCents / 100,
    date,
    month: billingMonth,
    billingMonth,
    description: String(input.description || "").trim().slice(0, 1000),
    paymentSource: input.paymentSource,
    payingMemberId: payer?.id || null,
    payingMemberName: payer?.name || null,
    personallyPaidCents,
    fundIntegrationStatus: "unavailable",
    reimbursementStatus: input.paymentSource === "member_personal_money"
      ? "unavailable"
      : "not_applicable",
    receiptReference: String(input.receiptReference || "").trim().slice(0, 500),
    allocationMethod: input.allocationMethod,
    allocationSnapshot,
    allocationTimestamp: allocatedAt
  };
}

export function assertPersonalExpenseInput(input, tenantMembers, allowedCategories = PERSONAL_EXPENSE_CATEGORIES){
  if(!input || typeof input !== "object"){
    throw new Error("Personal expense details are required");
  }
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if(!title || title.length > 120){
    throw new Error("Enter an expense title up to 120 characters");
  }
  if(!Array.isArray(allowedCategories) || !allowedCategories.includes(input.category)){
    throw new Error("Select a valid personal expense category");
  }
  const amountCents = Number.isSafeInteger(input.amountCents)
    ? input.amountCents
    : parseAmountToCents(input.amount, "Expense amount");
  if(amountCents <= 0){
    throw new Error("Expense amount must be positive");
  }
  const { date, billingMonth } = normalizeExpenseDate(
    input.date,
    input.billingMonth
  );
  const members = memberIndex(tenantMembers);
  const responsibleMember = members.get(input.memberId);
  if(!responsibleMember){
    throw new Error("Responsible member does not belong to this tenant");
  }
  if(!["mess_fund", "member_personal_money"].includes(input.paymentSource)){
    throw new Error("Select a valid payment source");
  }

  let payer = null;
  let personallyPaidCents = 0;
  if(input.paymentSource === "member_personal_money"){
    const payerMember = members.get(input.payingMemberId);
    if(!payerMember){
      throw new Error("Paying member does not belong to this tenant");
    }
    payer = payerMember;
    personallyPaidCents = Number.isSafeInteger(input.personallyPaidCents)
      ? input.personallyPaidCents
      : parseAmountToCents(input.personallyPaidAmount || input.amount, "Personal payment");
    if(personallyPaidCents !== amountCents){
      throw new Error("Personal payment must equal the expense amount");
    }
  }

  return {
    expenseType: "personal",
    title,
    category: input.category,
    amountCents,
    amount: amountCents / 100,
    date,
    month: billingMonth,
    billingMonth,
    description: String(input.description || "").trim().slice(0, 1000),
    memberId: responsibleMember.id,
    memberName: responsibleMember.name,
    paymentSource: input.paymentSource,
    payingMemberId: payer?.id || null,
    payingMemberName: payer?.name || null,
    personallyPaidCents,
    fundIntegrationStatus: "unavailable",
    reimbursementStatus: input.paymentSource === "member_personal_money"
      ? "unavailable"
      : "not_applicable",
    receiptReference: String(input.receiptReference || "").trim().slice(0, 500)
  };
}

export function assertExpenseCanBeEdited(before, changes, allowedCategories = FIXED_EXPENSE_CATEGORIES){
  if(!before || before.expenseType !== "fixed" || before.status !== "active"){
    throw new Error("Only active fixed expenses can be edited");
  }
  const allowed = new Set([
    "title",
    "category",
    "date",
    "month",
    "billingMonth",
    "description",
    "receiptReference"
  ]);
  if(!changes || Object.keys(changes).some((key)=>!allowed.has(key))){
    throw new Error("Amount, payment and allocation history cannot be edited");
  }
  const next = { ...before, ...changes };
  if(!next.title?.trim() || !Array.isArray(allowedCategories) || !allowedCategories.includes(next.category)){
    throw new Error("Enter valid fixed expense details");
  }
  normalizeExpenseDate(next.date, next.billingMonth);
  return next;
}

export function assertVoidReason(reason){
  const normalized = typeof reason === "string" ? reason.trim() : "";
  if(normalized.length < 3 || normalized.length > 500){
    throw new Error("Enter a void reason between 3 and 500 characters");
  }
  return normalized;
}

export function isPersonalExpenseEnabled(settings){
  return settings?.enabled === true;
}

export function canManageExpenses(profile, messId){
  const expiry = profile?.subscriptionExpiresAt;
  const expiryMs = typeof expiry?.toMillis === "function" ? expiry.toMillis()
    : expiry instanceof Date ? expiry.getTime()
      : typeof expiry === "number" ? expiry : null;
  return Boolean(
    profile &&
    ["active", "Active", undefined].includes(profile.status) &&
    ["admin", "manager"].includes(profile.role) &&
    profile.messId === messId &&
    (profile.subscriptionStatus === undefined || ["active", "trial", "paid"].includes(profile.subscriptionStatus)) &&
    (expiryMs === null || expiryMs >= Date.now())
  );
}
