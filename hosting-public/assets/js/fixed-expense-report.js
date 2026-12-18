import { auth, db } from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection,
  currentMessId,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query
} from "../../firebase/tenant-data.js";
import { canManageExpenses, isPersonalExpenseEnabled } from "./expense-helpers.mjs";

const fixedSection = document.getElementById("fixedExpenseReport");
const personalSection = document.getElementById("personalExpenseReport");
const errorBox = document.getElementById("fixedExpenseReportError");
const authReady = new Promise((resolve)=>{
  let unsubscribe = ()=>{};
  unsubscribe = onAuthStateChanged(auth, (user)=>{
    unsubscribe();
    resolve(user);
  });
});

function formatMoney(cents){
  return Number.isSafeInteger(cents)
    ? `${new Intl.NumberFormat(undefined, { minimumFractionDigits:2 }).format(cents / 100)} ৳`
    : "Unavailable";
}

function appendTable(tableId, rows, emptyText, colSpan){
  const body = document.getElementById(tableId);
  if(!body) return;
  body.replaceChildren();
  if(rows.length === 0){
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = colSpan;
    cell.className = "text-center text-muted";
    cell.textContent = emptyText;
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }
  rows.forEach((values)=>{
    const row = document.createElement("tr");
    values.forEach((value)=>{
      const cell = document.createElement("td");
      cell.textContent = String(value ?? "—");
      row.appendChild(cell);
    });
    body.appendChild(row);
  });
}

function amountCents(record){
  if(Number.isSafeInteger(record.amountCents) && record.amountCents >= 0){
    return record.amountCents;
  }
  const amount = Number(record.amount);
  if(!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(Math.round(amount * 100))){
    return null;
  }
  return Math.round(amount * 100);
}

function createdAtText(value){
  if(value?.toDate) return value.toDate().toLocaleString();
  return typeof value === "string" ? value : "—";
}

function renderFixedExpenses(expenses){
  const active = expenses.filter((item)=>item.status !== "void");
  const totalsByMonth = new Map();
  const totalsByCategory = new Map();
  const totalsByMember = new Map();
  const totalsBySource = new Map();
  const totalsByMethod = new Map();
  const history = [];
  const voidHistory = [];

  expenses.forEach((item)=>{
    const cents = amountCents(item);
    const status = item.status === "void" ? "Voided" : "Active";
    const allocations = Array.isArray(item.allocationSnapshot)
      ? item.allocationSnapshot
      : [];
    history.push([
      item.date,
      item.billingMonth || item.month,
      item.title || item.category,
      item.category,
      formatMoney(cents),
      item.paymentSource === "member_personal_money"
        ? `Member personal money (${item.payingMemberName || "—"})`
        : "Mess Fund (integration unavailable)",
      item.allocationMethod || "Legacy / unallocated",
      status,
      item.voidReason || "—"
    ]);

    if(item.status === "void"){
      voidHistory.push([
        item.date,
        item.billingMonth || item.month,
        item.title || item.category,
        formatMoney(cents),
        item.voidReason || "—"
      ]);
      return;
    }

    if(cents === null) return;
    const month = String(item.billingMonth || item.month || "Unknown");
    totalsByMonth.set(month, (totalsByMonth.get(month) || 0) + cents);
    const categoryKey = `${month}\u0000${item.category || "Uncategorized"}`;
    totalsByCategory.set(categoryKey, (totalsByCategory.get(categoryKey) || 0) + cents);
    const source = item.paymentSource || "legacy/unknown";
    totalsBySource.set(source, (totalsBySource.get(source) || 0) + cents);
    const method = item.allocationMethod || "legacy/unallocated";
    totalsByMethod.set(method, (totalsByMethod.get(method) || 0) + cents);
    allocations.forEach((allocation)=>{
      const key = `${allocation.memberId || "unknown"}\u0000${allocation.memberName || "Unknown"}`;
      const summary = totalsByMember.get(key) || {
        memberName: allocation.memberName || "Unknown",
        cents: 0
      };
      summary.cents += Number.isSafeInteger(allocation.amountCents)
        ? allocation.amountCents
        : 0;
      totalsByMember.set(key, summary);
    });
  });

  appendTable("fixedMonthlyTotals", [...totalsByMonth.entries()]
    .sort(([left], [right])=>right.localeCompare(left))
    .map(([month, cents])=>[month, formatMoney(cents)]),
  "No fixed expenses found.", 2);
  appendTable("fixedCategoryTotals", [...totalsByCategory.entries()]
    .sort(([left], [right])=>left.localeCompare(right))
    .map(([key, cents])=>{
      const [month, category] = key.split("\u0000");
      return [month, category, formatMoney(cents)];
    }),
  "No fixed expenses found.", 3);
  appendTable("fixedMemberTotals", [...totalsByMember.values()]
    .sort((left, right)=>left.memberName.localeCompare(right.memberName))
    .map((item)=>[item.memberName, formatMoney(item.cents)]),
  "No allocation snapshots found. Legacy records remain unallocated.", 2);
  appendTable("fixedPaymentTotals", [...totalsBySource.entries()]
    .map(([source, cents])=>[
      source === "member_personal_money" ? "Member Personal Money" :
        source === "mess_fund" ? "Mess Fund (integration unavailable)" : source,
      formatMoney(cents),
      source === "mess_fund" ? "Not deducted; no Fund transaction engine" :
        source === "member_personal_money" ? "Reimbursement unavailable; not settled" : "Legacy / unknown"
    ]),
  "No payment-source data found.", 3);
  appendTable("fixedAllocationMethodTotals", [...totalsByMethod.entries()]
    .map(([method, cents])=>[method, formatMoney(cents)]),
  "No allocation-method data found.", 2);
  appendTable("fixedExpenseHistoryRows", history,
    "No fixed expense records found.", 9);
  appendTable("fixedExpenseVoidRows", voidHistory,
    "No voided fixed expenses found.", 5);

  document.getElementById("fixedReimbursementNotice").textContent = active.some(
    (item)=>item.paymentSource === "member_personal_money"
  )
    ? "Member-paid expenses are recorded, but no reimbursement obligation or settlement is supported by the current transaction engine."
    : "No member-paid expenses are recorded. Reimbursement settlement remains unavailable until a secure Mess Fund transaction engine exists.";
}

function renderPersonalExpenses(expenses){
  const active = expenses.filter((item)=>item.status !== "void");
  const byMember = new Map();
  const byCategory = new Map();
  const history = [];
  expenses.forEach((item)=>{
    const cents = amountCents(item);
    history.push([
      item.date,
      item.billingMonth || item.month,
      item.memberName,
      item.title,
      item.category,
      formatMoney(cents),
      item.paymentSource === "member_personal_money"
        ? `Member personal money (${item.payingMemberName || "—"})`
        : "Mess Fund (integration unavailable)",
      item.status === "void" ? `Voided: ${item.voidReason || "—"}` : "Active",
      item.reimbursementStatus === "unavailable"
        ? "Reimbursement unavailable; not settled"
        : "Not applicable"
    ]);
    if(item.status === "void" || cents === null) return;
    const memberKey = `${item.memberId}\u0000${item.memberName}`;
    byMember.set(memberKey, (byMember.get(memberKey) || 0) + cents);
    const categoryKey = `${item.billingMonth || item.month}\u0000${item.category}`;
    byCategory.set(categoryKey, (byCategory.get(categoryKey) || 0) + cents);
  });
  appendTable("personalMemberTotals", [...byMember.entries()]
    .map(([key, cents])=>[key.split("\u0000")[1], formatMoney(cents)]),
  "No personal expense records found.", 2);
  appendTable("personalCategoryTotals", [...byCategory.entries()]
    .map(([key, cents])=>{
      const [month, category] = key.split("\u0000");
      return [month, category, formatMoney(cents)];
    }),
  "No personal expense records found.", 3);
  appendTable("personalExpenseHistoryRows", history,
    "No personal expense records found.", 9);
  document.getElementById("personalReimbursementNotice").textContent =
    active.some((item)=>item.paymentSource === "member_personal_money")
      ? "No reimbursement obligations are created; personal payments are not marked as reimbursed."
      : "Mess Fund transactions and reimbursements are unavailable.";
}

function showError(error){
  console.error("Unable to load fixed expense report:", error);
  errorBox.hidden = false;
  errorBox.textContent = `Unable to load fixed expense report: ${error.message}`;
}

async function loadReport(){
  try{
    const user = auth.currentUser || await authReady;
    if(!user) throw new Error("Sign in to view this report.");
    const messId = currentMessId();
    const profileSnapshot = await getDoc(doc(db, "users", user.uid));
    if(!profileSnapshot.exists() || !canManageExpenses(profileSnapshot.data(), messId)){
      fixedSection.hidden = true;
      personalSection.hidden = true;
      return;
    }
    fixedSection.hidden = false;
    const [fixedSnapshot, personalSettings, auditSnapshot] = await Promise.all([
      getDocs(collection(db, "expenses")),
      getDoc(doc(db, "moduleSettings", "personalExpense")),
      getDocs(query(collection(db, "membershipAudit"), orderBy("createdAt", "desc"), limit(100)))
    ]);
    const fixedExpenses = fixedSnapshot.docs
      .map((item)=>({ id:item.id, ...item.data() }))
      .filter((item)=>item.expenseType === "fixed");
    renderFixedExpenses(fixedExpenses);

    const personalEnabled = personalSettings.exists() &&
      isPersonalExpenseEnabled(personalSettings.data());
    personalSection.hidden = !personalEnabled;
    if(personalEnabled){
      const personalSnapshot = await getDocs(collection(db, "personalExpenses"));
      renderPersonalExpenses(personalSnapshot.docs.map((item)=>item.data()));
    }

    const auditRows = auditSnapshot.docs
      .map((item)=>item.data())
      .filter((item)=>item.recordType === "expense")
      .map((item)=>[
        createdAtText(item.createdAt),
        item.recordId,
        item.action,
        item.actorRole,
        JSON.stringify(item.before),
        JSON.stringify(item.after),
        item.reason || "—"
      ]);
    appendTable("expenseAuditHistoryRows", auditRows,
      "No expense audit events found.", 7);
  }catch(error){
    showError(error);
  }
}

loadReport();
