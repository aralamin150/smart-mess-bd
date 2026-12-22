import { auth, db } from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection,
  currentMessId,
  getCurrentMessActor,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp
} from "../../firebase/tenant-data.js";
import {
  assertExpenseCanBeEdited,
  assertFixedExpenseInput,
  assertPersonalExpenseInput,
  assertVoidReason,
  canManageExpenses,
  isPersonalExpenseEnabled,
  parseAmountToCents
} from "./expense-helpers.mjs";
import {
  addExpenseCategory, buildDefaultCategoryRegistry, deleteExpenseCategory,
  normalizeCategoryRegistry, renameExpenseCategory
} from "./expense-category-helpers.mjs";
import { normalizeCurrencySettings } from "./mess-config-helpers.mjs";

const fixedPanel = document.getElementById("fixedExpensePanel");
const fixedForm = document.getElementById("fixedExpenseForm");
const fixedMemberList = document.getElementById("fixedEligibleMembers");
const fixedTable = document.getElementById("fixedExpenseHistory");
const personalPanel = document.getElementById("personalExpensePanel");
const personalForm = document.getElementById("personalExpenseForm");
const personalTable = document.getElementById("personalExpenseHistory");
const statusBox = document.getElementById("expenseManagementStatus");
let FIXED_CATEGORIES = [
  "Food Expense", "House Rent", "Electricity", "Gas", "Water", "Internet", "Cleaning",
  "Maintenance", "Caretaker", "Common Supplies", "Other Fixed Expense"
];
let PERSONAL_CATEGORIES = [
  "Personal Food", "Medicine", "Personal Shopping", "Personal Items",
  "Personal Transport", "Other Personal Expense"
];
let categoryRegistry = buildDefaultCategoryRegistry();
let categoryRevision = 0;
let currentCurrencySettings = normalizeCurrencySettings();

let tenantMembers = [];
let fixedExpenses = [];
let personalExpenses = [];
let activeFixedEdit = null;
let activePersonalEdit = null;
let busy = false;
let managerProfile = null;
let personalExpensesEnabled = false;
const authReady = new Promise((resolve)=>{
  let unsubscribe = ()=>{};
  unsubscribe = onAuthStateChanged(auth, (user)=>{
    unsubscribe();
    resolve(user);
  });
});

function message(text, isError = false){
  if(!statusBox) return;
  statusBox.hidden = !text;
  statusBox.className = `alert ${isError ? "alert-danger" : "alert-info"}`;
  statusBox.textContent = text;
}

function localDateKey(date = new Date()){
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function makeAudit(action, recordId, before, after, reason = null){
  return {
    recordType: "expense",
    messId: currentMessId(),
    actorUid: auth.currentUser.uid,
    actorRole: managerProfile.role,
    recordId,
    action,
    before: before || null,
    after: after || null,
    reason,
    createdAt: serverTimestamp()
  };
}

function auditSummary(record){
  if(!record) return null;
  return {
    expenseType: record.expenseType,
    amountCents: record.amountCents,
    category: record.category,
    status: record.status,
    paymentSource: record.paymentSource,
    allocationMethod: record.allocationMethod || null,
    allocationSnapshot: record.allocationSnapshot || null,
    memberId: record.memberId || null
  };
}

async function requireManager(){
  const user = auth.currentUser || await authReady;
  if(!user) throw new Error("Sign in again before managing expenses.");
  const messId = currentMessId();
  const actor = await getCurrentMessActor(db, user.uid);
  if(!actor || !canManageExpenses(actor, messId)){
    throw new Error("Only an active Manager/Admin in this mess can manage expenses.");
  }
  managerProfile = actor;
  return messId;
}

function appendOptions(select, categories, selected){
  select.replaceChildren();
  categories.forEach((category)=>{
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    select.appendChild(option);
  });
  if(selected && categories.includes(selected)) select.value = selected;
}

function renderMemberCheckboxes(selectedIds = [], customAmounts = {}){
  fixedMemberList.replaceChildren();
  tenantMembers.forEach((member)=>{
    const row = document.createElement("div");
    row.className = "col-md-6 mb-2";
    const label = document.createElement("label");
    label.className = "d-flex align-items-center gap-2 border rounded p-2";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "expense-eligible-member";
    checkbox.value = member.id;
    checkbox.checked = selectedIds.includes(member.id);
    checkbox.addEventListener("change", syncSelectedMemberCount);
    const name = document.createElement("span");
    name.textContent = member.data.name || "Unnamed member";
    const amount = document.createElement("input");
    amount.type = "number";
    amount.step = "0.01";
    amount.min = "0.01";
    amount.className = "form-control form-control-sm ms-auto expense-custom-share";
    amount.placeholder = "৳";
    amount.value = customAmounts[member.id] || "";
    amount.hidden = document.getElementById("fixedAllocationMethod").value !== "custom";
    amount.disabled = !checkbox.checked;
    amount.addEventListener("input", syncSelectedMemberCount);
    label.append(checkbox, name, amount);
    row.appendChild(label);
    fixedMemberList.appendChild(row);
  });
  syncSelectedMemberCount();
}

function syncSelectedMemberCount(){
  const count = fixedMemberList.querySelectorAll(".expense-eligible-member:checked").length;
  document.getElementById("fixedSelectedMemberCount").textContent = String(count);
  fixedMemberList.querySelectorAll(".expense-custom-share").forEach((input)=>{
    const checkbox = input.closest("label").querySelector(".expense-eligible-member");
    input.disabled = !checkbox.checked || activeFixedEdit !== null;
    input.hidden =
      document.getElementById("fixedAllocationMethod").value !== "custom";
  });
}

function selectedFixedMembers(){
  return Array.from(fixedMemberList.querySelectorAll(".expense-eligible-member:checked"))
    .map((checkbox)=>{
      const amountInput = checkbox.closest("label").querySelector(".expense-custom-share");
      return {
        memberId: checkbox.value,
        amountCents: amountInput.value ? parseAmountToCents(amountInput.value, "Member allocation") : undefined
      };
    });
}

function setPaymentFields(form, prefix){
  const source = form.querySelector(`[name="${prefix}PaymentSource"]`);
  const payerBlock = form.querySelector(`[data-payer-for="${prefix}"]`);
  const personal = source.value === "member_personal_money";
  payerBlock.hidden = !personal;
  payerBlock.querySelector("select").required = personal;
}

function fillPayerOptions(select){
  select.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "Select paying member";
  select.appendChild(placeholder);
  tenantMembers.forEach((member)=>{
    const option = document.createElement("option");
    option.value = member.id;
    option.textContent = member.data.name || "Unnamed member";
    select.appendChild(option);
  });
}

function fixedFormValues(){
  const amount = document.getElementById("fixedAmount").value;
  const method = document.getElementById("fixedAllocationMethod").value;
  const amountCents = parseAmountToCents(amount, "Expense amount");
  return {
    title: document.getElementById("fixedTitle").value,
    category: document.getElementById("fixedCategory").value,
    amountCents,
    date: document.getElementById("fixedDate").value,
    billingMonth: document.getElementById("fixedBillingMonth").value,
    description: document.getElementById("fixedDescription").value,
    paymentSource: document.getElementById("fixedPaymentSource").value,
    payingMemberId: document.getElementById("fixedPayingMember").value,
    personallyPaidCents: amountCents,
    allocationMethod: method,
    selectedMembers: selectedFixedMembers(),
    receiptReference: document.getElementById("fixedReceiptReference").value
  };
}

function personalFormValues(){
  const amount = document.getElementById("personalAmount").value;
  const amountCents = parseAmountToCents(amount, "Expense amount");
  return {
    title: document.getElementById("personalTitle").value,
    category: document.getElementById("personalCategory").value,
    amountCents,
    date: document.getElementById("personalDate").value,
    billingMonth: document.getElementById("personalBillingMonth").value,
    description: document.getElementById("personalDescription").value,
    memberId: document.getElementById("personalMember").value,
    paymentSource: document.getElementById("personalPaymentSource").value,
    payingMemberId: document.getElementById("personalPayingMember").value,
    personallyPaidCents: amountCents,
    receiptReference: document.getElementById("personalReceiptReference").value
  };
}

function disableFinancialFields(disabled){
  [
    "fixedAmount", "fixedPaymentSource", "fixedPayingMember",
    "fixedAllocationMethod", "fixedEligibleMembers"
  ].forEach((id)=>{
    const element = document.getElementById(id);
    if(element) element.disabled = disabled;
  });
  fixedForm.querySelectorAll(".expense-eligible-member").forEach((input)=>{
    input.disabled = disabled || input.dataset.fixedEdit !== "true" && activeFixedEdit !== null;
  });
}

function resetFixedForm(){
  activeFixedEdit = null;
  fixedForm.reset();
  document.getElementById("fixedDate").value = localDateKey();
  document.getElementById("fixedBillingMonth").value = localDateKey().slice(0, 7);
  document.getElementById("fixedPaymentSource").value = "mess_fund";
  document.getElementById("fixedAllocationMethod").value = "equal";
  appendOptions(document.getElementById("fixedCategory"), FIXED_CATEGORIES);
  renderMemberCheckboxes();
  disableFinancialFields(false);
  document.getElementById("fixedSubmitButton").textContent = "Save Fixed Expense";
}

function resetPersonalForm(){
  activePersonalEdit = null;
  personalForm.reset();
  [
    "personalAmount", "personalMember", "personalPaymentSource", "personalPayingMember"
  ].forEach((id)=>{ document.getElementById(id).disabled = false; });
  document.getElementById("personalDate").value = localDateKey();
  document.getElementById("personalBillingMonth").value = localDateKey().slice(0, 7);
  document.getElementById("personalPaymentSource").value = "mess_fund";
  appendOptions(document.getElementById("personalCategory"), PERSONAL_CATEGORIES);
  document.getElementById("personalSubmitButton").textContent = "Save Personal Expense";
}

function addCell(row, value){
  const cell = document.createElement("td");
  cell.textContent = String(value ?? "—");
  row.appendChild(cell);
  return cell;
}

function money(cents,symbol = currentCurrencySettings.currency){
  if(!Number.isSafeInteger(cents)) return "Unavailable";
  return `${(cents / 100).toFixed(2)} ${symbol || "৳"}`;
}

function makeActionButton(text, className, handler){
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = text;
  button.addEventListener("click", handler);
  return button;
}

function canChangeExpense(type, expense){
  return expense.status === "active" && (
    type === "fixed"
      ? expense.fundPaymentStatus !== "paid" && !expense.fundTransactionId
      : !["pending", "settled"].includes(expense.reimbursementStatus)
  );
}

function renderFixedHistory(){
  fixedTable.replaceChildren();
  if(!fixedExpenses.length){
    const row = document.createElement("tr");
    const cell = addCell(row, "No fixed expenses found.");
    cell.colSpan = 9;
    fixedTable.appendChild(row);
    return;
  }
  fixedExpenses.forEach((expense)=>{
    const row = document.createElement("tr");
    addCell(row, expense.date);
    addCell(row, expense.billingMonth);
    addCell(row, expense.title);
    addCell(row, expense.category);
    addCell(row, money(expense.amountCents));
    addCell(row, expense.paymentSource === "mess_fund"
      ? (expense.fundPaymentStatus === "paid" ? "Paid from Mess Fund" : "Awaiting Fund payment")
      : `Personal money (${expense.payingMemberName || "—"})`);
    const allocationCell = addCell(row, "");
    allocationCell.textContent = (expense.allocationSnapshot || [])
      .map((item)=>`${item.memberName}: ${money(item.amountCents)}`)
      .join("; ") || "Legacy / unallocated";
    addCell(row, expense.status === "void" ? `Voided: ${expense.voidReason || "—"}` : "Active");
    const actions = document.createElement("td");
    if(canChangeExpense("fixed", expense)){
      actions.append(
        makeActionButton("Edit", "btn btn-sm btn-primary me-1", ()=>editFixedExpense(expense)),
        makeActionButton("Void", "btn btn-sm btn-danger", ()=>voidExpense("fixed", expense))
      );
    }
    row.appendChild(actions);
    fixedTable.appendChild(row);
  });
}

function renderPersonalHistory(){
  personalTable.replaceChildren();
  if(!personalExpenses.length){
    const row = document.createElement("tr");
    const cell = addCell(row, "No personal expenses found.");
    cell.colSpan = 9;
    personalTable.appendChild(row);
    return;
  }
  personalExpenses.forEach((expense)=>{
    const row = document.createElement("tr");
    addCell(row, expense.date);
    addCell(row, expense.billingMonth);
    addCell(row, expense.memberName);
    addCell(row, expense.title);
    addCell(row, expense.category);
    addCell(row, money(expense.amountCents,expense.currencySymbol || "৳"));
    const reimbursement = {
      pending:"Reimbursement pending",
      settled:"Reimbursed"
    }[expense.reimbursementStatus] || "Personal money";
    addCell(row, expense.paymentSource === "mess_fund"
      ? "Mess Fund · no linked payment"
      : `${reimbursement} (${expense.payingMemberName || "—"})`);
    addCell(row, expense.status === "void" ? `Voided: ${expense.voidReason || "—"}` : "Active");
    const actions = document.createElement("td");
    if(canChangeExpense("personal", expense) && personalExpensesEnabled){
      actions.append(
        makeActionButton("Edit", "btn btn-sm btn-primary me-1", ()=>editPersonalExpense(expense)),
        makeActionButton("Void", "btn btn-sm btn-danger", ()=>voidExpense("personal", expense))
      );
    }
    row.appendChild(actions);
    personalTable.appendChild(row);
  });
}

function appendPersonalMemberOptions(){
  ["personalMember", "personalPayingMember"].forEach((id)=>fillPayerOptions(
    document.getElementById(id)
  ));
}

function selectHistoricalCategory(selectId,category){
  const select = document.getElementById(selectId);
  if(!Array.from(select.options).some((option)=>option.value === category)){
    select.add(new Option(`${category} (historical)`,category));
  }
  select.value = category;
}

function editFixedExpense(expense){
  if(busy) return;
  activeFixedEdit = expense;
  document.getElementById("fixedTitle").value = expense.title || "";
  selectHistoricalCategory("fixedCategory",expense.category || FIXED_CATEGORIES[0]);
  document.getElementById("fixedAmount").value = (expense.amountCents / 100).toFixed(2);
  document.getElementById("fixedDate").value = expense.date;
  document.getElementById("fixedBillingMonth").value = expense.billingMonth;
  document.getElementById("fixedDescription").value = expense.description || "";
  document.getElementById("fixedPaymentSource").value = expense.paymentSource;
  document.getElementById("fixedPayingMember").value = expense.payingMemberId || "";
  document.getElementById("fixedReceiptReference").value = expense.receiptReference || "";
  document.getElementById("fixedAllocationMethod").value = expense.allocationMethod;
  renderMemberCheckboxes(
    (expense.allocationSnapshot || []).map((item)=>item.memberId),
    Object.fromEntries((expense.allocationSnapshot || []).map((item)=>[
      item.memberId,
      (item.amountCents / 100).toFixed(2)
    ]))
  );
  disableFinancialFields(true);
  document.getElementById("fixedSubmitButton").textContent = "Save Expense Details";
  fixedPanel.scrollIntoView({ behavior:"smooth", block:"start" });
}

function editPersonalExpense(expense){
  if(busy) return;
  activePersonalEdit = expense;
  document.getElementById("personalTitle").value = expense.title || "";
  selectHistoricalCategory("personalCategory",expense.category);
  document.getElementById("personalAmount").value = (expense.amountCents / 100).toFixed(2);
  document.getElementById("personalDate").value = expense.date;
  document.getElementById("personalBillingMonth").value = expense.billingMonth;
  document.getElementById("personalDescription").value = expense.description || "";
  document.getElementById("personalMember").value = expense.memberId;
  document.getElementById("personalPaymentSource").value = expense.paymentSource;
  document.getElementById("personalPayingMember").value = expense.payingMemberId || "";
  document.getElementById("personalReceiptReference").value = expense.receiptReference || "";
  [
    "personalAmount", "personalMember", "personalPaymentSource", "personalPayingMember"
  ].forEach((id)=>{ document.getElementById(id).disabled = true; });
  document.getElementById("personalSubmitButton").textContent = "Save Expense Details";
  personalPanel.scrollIntoView({ behavior:"smooth", block:"start" });
}

function assertCurrencyPeriodWritable(){
  if(!currentCurrencySettings.activeCurrencyPeriodId &&
    (currentCurrencySettings.lastClosedCurrencyPeriodId || currentCurrencySettings.currencyVersion > 1)){
    throw new Error("The Currency Period is closed. Open a new period before recording or changing expenses.");
  }
}

async function writeExpense({ type, expense, action, changes, reason }){
  assertCurrencyPeriodWritable();
  const id = expense.id;
  const collectionName = type === "fixed" ? "expenses" : "personalExpenses";
  const recordRef = doc(db, collectionName, id);
  const auditId = crypto.randomUUID();
  const auditRef = doc(db, "membershipAudit", auditId);
  await runTransaction(db, async(transaction)=>{
    const liveSnapshot = await transaction.get(recordRef);
    if(!liveSnapshot.exists()){
      throw new Error("Expense record no longer exists.");
    }
    const before = liveSnapshot.data();
    if(!canChangeExpense(type, before) || before.lastAuditId !== expense.lastAuditId){
      throw new Error("The expense changed or its payment status prevents this action. Reload the history.");
    }
    let update;
    if(action === "void"){
      update = {
        status: "void",
        voidReason: reason,
        updatedAt: serverTimestamp(),
        lastAuditId: auditId
      };
    }else{
      update = {
        ...changes,
        updatedAt: serverTimestamp(),
        lastAuditId: auditId
      };
    }
    transaction.update(recordRef, update);
    transaction.set(auditRef, makeAudit(
      action === "void" ? `${type}_voided` : `${type}_updated`,
      id,
      auditSummary(before),
      auditSummary({ ...before, ...update }),
      reason || null
    ));
  });
}

async function voidExpense(type, expense){
  if(busy) return;
  const reason = prompt("Enter the reason for voiding this expense:");
  if(reason === null) return;
  busy = true;
  try{
    const validatedReason = assertVoidReason(reason);
    await requireManager();
    await writeExpense({ type, expense, action: "void", reason: validatedReason });
    message("Expense voided. The historical record and allocations were preserved.");
    await loadAllExpenses();
  }catch(error){
    console.error("Expense void failed:", error);
    message(error.message || "Unable to void expense.", true);
  }finally{
    busy = false;
  }
}

async function loadMembers(){
  const snapshot = await getDocs(collection(db, "members"));
  tenantMembers = snapshot.docs.map((memberDoc)=>({
    id: memberDoc.id,
    data: memberDoc.data()
  }));
  tenantMembers.sort((left, right)=>
    String(left.data.name || "").localeCompare(String(right.data.name || ""))
  );
  renderMemberCheckboxes();
  appendPersonalMemberOptions();
}

async function loadAllExpenses(){
  await requireManager();
  const [fixedSnapshot, personalSettingsSnapshot] = await Promise.all([
    getDocs(collection(db, "expenses")),
    getDoc(doc(db, "moduleSettings", "personalExpense"))
  ]);
  fixedExpenses = fixedSnapshot.docs
    .map((expenseDoc)=>({ id:expenseDoc.id, ...expenseDoc.data() }))
    .filter((expense)=>expense.expenseType === "fixed")
    .sort((left, right)=>String(right.date).localeCompare(String(left.date)));
  renderFixedHistory();

  personalExpensesEnabled = isPersonalExpenseEnabled(
    personalSettingsSnapshot.exists() ? personalSettingsSnapshot.data() : null
  );
  personalPanel.hidden = false;
  personalForm.hidden = !personalExpensesEnabled;
  document.getElementById("personalExpenseDisabledNotice").hidden = personalExpensesEnabled;
  const personalSnapshot = await getDocs(collection(db, "personalExpenses"));
  personalExpenses = personalSnapshot.docs
    .map((expenseDoc)=>({ id:expenseDoc.id, ...expenseDoc.data() }))
    .sort((left, right)=>String(right.date).localeCompare(String(left.date)));
  renderPersonalHistory();
}

async function saveFixedExpense(event){
  event.preventDefault();
  if(busy) return;
  busy = true;
  const button = document.getElementById("fixedSubmitButton");
  button.disabled = true;
  try{
    const messId = await requireManager();
    assertCurrencyPeriodWritable();
    if(activeFixedEdit){
      const existing = activeFixedEdit;
      const changes = {
        title: document.getElementById("fixedTitle").value.trim(),
        category: document.getElementById("fixedCategory").value,
        date: document.getElementById("fixedDate").value,
        billingMonth: document.getElementById("fixedBillingMonth").value,
        month: document.getElementById("fixedBillingMonth").value,
        description: document.getElementById("fixedDescription").value.trim(),
        receiptReference: document.getElementById("fixedReceiptReference").value.trim()
      };
      assertExpenseCanBeEdited(existing, changes, [
        ...FIXED_CATEGORIES,
        ...categoryRegistry.filter((item)=>item.type === "fixed").flatMap((item)=>item.aliases)
      ]);
      await writeExpense({
        type: "fixed",
        expense: existing,
        action: "edit",
        changes
      });
    }else{
      const input = fixedFormValues();
      const allocationTime = new Date().toISOString();
      const validated = assertFixedExpenseInput(input, tenantMembers, allocationTime, FIXED_CATEGORIES);
      const expenseId = crypto.randomUUID();
      const auditId = crypto.randomUUID();
      const expenseRef = doc(db, "expenses", expenseId);
      const auditRef = doc(db, "membershipAudit", auditId);
      await runTransaction(db, async(transaction)=>{
        // Firestore Rules validate every allocation member against this
        // tenant through the paired immutable audit record.
        const finalRecord = validated;
        const recordToSave = {
          ...finalRecord,
          currencyCode:currentCurrencySettings.currencyCode,
          currencySymbol:currentCurrencySettings.currency,
          currencyVersion:currentCurrencySettings.currencyVersion,
          ...(currentCurrencySettings.activeCurrencyPeriodId
            ? {currencyPeriodId:currentCurrencySettings.activeCurrencyPeriodId} : {}),
          createdBy: auth.currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          status: "active",
          voidReason: null,
          lastAuditId: auditId,
          messId
        };
        transaction.set(expenseRef, recordToSave);
        transaction.set(auditRef, makeAudit(
          "fixed_created",
          expenseId,
          null,
          auditSummary(recordToSave)
        ));
      });
    }
    resetFixedForm();
    message("Fixed expense saved.");
    await loadAllExpenses();
  }catch(error){
    console.error("Fixed expense save failed:", error);
    message(error.message || "Unable to save fixed expense.", true);
  }finally{
    busy = false;
    button.disabled = false;
  }
}

async function savePersonalExpense(event){
  event.preventDefault();
  if(busy) return;
  busy = true;
  const button = document.getElementById("personalSubmitButton");
  button.disabled = true;
  try{
    const messId = await requireManager();
    const settingsSnapshot = await getDoc(doc(db, "moduleSettings", "personalExpense"));
    if(!settingsSnapshot.exists() || !isPersonalExpenseEnabled(settingsSnapshot.data())){
      throw new Error("Personal Expense is disabled by the Mess Manager.");
    }

    if(activePersonalEdit){
      const existing = activePersonalEdit;
      const changes = {
        title: document.getElementById("personalTitle").value.trim(),
        category: document.getElementById("personalCategory").value,
        date: document.getElementById("personalDate").value,
        billingMonth: document.getElementById("personalBillingMonth").value,
        month: document.getElementById("personalBillingMonth").value,
        description: document.getElementById("personalDescription").value.trim(),
        receiptReference: document.getElementById("personalReceiptReference").value.trim()
      };
      await writeExpense({
        type: "personal",
        expense: existing,
        action: "edit",
        changes
      });
    }else{
      const input = personalFormValues();
      const validated = assertPersonalExpenseInput(input, tenantMembers, PERSONAL_CATEGORIES);
      const memberRef = doc(db, "members", validated.memberId);
      const personalId = crypto.randomUUID();
      const auditId = crypto.randomUUID();
      const personalRef = doc(db, "personalExpenses", personalId);
      const auditRef = doc(db, "membershipAudit", auditId);
      await runTransaction(db, async(transaction)=>{
          const payerRef = input.payingMemberId && input.payingMemberId !== validated.memberId
            ? doc(db, "members", input.payingMemberId)
            : null;
          const [responsibleMember, payingMember] = await Promise.all([
            transaction.get(memberRef),
            ...(payerRef ? [transaction.get(payerRef)] : [])
          ]);
          if(!responsibleMember.exists()){
            throw new Error("The responsible member was removed. Refresh and try again.");
          }
          if(payerRef && !payingMember.exists()){
            throw new Error("The paying member was removed. Refresh and try again.");
          }
          const currentMembers = [
            {
              id: validated.memberId,
              data: responsibleMember.data()
            },
            ...(payerRef ? [{
              id: input.payingMemberId,
              data: payingMember.data()
            }] : [])
          ];
          const finalRecord = assertPersonalExpenseInput(input, currentMembers, PERSONAL_CATEGORIES);
        const recordToSave = {
          ...finalRecord,
          currencyCode:currentCurrencySettings.currencyCode,
          currencySymbol:currentCurrencySettings.currency,
          currencyVersion:currentCurrencySettings.currencyVersion,
          ...(currentCurrencySettings.activeCurrencyPeriodId
            ? {currencyPeriodId:currentCurrencySettings.activeCurrencyPeriodId} : {}),
          createdBy: auth.currentUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          status: "active",
          voidReason: null,
          lastAuditId: auditId,
          messId
        };
        transaction.set(personalRef, recordToSave);
        transaction.set(auditRef, makeAudit(
          "personal_created",
          personalId,
          null,
          auditSummary(recordToSave)
        ));
      });
    }
    resetPersonalForm();
    message("Personal expense saved.");
    await loadAllExpenses();
  }catch(error){
    console.error("Personal expense save failed:", error);
    message(error.message || "Unable to save personal expense.", true);
  }finally{
    busy = false;
    button.disabled = false;
  }
}

function bindDateMonth(dateId, monthId){
  document.getElementById(dateId).addEventListener("change", (event)=>{
    document.getElementById(monthId).value = event.target.value.slice(0, 7);
  });
}

async function loadCategoryRegistry(){
  const snapshot = await getDoc(doc(db, "settings", "expense_categories"));
  categoryRegistry = snapshot.exists()
    ? normalizeCategoryRegistry({categories:snapshot.data().categories || []})
    : buildDefaultCategoryRegistry();
  categoryRevision = snapshot.exists() && Number.isSafeInteger(snapshot.data().revision)
    ? snapshot.data().revision : 0;
  FIXED_CATEGORIES = categoryRegistry.filter((item)=>item.active && item.type === "fixed").map((item)=>item.name);
  PERSONAL_CATEGORIES = categoryRegistry.filter((item)=>item.active && item.type === "personal").map((item)=>item.name);
  renderCategoryManagement();
}

function renderCategoryManagement(){
  const panel = document.getElementById("expenseCategoryPanel");
  const list = document.getElementById("expenseCategoryList");
  const history = document.getElementById("expenseCategoryHistory");
  if(!panel || !list || !history) return;
  panel.hidden = false;
  list.replaceChildren();
  const events = [];
  categoryRegistry.forEach((category)=>{
    const row = document.createElement("div");
    row.className = "list-group-item d-flex flex-wrap align-items-center gap-2";
    const name = document.createElement("strong");
    name.className = "me-auto";
    name.textContent = category.name + (category.type === "fixed" ? " · Mess" : " · Personal");
    if(!category.active){
      const archived = document.createElement("span");
      archived.className = "badge text-bg-secondary";
      archived.textContent = "Deleted · history retained";
      row.append(name,archived);
      list.appendChild(row);
      category.history.forEach((entry)=>events.push({category:category.name,...entry}));
      return;
    }
    const rename = document.createElement("input");
    rename.className = "form-control form-control-sm";
    rename.style.maxWidth = "220px";
    rename.maxLength = 60;
    rename.value = category.name;
    const save = makeActionButton("Rename", "btn btn-sm btn-outline-primary", async()=>{
      try{
        const next = renameExpenseCategory(categoryRegistry,category.id,rename.value,{
          actorUid:auth.currentUser.uid,at:new Date().toISOString()
        });
        if(next === categoryRegistry) return;
        await persistCategoryRegistry(next,"expense_category_renamed",category.id,
          {name:category.name},{name:rename.value.trim()});
        await loadCategoryRegistry();
        resetFixedForm(); resetPersonalForm();
        message("Category renamed. Historical entries and previous names are preserved.");
      }catch(error){ message(error.message,true); }
    });
    row.append(name,rename,save);
    if(!category.isDefault){
      row.append(makeActionButton("Delete", "btn btn-sm btn-outline-danger", async()=>{
        try{
          const [fixed,personal] = await Promise.all([
            getDocs(collection(db,"expenses")),getDocs(collection(db,"personalExpenses"))
          ]);
          const names = new Set([category.name,...category.aliases].map((item)=>item.toLocaleLowerCase()));
          const usageCount = [
            ...fixed.docs.map((item)=>item.data()).filter((item)=>item.expenseType === "fixed"),
            ...personal.docs.map((item)=>item.data())
          ].filter((item)=>names.has(String(item.category || "").toLocaleLowerCase())).length;
          const next = deleteExpenseCategory(categoryRegistry,category.id,{
            usageCount,actorUid:auth.currentUser.uid,at:new Date().toISOString()
          });
          await persistCategoryRegistry(next,"expense_category_archived",category.id,
            {name:category.name},{deleted:true});
          await loadCategoryRegistry();
          resetFixedForm(); resetPersonalForm();
          message("Unused category deleted.");
        }catch(error){ message(error.message,true); }
      }));
    }else{
      const protectedLabel = document.createElement("span");
      protectedLabel.className = "badge text-bg-secondary";
      protectedLabel.textContent = "Default";
      row.appendChild(protectedLabel);
    }
    list.appendChild(row);
    category.history.forEach((entry)=>events.push({category:category.name,...entry}));
  });
  events.sort((a,b)=>String(b.at || "").localeCompare(String(a.at || "")));
  history.textContent = events.length
    ? events.map((item)=>`${item.action}: ${item.oldName ? item.oldName+" → "+item.newName : item.name || item.category} · ${item.actorUid || "system"} · ${item.at || ""}`).join(" | ")
    : "No category changes yet.";
}

async function persistCategoryRegistry(nextCategories,action,recordId,before,after){
  const registryRef = doc(db,"settings","expense_categories");
  const auditId = crypto.randomUUID();
  const auditRef = doc(db,"membershipAudit",auditId);
  await runTransaction(db,async(transaction)=>{
    const snapshot = await transaction.get(registryRef);
    const currentRevision = snapshot.exists() && Number.isSafeInteger(snapshot.data().revision)
      ? snapshot.data().revision : 0;
    if(currentRevision !== categoryRevision){
      throw new Error("Category settings changed elsewhere. Reload and try again.");
    }
    transaction.set(registryRef,{
      categories:nextCategories,
      fixedCategoryNames:nextCategories.filter((item)=>item.type === "fixed" && item.active)
        .flatMap((item)=>[item.name,...item.aliases]),
      personalCategoryNames:nextCategories.filter((item)=>item.type === "personal" && item.active)
        .flatMap((item)=>[item.name,...item.aliases]),
      revision:currentRevision+1,
      updatedBy:auth.currentUser.uid,
      updatedAt:serverTimestamp()
    });
    transaction.set(auditRef,makeAudit(action,recordId,before,after));
  });
  categoryRegistry = nextCategories;
  categoryRevision += 1;
}

document.getElementById("expenseCategoryForm")?.addEventListener("submit",async(event)=>{
  event.preventDefault();
  try{
    await requireManager();
    const id = crypto.randomUUID();
    const name = document.getElementById("newCategoryName").value;
    const type = document.getElementById("newCategoryType").value;
    const next = addExpenseCategory(categoryRegistry,{
      id,type,name,actorUid:auth.currentUser.uid,at:new Date().toISOString()
    });
    await persistCategoryRegistry(next,"expense_category_created",id,null,{name:name.trim(),type});
    document.getElementById("expenseCategoryForm").reset();
    await loadCategoryRegistry();
    resetFixedForm(); resetPersonalForm();
    message("New expense category added.");
  }catch(error){ message(error.message,true); }
});

async function init(){
  if(!fixedPanel || !fixedForm || !personalForm) return;
  try{
    await requireManager();
    const currencySnapshot = await getDoc(doc(db,"settings","mess_settings"));
    currentCurrencySettings = normalizeCurrencySettings(
      currencySnapshot.exists() ? currencySnapshot.data() : {}
    );
    fixedPanel.hidden = false;
    await loadCategoryRegistry();
    await loadMembers();
    appendOptions(document.getElementById("fixedCategory"), FIXED_CATEGORIES);
    appendOptions(document.getElementById("personalCategory"), PERSONAL_CATEGORIES);
    resetFixedForm();
    resetPersonalForm();
    fillPayerOptions(document.getElementById("fixedPayingMember"));
    document.getElementById("fixedDate").value = localDateKey();
    document.getElementById("fixedBillingMonth").value = localDateKey().slice(0, 7);
    document.getElementById("personalDate").value = localDateKey();
    document.getElementById("personalBillingMonth").value = localDateKey().slice(0, 7);
    setPaymentFields(fixedForm, "fixed");
    setPaymentFields(personalForm, "personal");
    bindDateMonth("fixedDate", "fixedBillingMonth");
    bindDateMonth("personalDate", "personalBillingMonth");
    fixedForm.addEventListener("submit", saveFixedExpense);
    personalForm.addEventListener("submit", savePersonalExpense);
    document.getElementById("fixedAllocationMethod").addEventListener("change", syncSelectedMemberCount);
    document.getElementById("fixedPaymentSource").addEventListener("change", ()=>setPaymentFields(fixedForm, "fixed"));
    document.getElementById("personalPaymentSource").addEventListener("change", ()=>setPaymentFields(personalForm, "personal"));
    document.getElementById("cancelFixedEdit").addEventListener("click", resetFixedForm);
    document.getElementById("cancelPersonalEdit").addEventListener("click", resetPersonalForm);
    await loadAllExpenses();
  }catch(error){
    console.error("Expense management initialization failed:", error);
    fixedPanel.hidden = true;
    personalPanel.hidden = true;
    message(error.message || "Unable to load expense management.", true);
  }
}

init();
