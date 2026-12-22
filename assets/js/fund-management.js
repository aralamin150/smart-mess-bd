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
  assertFundOutflowAvailable,
  assertExpenseEligibleForFundPayment,
  assertReimbursementPending,
  buildFundTransaction,
  calculateReconciliation,
  canManageFund,
  formatFundMoney,
  makeFundTransactionId,
  normalizeFundReference,
  parseFundAmountToCents,
  summarizeFundLedger
} from "./fund-helpers.mjs";
import { runTenantTransaction } from "./tenant-transaction.mjs";

const panel = document.getElementById("fundManagementPanel");
const statusBox = document.getElementById("fundStatus");
const openingForm = document.getElementById("fundOpeningForm");
const incomeForm = document.getElementById("fundIncomeForm");
const reconciliationForm = document.getElementById("fundReconciliationForm");
const fixedTable = document.getElementById("fixedFundPayments");
const marketTable = document.getElementById("marketFundPayments");
const personalTable = document.getElementById("personalFundReimbursements");
const historyTable = document.getElementById("fundTransactionHistory");
const reconciliationTable = document.getElementById("fundReconciliationHistory");
let manager = null;
let messId = null;
let transactions = [];
let ledgerTransactions = [];
let reconciliations = [];
let busy = false;

const authReady = new Promise((resolve)=>{
  let unsubscribe = ()=>{};
  unsubscribe = onAuthStateChanged(auth, (user)=>{
    unsubscribe();
    resolve(user);
  });
});

function showStatus(text, isError = false){
  statusBox.hidden = !text;
  statusBox.className = `alert ${isError ? "alert-danger" : "alert-info"}`;
  statusBox.textContent = text;
}

function today(){
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function newId(){
  if(!globalThis.crypto?.randomUUID){
    throw new Error("Secure random IDs are unavailable in this browser.");
  }
  return crypto.randomUUID();
}

function auditData(action, recordId, before, after, reason = null){
  return {
    recordType: "fund",
    messId,
    actorUid: auth.currentUser.uid,
    actorRole: manager.role,
    recordId,
    action,
    before: before || null,
    after: after || null,
    reason,
    createdAt: serverTimestamp()
  };
}

function expenseAuditData(action, expenseId, before, after, reason){
  return {
    recordType: "expense",
    messId,
    actorUid: auth.currentUser.uid,
    actorRole: manager.role,
    recordId: expenseId,
    action,
    before,
    after,
    reason: reason || null,
    createdAt: serverTimestamp()
  };
}

function expenseAuditSnapshot(expense){
  return {
    expenseType: expense.expenseType || "bazaar",
    amountCents: expense.amountCents || null,
    amount: expense.amount || null,
    status: expense.status || "active",
    paymentSource: expense.paymentSource || null,
    fundPaymentStatus: expense.fundPaymentStatus || "unpaid",
    fundTransactionId: expense.fundTransactionId || null,
    reimbursementStatus: expense.reimbursementStatus || null,
    reimbursementTransactionId: expense.reimbursementTransactionId || null
  };
}

let activeCurrencyContext = { currencyPeriodId:null, currencyCode:"BDT", currencySymbol:"৳", currencyVersion:1, isOpen:true };

function createTxRecord(options){
  if(!activeCurrencyContext.isOpen){
    throw new Error("The Currency Period is closed. Open a new period before recording Fund transactions.");
  }
  return buildFundTransaction({
    ...activeCurrencyContext,
    ...options,
    messId,
    createdBy: auth.currentUser.uid,
    createdByName: manager.username || manager.name || auth.currentUser.email || auth.currentUser.uid,
    createdAt: serverTimestamp()
  });
}

function transactWithLedger(prepare){
  return runTenantTransaction({
    db,
    user:auth.currentUser,
    messId,
    timestamp:serverTimestamp(),
    operation:"Fund"
  }, prepare);
}

function appendRow(table, values){
  const row = document.createElement("tr");
  values.forEach((value)=>{
    const cell = document.createElement("td");
    cell.textContent = String(value ?? "—");
    row.appendChild(cell);
  });
  table.appendChild(row);
  return row;
}

function appendEmpty(table, message, columns){
  const row = document.createElement("tr");
  const cell = document.createElement("td");
  cell.colSpan = columns;
  cell.className = "text-center text-muted";
  cell.textContent = message;
  row.appendChild(cell);
  table.appendChild(row);
}

function addButton(row, text, callback){
  const cell = document.createElement("td");
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn-sm btn-success";
  button.textContent = text;
  button.addEventListener("click", callback);
  cell.appendChild(button);
  row.appendChild(cell);
}

function txReferenceId(transaction){
  return transaction.relatedRecordId || transaction.reference || transaction.transactionId;
}

function renderHistory(){
  historyTable.replaceChildren();
  const from = document.getElementById("fundFilterFrom").value;
  const to = document.getElementById("fundFilterTo").value;
  const type = document.getElementById("fundFilterType").value;
  const direction = document.getElementById("fundFilterDirection").value;
  const memberName = document.getElementById("fundFilterMember").value;
  const search = document.getElementById("fundFilterReference").value.trim().toLowerCase();
  const filtered = transactions.filter((item)=>{
    if(from && item.date < from) return false;
    if(to && item.date > to) return false;
    if(type && item.type !== type) return false;
    if(direction && item.direction !== direction) return false;
    if(memberName && item.memberName !== memberName) return false;
    const searchable = [
      item.reference, item.memberName, item.description,
      item.relatedRecordId, item.createdByName, item.createdBy
    ].join(" ").toLowerCase();
    return !search || searchable.includes(search);
  }).sort((left, right)=>
    String(right.date).localeCompare(String(left.date)) ||
    String(right.transactionId).localeCompare(String(left.transactionId))
  );
  if(!filtered.length){
    appendEmpty(historyTable, "No Fund transactions match these filters.", 9);
    return;
  }
  filtered.forEach((item)=>{
    appendRow(historyTable, [
      item.date,
      item.reference,
      item.type,
      item.memberName || item.source || "—",
      item.description,
      item.direction === "inflow" ? formatFundMoney(item.amountCents,item.currencySymbol || "৳") : "—",
      item.direction === "outflow" ? formatFundMoney(item.amountCents,item.currencySymbol || "৳") : "—",
      item.relatedRecordId || "—",
      item.createdByName || item.createdBy
    ]);
  });
}

function renderReconciliationHistory(){
  reconciliationTable.replaceChildren();
  const sorted = reconciliations.slice().sort((left, right)=>
    String(right.date).localeCompare(String(left.date)) ||
    String(right.reconciliationId).localeCompare(String(left.reconciliationId))
  );
  if(!sorted.length){
    appendEmpty(reconciliationTable, "No Fund reconciliations have been recorded.", 8);
    return;
  }
  sorted.forEach((item)=>{
    appendRow(reconciliationTable, [
      item.date,
      item.reference,
      formatFundMoney(item.ledgerBalanceCents,item.currencySymbol || "৳"),
      formatFundMoney(item.physicalBalanceCents,item.currencySymbol || "৳"),
      item.differenceCents === 0
        ? formatFundMoney(0,activeCurrencyContext.currencySymbol)
        : `${item.differenceCents > 0 ? "+" : "−"}${formatFundMoney(Math.abs(item.differenceCents),item.currencySymbol || "৳")}`,
      item.note,
      item.createdByName || item.createdBy,
      item.adjustmentTransactionId || "Not adjusted"
    ]);
  });
}

function renderTransactions(summary){
  document.getElementById("fundOpeningBalance").textContent =
    summary.openingBalanceCents === null
      ? "Unverified"
      : formatFundMoney(summary.openingBalanceCents,activeCurrencyContext.currencySymbol);
  document.getElementById("fundInflows").textContent =
    summary.verified ? formatFundMoney(summary.inflowsCents,activeCurrencyContext.currencySymbol) : "Unavailable";
  document.getElementById("fundOutflows").textContent =
    summary.verified ? formatFundMoney(summary.outflowsCents,activeCurrencyContext.currencySymbol) : "Unavailable";
  document.getElementById("fundBalance").textContent =
    summary.verified
      ? formatFundMoney(summary.balanceCents,activeCurrencyContext.currencySymbol)
      : "Unavailable — Opening Balance Required";
  const latestTransaction = ledgerTransactions.slice().sort((left, right)=>
    String(right.date).localeCompare(String(left.date)) ||
    String(right.transactionId).localeCompare(String(left.transactionId))
  )[0];
  document.getElementById("fundLastTransaction").textContent =
    latestTransaction ? latestTransaction.date : "—";
  const cashBalance = document.getElementById("cashBalance");
  if(cashBalance){
    cashBalance.textContent = summary.verified
      ? formatFundMoney(summary.balanceCents,activeCurrencyContext.currencySymbol)
      : "Unavailable";
  }
  openingForm.hidden = ledgerTransactions.some((item)=>item.type === "opening_balance");
  openingForm.querySelector("button[type=submit]").disabled = !activeCurrencyContext.isOpen;

  const latestReconciliation = reconciliations
    .filter(item => activeCurrencyContext.currencyPeriodId
      ? item.currencyPeriodId === activeCurrencyContext.currencyPeriodId
      : !item.currencyPeriodId)
    .slice()
    .sort((left, right)=>String(right.date).localeCompare(String(left.date)))[0];
  document.getElementById("fundReconciliationStatus").textContent =
    !latestReconciliation
      ? "No Fund reconciliation has been recorded."
      : latestReconciliation.differenceCents === 0
        ? `Last reconciliation matched on ${latestReconciliation.date} by ${latestReconciliation.createdByName || latestReconciliation.createdBy}. ${latestReconciliation.note}`
        : `Last reconciliation on ${latestReconciliation.date} by ${latestReconciliation.createdByName || latestReconciliation.createdBy} differed by ${formatFundMoney(Math.abs(latestReconciliation.differenceCents),latestReconciliation.currencySymbol || activeCurrencyContext.currencySymbol)}; ${latestReconciliation.adjustmentTransactionId ? `adjustment ${latestReconciliation.adjustmentTransactionId}` : "no adjustment was recorded"}. ${latestReconciliation.note}`;
  showStatus(!activeCurrencyContext.isOpen
    ? `Currency Period closed — read-only balance: ${summary.verified ? formatFundMoney(summary.balanceCents,activeCurrencyContext.currencySymbol) : "Unavailable"}.`
    : summary.verified
      ? `Verified Fund balance: ${formatFundMoney(summary.balanceCents,activeCurrencyContext.currencySymbol)}`
    : summary.reason === "opening_balance_required"
      ? "Opening Balance: Unverified. Fund Balance: Unavailable — Opening Balance Required."
      : `Fund balance unavailable: ${summary.reason}.`);

  const hasOpeningBalance = summary.verified;
  incomeForm.querySelector("button[type=submit]").disabled = !hasOpeningBalance || !activeCurrencyContext.isOpen;
  reconciliationForm.querySelector("button[type=submit]").disabled = !hasOpeningBalance || !activeCurrencyContext.isOpen;
  renderHistory();
  renderReconciliationHistory();
}

function formatAmountOrUnavailable(cents){
  return Number.isSafeInteger(cents) && cents >= 0
    ? formatFundMoney(cents,activeCurrencyContext.currencySymbol)
    : "Unavailable";
}

function renderPaymentQueues(expenses, personalExpenses, summary){
  fixedTable.replaceChildren();
  marketTable.replaceChildren();
  personalTable.replaceChildren();
  if(!summary.verified || !activeCurrencyContext.isOpen){
    const message = !activeCurrencyContext.isOpen
      ? "Currency Period closed — payment actions are read-only."
      : "Verify an opening balance before recording payments.";
    appendEmpty(fixedTable, message, 4);
    appendEmpty(marketTable, message, 4);
  }else{
    const fixed = expenses.filter((item)=>
      item.expenseType === "fixed" &&
      item.status !== "void" &&
      item.paymentSource === "mess_fund" &&
      item.fundPaymentStatus !== "paid"
    );
    if(!fixed.length) appendEmpty(fixedTable, "No fixed expenses are awaiting Fund payment.", 4);
    fixed.forEach((expense)=>{
      const row = appendRow(fixedTable, [
        expense.date,
        expense.title || expense.category,
        formatAmountOrUnavailable(expense.amountCents)
      ]);
      addButton(row, "Confirm paid from Fund", ()=>payFixedExpense(expense.id));
    });

    const market = expenses.filter((item)=>
      [undefined, "bazaar"].includes(item.expenseType) &&
      item.category === "Bazaar" &&
      item.status !== "void" &&
      item.fundPaymentStatus !== "paid"
    );
    if(!market.length) appendEmpty(marketTable, "No market purchases are awaiting Fund payment.", 4);
    market.forEach((expense)=>{
      const amountCents = amountFromLegacyExpense(expense.amount);
      const row = appendRow(marketTable, [
        expense.date,
        expense.voucherNo || expense.id,
        amountCents === null ? "Unavailable" : formatFundMoney(amountCents,activeCurrencyContext.currencySymbol)
      ]);
      const actionCell = document.createElement("td");
      if(amountCents === null){
        actionCell.textContent = "Invalid amount";
      }else{
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn-sm btn-success";
        button.textContent = "Confirm paid from Fund";
        button.addEventListener("click", ()=>payMarketExpense(expense.id));
        actionCell.appendChild(button);
      }
      row.appendChild(actionCell);
    });
  }

  const personal = personalExpenses.filter((item)=>item.status !== "void");
  if(!personal.length) appendEmpty(personalTable, "No Personal Expense records found.", 6);
  personal.forEach((expense)=>{
    const row = appendRow(personalTable, [
      expense.date,
      expense.memberName,
      expense.title,
      formatAmountOrUnavailable(expense.amountCents),
      expense.reimbursementStatus || "Not eligible / unverified"
    ]);
    const actionCell = document.createElement("td");
    if(
      expense.paymentSource === "member_personal_money" &&
      expense.reimbursementStatus !== "pending" &&
      expense.reimbursementStatus !== "settled"
    ){
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-sm btn-warning";
      button.textContent = "Confirm reimbursement is owed";
      button.addEventListener("click", ()=>markReimbursementPending(expense.id));
      actionCell.appendChild(button);
    }else if(expense.reimbursementStatus === "pending"){
      const button = document.createElement("button");
      button.type = "button";
      button.className = "btn btn-sm btn-success";
      button.textContent = "Confirm reimbursement paid";
      button.addEventListener("click", ()=>settleReimbursement(expense.id));
      actionCell.appendChild(button);
    }else{
      actionCell.textContent = expense.reimbursementStatus === "settled"
        ? "Settled"
        : "Not eligible";
    }
    row.appendChild(actionCell);
  });
}

function amountFromLegacyExpense(amount){
  try{
    return parseFundAmountToCents(String(amount));
  }catch{
    return null;
  }
}

async function loadFund(){
  try{
    const [transactionSnapshot, reconciliationSnapshot, expenseSnapshot,
      personalSnapshot, settingsSnapshot] = await Promise.all([
      getDocs(collection(db, "fundTransactions")),
      getDocs(collection(db, "fundReconciliations")),
      getDocs(collection(db, "expenses")),
      getDocs(collection(db, "personalExpenses")),
      getDoc(doc(db, "settings", "mess_settings"))
    ]);
    const preferences = settingsSnapshot.exists() ? settingsSnapshot.data() : {};
    activeCurrencyContext = {
      currencyPeriodId: preferences.activeCurrencyPeriodId || preferences.lastClosedCurrencyPeriodId || null,
      currencyCode: preferences.currencyCode || "BDT",
      currencySymbol: preferences.currency || "৳",
      currencyVersion: Number.isSafeInteger(preferences.currencyVersion) ? preferences.currencyVersion : 1,
      isOpen: Boolean(preferences.activeCurrencyPeriodId) ||
        (!preferences.lastClosedCurrencyPeriodId && (!Number.isSafeInteger(preferences.currencyVersion) || preferences.currencyVersion <= 1))
    };
    transactions = transactionSnapshot.docs.map((item)=>item.data());
    ledgerTransactions = transactions.filter(item => activeCurrencyContext.currencyPeriodId
      ? item.currencyPeriodId === activeCurrencyContext.currencyPeriodId
      : !item.currencyPeriodId);
    reconciliations = reconciliationSnapshot.docs.map((item)=>item.data());
    const memberFilter = document.getElementById("fundFilterMember");
    const selectedMember = memberFilter.value;
    memberFilter.replaceChildren(new Option("All Members", ""));
    [...new Set(transactions.map((item)=>item.memberName).filter(Boolean))]
      .sort((left, right)=>left.localeCompare(right))
      .forEach((name)=>memberFilter.add(new Option(name, name)));
    if([...memberFilter.options].some((option)=>option.value === selectedMember)){
      memberFilter.value = selectedMember;
    }
    const summary = summarizeFundLedger(ledgerTransactions);
    renderTransactions(summary);
    const fundAlert = document.getElementById("fundLowBalanceAlert");
    if(preferences.fundLowAlertEnabled === true){
      const thresholdCents = parseFundAmountToCents(
        String(preferences.fundLowBalanceLimit ?? 0),
        {allowZero:true}
      );
      if(!summary.verified){
        fundAlert.textContent = "Fund balance alert is enabled, but the opening balance is not verified yet.";
        fundAlert.hidden = false;
      }else if(summary.balanceCents <= thresholdCents){
        fundAlert.textContent = `Low Fund balance alert: current verified balance ${formatFundMoney(summary.balanceCents,activeCurrencyContext.currencySymbol)} is at or below the ${formatFundMoney(thresholdCents,activeCurrencyContext.currencySymbol)} threshold.`;
        fundAlert.hidden = false;
      }else{
        fundAlert.hidden = true;
        fundAlert.textContent = "";
      }
    }else{
      fundAlert.hidden = true;
      fundAlert.textContent = "";
    }
    renderPaymentQueues(
      expenseSnapshot.docs.map((item)=>({ id:item.id, ...item.data() })),
      personalSnapshot.docs.map((item)=>({ id:item.id, ...item.data() })),
      summary
    );
  }catch(error){
    console.error("Fund data load failed:", error);
    showStatus(error.message || "Fund data is temporarily unavailable.", true);
    document.getElementById("fundBalance").textContent = "Unavailable";
    const cashBalance = document.getElementById("cashBalance");
    if(cashBalance) cashBalance.textContent = "Unavailable";
  }
}

async function requireVerifiedOpening(){
  const snapshot = await getDocs(collection(db, "fundTransactions"));
  const summary = summarizeFundLedger(snapshot.docs.map((item)=>item.data()).filter(item => activeCurrencyContext.currencyPeriodId
    ? item.currencyPeriodId === activeCurrencyContext.currencyPeriodId
    : !item.currencyPeriodId));
  if(!summary.verified){
    throw new Error("Record a verified opening balance before other Fund operations.");
  }
}

async function createStandaloneTransaction({
  type,
  amountCents,
  date,
  description,
  reference,
  relatedType = null,
  relatedRecordId = null,
  confirmedActual = true
}){
  const auditId = newId();
  const transactionRecord = createTxRecord({
    type,
    amountCents,
    date,
    description,
    reference,
    relatedType,
    relatedRecordId,
    auditId,
    confirmedActual
  });
  const transactionRef = doc(db, "fundTransactions", transactionRecord.transactionId);
  const auditRef = doc(db, "membershipAudit", auditId);
  await runTransaction(db, async(transaction)=>{
    const existing = await transaction.get(transactionRef);
    if(existing.exists()){
      throw new Error("Duplicate transaction reference; this operation was already recorded.");
    }
    transaction.set(transactionRef, transactionRecord);
    transaction.set(auditRef, auditData(
      `fund_${type}`,
      transactionRecord.transactionId,
      null,
      {
        type,
        amountCents,
        direction: transactionRecord.direction,
        relatedRecordId,
        reference: transactionRecord.reference
      }
    ));
  });
}

async function saveOpeningBalance(event){
  event.preventDefault();
  if(busy) return;
  busy = true;
  const button = openingForm.querySelector("button[type=submit]");
  button.disabled = true;
  try{
    const auditId = newId();
    const amountCents = parseFundAmountToCents(
      document.getElementById("fundOpeningAmount").value,
      { allowZero:true }
    );
    const description = document.getElementById("fundOpeningNote").value.trim();
    const date = document.getElementById("fundOpeningDate").value;
    const transactionRecord = createTxRecord({
      type:"opening_balance",
      amountCents,
      date,
      description,
      reference:"OPENING_BALANCE",
      auditId,
      confirmedActual:document.getElementById("fundOpeningConfirmed").checked
    });
    const openingTransactionId = makeFundTransactionId("opening_balance",null,activeCurrencyContext.currencyPeriodId);
    const transactionRef = doc(db, "fundTransactions", openingTransactionId);
    const auditRef = doc(db, "membershipAudit", auditId);
    await runTransaction(db, async(transaction)=>{
      const existing = await transaction.get(transactionRef);
      if(existing.exists()){
        throw new Error("An opening balance has already been registered.");
      }
      transaction.set(transactionRef, transactionRecord);
      transaction.set(auditRef, auditData(
        "fund_opening_balance",
        openingTransactionId,
        null,
        { amountCents, date, description }
      ));
    });
    openingForm.reset();
    showStatus("Verified opening balance saved. It is immutable; corrections require an audited adjustment.");
    await loadFund();
  }catch(error){
    console.error("Opening balance save failed:", error);
    showStatus(error.message || "Unable to save opening balance.", true);
  }finally{
    busy = false;
    button.disabled = false;
  }
}

async function saveOtherIncome(event){
  event.preventDefault();
  if(busy) return;
  busy = true;
  const button = incomeForm.querySelector("button[type=submit]");
  button.disabled = true;
  try{
    await requireVerifiedOpening();
    const reference = normalizeFundReference(
      document.getElementById("fundIncomeReference").value
    );
    await createStandaloneTransaction({
      type:"other_income",
      amountCents:parseFundAmountToCents(
        document.getElementById("fundIncomeAmount").value
      ),
      date:document.getElementById("fundIncomeDate").value,
      description:document.getElementById("fundIncomeNote").value.trim(),
      reference,
      confirmedActual:document.getElementById("fundIncomeConfirmed").checked
    });
    incomeForm.reset();
    document.getElementById("fundIncomeDate").value = today();
    showStatus("Verified Fund income recorded.");
    await loadFund();
  }catch(error){
    console.error("Fund income save failed:", error);
    showStatus(error.message || "Unable to record Fund income.", true);
  }finally{
    busy = false;
    button.disabled = false;
  }
}

async function saveReconciliation(event){
  event.preventDefault();
  if(!activeCurrencyContext.isOpen){
    throw new Error("The Currency Period is closed. Open a new period before recording reconciliation.");
  }
  if(busy) return;
  busy = true;
  const button = reconciliationForm.querySelector("button[type=submit]");
  button.disabled = true;
  try{
    await requireVerifiedOpening();
    const reference = normalizeFundReference(
      document.getElementById("fundReconciliationReference").value
    );
    const date = document.getElementById("fundReconciliationDate").value;
    const reconciliationId = `${date.replaceAll("-", "")}_${reference.toLowerCase()}`;
    if(!/^\d{8}_[A-Za-z0-9_-]{3,80}$/.test(reconciliationId)){
      throw new Error("Enter a valid reconciliation date and reference.");
    }
    const reconciliationRef = doc(db, "fundReconciliations", reconciliationId);
    const auditId = newId();
    const adjustmentAuditId = newId();
    const auditRef = doc(db, "membershipAudit", auditId);
    const adjustmentAuditRef = doc(db, "membershipAudit", adjustmentAuditId);
    const physicalBalanceCents = parseFundAmountToCents(
      document.getElementById("fundPhysicalBalance").value,
      { allowZero:true }
    );
    const adjustmentConfirmed = document.getElementById("fundAdjustmentConfirmed").checked;
    const note = document.getElementById("fundReconciliationNote").value.trim();
    await transactWithLedger(async(transaction)=>{
      if(await transaction.get(reconciliationRef)){
        throw new Error("This reconciliation reference has already been used.");
      }
      const ledgerSummary = summarizeFundLedger((await transaction.getCollectionData("fundTransactions")).filter(item => activeCurrencyContext.currencyPeriodId
        ? item.currencyPeriodId === activeCurrencyContext.currencyPeriodId
        : !item.currencyPeriodId));
      const result = calculateReconciliation(ledgerSummary, physicalBalanceCents);
      const adjustmentId = result.adjustmentType
        ? makeFundTransactionId(result.adjustmentType, reconciliationId)
        : null;
      const adjustmentRef = adjustmentId
        ? doc(db, "fundTransactions", adjustmentId)
        : null;
      if(adjustmentRef){
        if(await transaction.get(adjustmentRef)){
          throw new Error("An adjustment for this reconciliation already exists.");
        }
      }
      const reconciliation = {
        reconciliationId,
        messId,
        reference,
        date,
        ledgerBalanceCents:result.ledgerBalanceCents,
        physicalBalanceCents:result.physicalBalanceCents,
        differenceCents:result.differenceCents,
        note,
        currencyCode:activeCurrencyContext.currencyCode,
        currencySymbol:activeCurrencyContext.currencySymbol,
        currencyVersion:activeCurrencyContext.currencyVersion,
        ...(activeCurrencyContext.currencyPeriodId ? {currencyPeriodId:activeCurrencyContext.currencyPeriodId} : {}),
        createdBy:auth.currentUser.uid,
        createdByName:manager.username || manager.name || auth.currentUser.email || auth.currentUser.uid,
        createdAt:serverTimestamp(),
        auditId,
        adjustmentTransactionId:adjustmentConfirmed && result.adjustmentType
          ? adjustmentId
          : null
      };
      let adjustment = null;
      if(adjustmentConfirmed && result.adjustmentType){
        adjustment = buildFundTransaction({
          messId,
          type:result.adjustmentType,
          amountCents:result.adjustmentCents,
          date,
          createdBy:auth.currentUser.uid,
          description:note,
          reference:reconciliationId,
          relatedType:"reconciliation",
          relatedRecordId:reconciliationId,
          auditId:adjustmentAuditId,
          createdAt:serverTimestamp(),
          confirmedActual:true
        });
      }
      transaction.create(reconciliationRef, reconciliation);
      if(adjustment) transaction.create(adjustmentRef, adjustment);
      transaction.create(auditRef, auditData(
        "fund_reconciliation_created",
        reconciliationId,
        null,
        {
          ledgerBalanceCents:result.ledgerBalanceCents,
          physicalBalanceCents:result.physicalBalanceCents,
          differenceCents:result.differenceCents,
          adjustmentTransactionId:adjustment?.transactionId || null
        },
        note
      ));
      if(adjustment){
        transaction.create(adjustmentAuditRef, auditData(
          "fund_adjustment",
          adjustment.transactionId,
          null,
          {
            type:adjustment.type,
            amountCents:adjustment.amountCents,
            relatedRecordId:reconciliationId
          },
          note
        ));
      }
    });
    reconciliationForm.reset();
    document.getElementById("fundReconciliationDate").value = today();
    showStatus("Reconciliation saved. Any adjustment was separately confirmed and recorded.");
    await loadFund();
  }catch(error){
    console.error("Fund reconciliation failed:", error);
    showStatus(error.message || "Unable to save reconciliation.", true);
  }finally{
    busy = false;
    button.disabled = false;
  }
}

async function payFixedExpense(expenseId){
  if(busy || !confirm("Confirm that this Fixed Expense was actually paid from the Mess Fund?")) return;
  busy = true;
  try{
    await requireVerifiedOpening();
    const expenseRef = doc(db, "expenses", expenseId);
    const beforeSnapshot = await getDoc(expenseRef);
    if(!beforeSnapshot.exists()) throw new Error("Fixed Expense not found.");
    const before = beforeSnapshot.data();
    const amountCents = assertExpenseEligibleForFundPayment(before, messId);
    if(before.expenseType !== "fixed") throw new Error("Invalid Fixed Expense reference.");
    const transactionId = makeFundTransactionId("fixed_expense_payment", expenseId);
    const transactionRef = doc(db, "fundTransactions", transactionId);
    const auditId = newId();
    const auditRef = doc(db, "membershipAudit", auditId);
    const date = today();
    const tx = createTxRecord({
      type:"fixed_expense_payment",
      amountCents,
      date,
      description:`Paid Fixed Expense: ${before.title || before.category}`,
      reference:expenseId,
      relatedType:"fixedExpense",
      relatedRecordId:expenseId,
      auditId,
      confirmedActual:true
    });
    await transactWithLedger(async(transaction)=>{
      const live = await transaction.get(expenseRef);
      if(!live) throw new Error("Fixed Expense not found.");
      if(await transaction.get(transactionRef)) throw new Error("This Fixed Expense has already been paid from the Fund.");
      assertFundOutflowAvailable(
        summarizeFundLedger((await transaction.getCollectionData("fundTransactions")).filter(item => activeCurrencyContext.currencyPeriodId
        ? item.currencyPeriodId === activeCurrencyContext.currencyPeriodId
        : !item.currencyPeriodId)),
        amountCents
      );
      const liveAmount = assertExpenseEligibleForFundPayment(live, messId);
      if(live.expenseType !== "fixed" || liveAmount !== amountCents){
        throw new Error("Fixed Expense changed; reload and confirm again.");
      }
      if(live.fundTransactionId){
        throw new Error("This Fixed Expense is already linked to a Fund transaction.");
      }
      const after = {
        ...live,
        fundPaymentStatus:"paid",
        fundTransactionId:transactionId,
        fundPaidAt:serverTimestamp(),
        fundPaidBy:auth.currentUser.uid,
        fundPaidAmountCents:amountCents,
        updatedAt:serverTimestamp(),
        lastAuditId:auditId
      };
      transaction.update(expenseRef, {
        fundPaymentStatus:"paid",
        fundTransactionId:transactionId,
        fundPaidAt:serverTimestamp(),
        fundPaidBy:auth.currentUser.uid,
        fundPaidAmountCents:amountCents,
        updatedAt:serverTimestamp(),
        lastAuditId:auditId
      });
      transaction.create(transactionRef, tx);
      transaction.create(auditRef, expenseAuditData(
        "fixed_paid_from_fund",
        expenseId,
        expenseAuditSnapshot(live),
        expenseAuditSnapshot(after),
        "Manager confirmed actual Fund payment"
      ));
    });
    showStatus("Fixed Expense payment recorded exactly once.");
    await loadFund();
  }catch(error){
    console.error("Fixed Expense payment failed:", error);
    showStatus(error.message || "Unable to record Fixed Expense payment.", true);
  }finally{
    busy = false;
  }
}

async function payMarketExpense(expenseId){
  if(busy || !confirm("Confirm this market purchase was actually paid from the Mess Fund?")) return;
  busy = true;
  try{
    await requireVerifiedOpening();
    const expenseRef = doc(db, "expenses", expenseId);
    const initial = await getDoc(expenseRef);
    if(!initial.exists()) throw new Error("Market purchase not found.");
    const before = initial.data();
    if(before.category !== "Bazaar" || before.status === "void"){
      throw new Error("This market purchase is invalid or voided.");
    }
    const amountCents = amountFromLegacyExpense(before.amount);
    if(amountCents === null) throw new Error("Market purchase amount is invalid.");
    const transactionId = makeFundTransactionId("market_payment", expenseId);
    const transactionRef = doc(db, "fundTransactions", transactionId);
    const auditId = newId();
    const auditRef = doc(db, "membershipAudit", auditId);
    const date = today();
    const tx = createTxRecord({
      type:"market_payment",
      amountCents,
      date,
      description:`Paid market purchase ${before.voucherNo || expenseId}`,
      reference:before.voucherNo || expenseId,
      relatedType:"marketPurchase",
      relatedRecordId:expenseId,
      auditId,
      confirmedActual:true
    });
    await transactWithLedger(async(transaction)=>{
      const live = await transaction.get(expenseRef);
      if(!live) throw new Error("Market purchase not found.");
      if(await transaction.get(transactionRef)) throw new Error("This market purchase was already paid from the Fund.");
      assertFundOutflowAvailable(
        summarizeFundLedger((await transaction.getCollectionData("fundTransactions")).filter(item => activeCurrencyContext.currencyPeriodId
        ? item.currencyPeriodId === activeCurrencyContext.currencyPeriodId
        : !item.currencyPeriodId)),
        amountCents
      );
      const liveAmount = amountFromLegacyExpense(live.amount);
      if(
        live.category !== "Bazaar" ||
        live.status === "void" ||
        live.fundPaymentStatus === "paid" ||
        liveAmount !== amountCents
      ){
        throw new Error("Market purchase changed or is already paid; reload and review it.");
      }
      const after = {
        ...live,
        fundPaymentStatus:"paid",
        fundTransactionId:transactionId,
        fundPaidAt:serverTimestamp(),
        fundPaidBy:auth.currentUser.uid,
        fundPaidAmountCents:amountCents,
        updatedAt:serverTimestamp()
      };
      transaction.update(expenseRef, {
        fundPaymentStatus:"paid",
        fundTransactionId:transactionId,
        fundPaidAt:serverTimestamp(),
        fundPaidBy:auth.currentUser.uid,
        fundPaidAmountCents:amountCents,
        updatedAt:serverTimestamp()
      });
      transaction.create(transactionRef, tx);
      transaction.create(auditRef, expenseAuditData(
        "legacy_expense_fund_paid",
        expenseId,
        expenseAuditSnapshot(live),
        expenseAuditSnapshot(after),
        "Manager confirmed actual Fund payment"
      ));
    });
    showStatus("Market payment recorded exactly once.");
    await loadFund();
  }catch(error){
    console.error("Market payment failed:", error);
    showStatus(error.message || "Unable to record market payment.", true);
  }finally{
    busy = false;
  }
}

async function markReimbursementPending(expenseId){
  if(busy || !confirm("Confirm this member personally paid this expense and the Mess owes a reimbursement?")) return;
  busy = true;
  try{
    const expenseRef = doc(db, "personalExpenses", expenseId);
    const auditId = newId();
    const auditRef = doc(db, "membershipAudit", auditId);
    await runTransaction(db, async(transaction)=>{
      const expenseSnapshot = await transaction.get(expenseRef);
      if(!expenseSnapshot.exists()) throw new Error("Personal Expense not found.");
      const before = expenseSnapshot.data();
      if(
        before.messId !== messId ||
        before.expenseType !== "personal" ||
        before.status === "void" ||
        before.paymentSource !== "member_personal_money" ||
        before.reimbursementStatus === "pending" ||
        before.reimbursementStatus === "settled" ||
        !Number.isSafeInteger(before.personallyPaidCents) ||
        before.personallyPaidCents <= 0 ||
        before.personallyPaidCents !== before.amountCents
      ){
        throw new Error("This Personal Expense is not eligible for reimbursement approval.");
      }
      const after = {
        ...before,
        reimbursementStatus:"pending",
        reimbursementPayableCents:before.personallyPaidCents,
        reimbursementApprovedBy:auth.currentUser.uid,
        reimbursementApprovedAt:serverTimestamp(),
        updatedAt:serverTimestamp(),
        lastAuditId:auditId
      };
      transaction.update(expenseRef, {
        reimbursementStatus:"pending",
        reimbursementPayableCents:before.personallyPaidCents,
        reimbursementApprovedBy:auth.currentUser.uid,
        reimbursementApprovedAt:serverTimestamp(),
        updatedAt:serverTimestamp(),
        lastAuditId:auditId
      });
      transaction.set(auditRef, expenseAuditData(
        "personal_reimbursement_pending",
        expenseId,
        expenseAuditSnapshot(before),
        expenseAuditSnapshot(after),
        "Manager confirmed the Mess owes this reimbursement"
      ));
    });
    showStatus("Reimbursement marked pending; no Fund outflow was created.");
    await loadFund();
  }catch(error){
    console.error("Reimbursement approval failed:", error);
    showStatus(error.message || "Unable to approve reimbursement.", true);
  }finally{
    busy = false;
  }
}

async function settleReimbursement(expenseId){
  if(busy || !confirm("Confirm the full pending amount was actually reimbursed from the Mess Fund?")) return;
  busy = true;
  try{
    await requireVerifiedOpening();
    const expenseRef = doc(db, "personalExpenses", expenseId);
    const initial = await getDoc(expenseRef);
    if(!initial.exists()) throw new Error("Personal Expense not found.");
    const before = initial.data();
    const amountCents = assertReimbursementPending(before, messId);
    const transactionId = makeFundTransactionId("personal_reimbursement", expenseId);
    const transactionRef = doc(db, "fundTransactions", transactionId);
    const auditId = newId();
    const auditRef = doc(db, "membershipAudit", auditId);
    const date = today();
    const tx = createTxRecord({
      type:"personal_reimbursement",
      amountCents,
      date,
      description:`Reimbursement for ${before.title}`,
      reference:expenseId,
      relatedType:"personalExpense",
      relatedRecordId:expenseId,
      member:{ id:before.payingMemberId, name:before.payingMemberName },
      auditId,
      confirmedActual:true
    });
    await transactWithLedger(async(transaction)=>{
      const live = await transaction.get(expenseRef);
      if(!live) throw new Error("Personal Expense not found.");
      if(await transaction.get(transactionRef)) throw new Error("This reimbursement was already settled.");
      assertFundOutflowAvailable(
        summarizeFundLedger((await transaction.getCollectionData("fundTransactions")).filter(item => activeCurrencyContext.currencyPeriodId
        ? item.currencyPeriodId === activeCurrencyContext.currencyPeriodId
        : !item.currencyPeriodId)),
        amountCents
      );
      const payable = assertReimbursementPending(live, messId);
      if(payable !== amountCents){
        throw new Error("Reimbursement amount changed; reload and review it.");
      }
      const after = {
        ...live,
        reimbursementStatus:"settled",
        reimbursementTransactionId:transactionId,
        reimbursementSettledAt:serverTimestamp(),
        reimbursementSettledBy:auth.currentUser.uid,
        reimbursementSettledCents:amountCents,
        updatedAt:serverTimestamp(),
        lastAuditId:auditId
      };
      transaction.update(expenseRef, {
        reimbursementStatus:"settled",
        reimbursementTransactionId:transactionId,
        reimbursementSettledAt:serverTimestamp(),
        reimbursementSettledBy:auth.currentUser.uid,
        reimbursementSettledCents:amountCents,
        updatedAt:serverTimestamp(),
        lastAuditId:auditId
      });
      transaction.create(transactionRef, tx);
      transaction.create(auditRef, expenseAuditData(
        "personal_reimbursed",
        expenseId,
        expenseAuditSnapshot(live),
        expenseAuditSnapshot(after),
        "Manager confirmed actual reimbursement from Fund"
      ));
    });
    showStatus("Actual reimbursement recorded exactly once.");
    await loadFund();
  }catch(error){
    console.error("Reimbursement settlement failed:", error);
    showStatus(error.message || "Unable to settle reimbursement.", true);
  }finally{
    busy = false;
  }
}

async function initialize(){
  try{
    const user = auth.currentUser || await authReady;
    if(!user) throw new Error("Sign in as a Mess Manager/Admin to manage the Fund.");
    messId = currentMessId();
    const actor = await getCurrentMessActor(db, user.uid);
    if(!actor || !canManageFund(actor, messId)){
      panel.hidden = true;
      return;
    }
    manager = actor;
    panel.hidden = false;
    document.getElementById("fundOpeningDate").value = today();
    document.getElementById("fundIncomeDate").value = today();
    document.getElementById("fundReconciliationDate").value = today();
    const typeSelect = document.getElementById("fundFilterType");
    Object.keys(FUND_TYPE_LABELS).forEach((value)=>{
      const option = document.createElement("option");
      option.value = value;
      option.textContent = FUND_TYPE_LABELS[value];
      typeSelect.appendChild(option);
    });
    openingForm.addEventListener("submit", saveOpeningBalance);
    incomeForm.addEventListener("submit", saveOtherIncome);
    reconciliationForm.addEventListener("submit", saveReconciliation);
    [
      "fundFilterFrom", "fundFilterTo", "fundFilterType",
      "fundFilterDirection", "fundFilterMember", "fundFilterReference"
    ]
      .forEach((id)=>document.getElementById(id).addEventListener("input", renderHistory));
    window.addEventListener("fund-data-changed", loadFund);
    await loadFund();
  }catch(error){
    console.error("Fund module initialization failed:", error);
    panel.hidden = false;
    showStatus(error.message || "Unable to initialize Fund management.", true);
  }
}

const FUND_TYPE_LABELS = {
  opening_balance:"Opening Balance",
  member_deposit:"Member Deposit",
  other_income:"Other Income",
  market_payment:"Market Payment",
  fixed_expense_payment:"Fixed Expense Payment",
  personal_reimbursement:"Personal Reimbursement",
  adjustment_in:"Adjustment In",
  adjustment_out:"Adjustment Out"
};

initialize();
