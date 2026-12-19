import { app, auth, db } from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, getDocsFromServer, query, tenantCollection, where }
  from "../../firebase/tenant-data.js";
import {
  accountingMonth, amountToCents,
  buildMonthlyCloseSnapshot, centsToDecimal, committedCentsText, isValidCloseMonth, prepareMonthlyClose, reviewMonthState
} from "./monthly-close-helpers.mjs";
import { closeWrites, monthlyCloseStore, reopenWrites } from "./monthly-close-store.mjs";

const monthInput = document.getElementById("closeMonth");
const rows = document.getElementById("closeMembers");
const statusBox = document.getElementById("closeStatus");
const stateLabel = document.getElementById("periodState");
const baselineLabel = document.getElementById("closeBaseline");
const periodSummary = document.getElementById("periodSummary");
const closeButton = document.getElementById("closeButton");
const reopenButton = document.getElementById("reopenButton");
const historyBody = document.getElementById("closeHistory");
const openingConfirmed = document.getElementById("openingConfirmed");
const confirmation = openingConfirmed.closest(".form-check");
let actor, store, messId, period, reviewedSources;
let busy = false;
let loadId = 0;

function showStatus(message, type) {
  statusBox.className = "alert alert-" + type;
  statusBox.textContent = message;
}

function appendCell(row, value, heading = false) {
  const cell = document.createElement(heading ? "th" : "td");
  if (heading) cell.scope = "row";
  cell.textContent = value;
  row.appendChild(cell);
  return cell;
}

function showPlaceholder(body, message, span) {
  const row = document.createElement("tr");
  appendCell(row, message).colSpan = span;
  body.replaceChildren(row);
}

function renderCommitted(state) {
  rows.replaceChildren();
  for (const member of state.members) {
    const row = document.createElement("tr");
    appendCell(row, member.memberName || member.name || member.memberId, true);
    for (const key of ["openingDueCents", "openingCreditCents", "confirmedChargeCents",
      "periodDepositCents", "closingDueCents", "closingCreditCents"]) {
      appendCell(row, committedCentsText(member[key]));
    }
    rows.appendChild(row);
  }
}

function renderReview(members) {
  rows.replaceChildren();
  for (const member of members) {
    const row = document.createElement("tr");
    row.dataset.memberId = member.memberId;
    appendCell(row, member.name, true);
    for (const [key, label, cents] of [
      ["openingDueCents", "Opening due", member.openingDueCents],
      ["openingCreditCents", "Opening credit", member.openingCreditCents],
      ["confirmedChargeCents", "Confirmed charge", null]
    ]) {
      const cell = appendCell(row, "");
      const input = document.createElement("input");
      input.type = "number";
      input.min = "0";
      input.step = "0.01";
      input.required = true;
      input.inputMode = "decimal";
      input.className = "form-control form-control-sm balance-input";
      input.dataset.field = key;
      input.value = cents === null ? "" : centsToDecimal(cents);
      input.readOnly = cents !== null;
      input.setAttribute("aria-label", member.name + " " + label);
      input.addEventListener("input", () => {
        openingConfirmed.checked = false;
        recalculate();
      });
      cell.appendChild(input);
    }
    appendCell(row, centsToDecimal(member.periodDepositCents, true));
    appendCell(row, "—").dataset.result = "closingDueCents";
    appendCell(row, "—").dataset.result = "closingCreditCents";
    rows.appendChild(row);
  }
}

function collectEntries() {
  return [...rows.querySelectorAll("tr[data-member-id]")].map((row) => {
    const entry = { memberId: row.dataset.memberId };
    for (const input of row.querySelectorAll(".balance-input")) {
      entry[input.dataset.field] = amountToCents(input.value, input.getAttribute("aria-label"));
    }
    return entry;
  });
}

function summarize(summary, totals, format = (amount) => centsToDecimal(amount, true)) {
  periodSummary.textContent = summary.mealRecordCount + " meal records · " +
    summary.activeExpenseCount + " active expenses (" + format(summary.expenseCents) +
    " ৳) · paid deposits " + format(totals.periodDepositCents) +
    " ৳ · carry-forward due " + format(totals.closingDueCents) +
    " ৳ · carry-forward credit " + format(totals.closingCreditCents) +
    " ৳. Meal rate and food bills are unavailable without a verified consumed-food ledger.";
}

function recalculate() {
  closeButton.disabled = true;
  if (!period || period.closeBlock || period.state?.status === "closed") return;
  const resultCells = rows.querySelectorAll("[data-result]");
  for (const cell of resultCells) cell.textContent = "—";
  try {
    const preview = buildMonthlyCloseSnapshot({ period, entries: collectEntries(), version: 1, actor });
    const rowById = new Map([...rows.querySelectorAll("tr[data-member-id]")].map((row) => [row.dataset.memberId, row]));
    for (const member of preview.members) {
      for (const key of ["closingDueCents", "closingCreditCents"]) {
        rowById.get(member.memberId).querySelector('[data-result="' + key + '"]').textContent =
          centsToDecimal(member[key], true);
      }
    }
    summarize(preview.periodSummary, preview.totals);
    closeButton.disabled = busy || !openingConfirmed.checked;
  } catch (error) {
    periodSummary.textContent = error.message;
  }
}

function recordBelongsToMonth(data, month) {
  const candidates = [];
  if (typeof data.date === "string" && /^\\d{4}-\\d{2}-\\d{2}$/.test(data.date)) candidates.push(data.date.slice(0, 7));
  for (const key of ["month", "billingMonth"]) {
    if (typeof data[key] === "string" && /^\\d{4}-(0[1-9]|1[0-2])$/.test(data[key])) candidates.push(data[key]);
  }
  return candidates.length > 0 && candidates.every((value) => value === month);
}

function displayLedgerAmount(data) {
  try {
    const cents = Number.isSafeInteger(data.amountCents)
      ? data.amountCents : amountToCents(data.amount, "Ledger amount");
    return committedCentsText(cents) + (data.currencySymbol ? " " + data.currencySymbol : "");
  } catch {
    return "Amount unavailable";
  }
}

function renderClosedLedger(sources, month) {
  const root = document.getElementById("closedLedgerDetails");
  if (!root) return;
  root.replaceChildren();
  const heading = document.createElement("h2");
  heading.className = "h5 mb-3";
  heading.textContent = "Saved transaction details · read only";
  root.appendChild(heading);
  const expenseRows = sources.expenses
    .filter(({ data }) => recordBelongsToMonth(data, month) && data.status !== "void")
    .sort((a, b) => String(a.data.date || a.data.createdAt || "").localeCompare(String(b.data.date || b.data.createdAt || "")));
  const categoryTotals = new Map();
  for (const { data } of expenseRows) {
    const category = String(data.category || data.expenseCategory || data.type || "Uncategorized");
    let cents;
    try { cents = Number.isSafeInteger(data.amountCents) ? data.amountCents : amountToCents(data.amount, "Expense"); }
    catch { continue; }
    categoryTotals.set(category, (categoryTotals.get(category) || 0) + cents);
  }
  const addTable = (title, headers, records, values) => {
    const section = document.createElement("section");
    section.className = "mb-4";
    const h = document.createElement("h3");
    h.className = "h6";
    h.textContent = title;
    section.appendChild(h);
    const wrapper = document.createElement("div");
    wrapper.className = "table-responsive";
    const table = document.createElement("table");
    table.className = "table table-sm table-striped align-middle";
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    for (const label of headers) appendCell(headRow, label, true);
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = document.createElement("tbody");
    if (!records.length) showPlaceholder(tbody, "No saved records for this month.", headers.length);
    else for (const item of records) {
      const row = document.createElement("tr");
      for (const value of values(item)) appendCell(row, String(value ?? "—"));
      tbody.appendChild(row);
    }
    table.appendChild(tbody);
    wrapper.appendChild(table);
    section.appendChild(wrapper);
    root.appendChild(section);
  };
  const categories = [...categoryTotals].map(([name, cents]) => ({ name, cents }))
    .sort((a, b) => a.name.localeCompare(b.name));
  addTable("Expense totals by category", ["Category", "Total"], categories,
    (item) => [item.name, committedCentsText(item.cents)]);
  addTable("Expense transaction history", ["Date", "Category", "Description", "Amount"], expenseRows,
    ({ data, id }) => [data.date || stampText(data.createdAt), data.category || data.expenseCategory || data.type || "Uncategorized",
      data.description || data.title || data.note || id, displayLedgerAmount(data)]);
  const depositRows = sources.deposits
    .filter(({ data }) => recordBelongsToMonth(data, month))
    .sort((a, b) => String(a.data.date || a.data.createdAt || "").localeCompare(String(b.data.date || b.data.createdAt || "")));
  addTable("Deposit transaction history", ["Date", "Member", "Status", "Reference", "Amount"], depositRows,
    ({ data, id }) => [data.date || stampText(data.createdAt), data.member || data.memberName || data.memberId || "—",
      data.status || "—", data.receiptNo || data.trxId || id, displayLedgerAmount(data)]);
  const note = document.createElement("p");
  note.className = "small text-muted mb-0";
  note.textContent = "These are the original saved records. This view does not edit, move, convert, or delete transactions.";
  root.appendChild(note);
}

function stampText(value) {
  const date = value?.toDate ? value.toDate() : new Date(value);
  return value && !Number.isNaN(date.getTime()) ? date.toLocaleString(undefined, { timeZone: "Asia/Dhaka" }) : "—";
}

async function loadHistory(month, activeLoad) {
  const snapshot = await getDocsFromServer(query(
    tenantCollection(db, messId, "monthlyCloseEvents"), where("month", "==", month)
  ));
  if (activeLoad !== loadId) return;
  const events = snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
    .sort((a, b) => b.version - a.version ||
      Number(b.createdAt?.seconds ?? 0) - Number(a.createdAt?.seconds ?? 0) ||
      Number(b.createdAt?.nanoseconds ?? 0) - Number(a.createdAt?.nanoseconds ?? 0) ||
      a.id.localeCompare(b.id));
  if (!events.length) {
    showPlaceholder(historyBody, "No close history for this month.", 5);
    return;
  }
  historyBody.replaceChildren();
  for (const event of events) {
    const row = document.createElement("tr");
    for (const value of [stampText(event.createdAt), event.action, event.version, event.actorName, event.reason || "—"]) {
      appendCell(row, value);
    }
    historyBody.appendChild(row);
  }
}

async function loadMonth() {
  const activeLoad = ++loadId;
  const month = monthInput.value;
  period = null;
  reviewedSources = null;
  openingConfirmed.checked = false;
  confirmation.hidden = true;
  closeButton.disabled = true;
  reopenButton.hidden = true;
  stateLabel.textContent = "";
  baselineLabel.textContent = "";
  periodSummary.textContent = "";
  document.getElementById("closedLedgerDetails")?.replaceChildren();
  showPlaceholder(rows, "Loading monthly records…", 7);
  showPlaceholder(historyBody, "Loading close history…", 5);
  if (!isValidCloseMonth(month)) {
    showPlaceholder(rows, "Choose a valid accounting month.", 7);
    showPlaceholder(historyBody, "Choose a month to load its history.", 5);
    return;
  }
  try {
    const sources = await store.read();
    if (activeLoad !== loadId) return;
    const progress = reviewMonthState(month, sources.monthlyCloses, sources.monthlyCloseControl);
    baselineLabel.textContent = progress.baselineMonth
      ? "Closing starts in " + progress.baselineMonth + "."
      : "Closing and reopening require a baseline provisioned by a trusted operator.";
    if (progress.state?.status === "closed") {
      period = { ...progress, month };
      const state = progress.state;
      stateLabel.textContent = "Closed · version " + state.version + " · " + stampText(state.closedAt) +
        " by " + (state.closedByName || "manager");
      renderCommitted(state);
      summarize(state.periodSummary, state.totals, committedCentsText);
      renderClosedLedger(sources, month);
      reopenButton.hidden = actor.role !== "admin";
      reopenButton.disabled = busy || actor.role !== "admin" || Boolean(progress.reopenBlock);
      if (progress.reopenBlock) stateLabel.textContent += " · " + progress.reopenBlock;
    } else if (!progress.baselineMonth || month < progress.baselineMonth) {
      stateLabel.textContent = progress.closeBlock;
      showPlaceholder(rows, "Monthly Close is unavailable for this month.", 7);
    } else {
      period = prepareMonthlyClose(month, sources);
      reviewedSources = sources;
      stateLabel.textContent = period.closeBlock || (period.state
        ? "Reopened · version " + period.state.version
        : "Open · review and confirm the balances and charges.");
      renderReview(period.members);
      confirmation.hidden = false;
      recalculate();
    }
  } catch (error) {
    if (activeLoad !== loadId) return;
    period = null;
    showPlaceholder(rows, "Monthly Close cannot proceed until the source data is available and valid.", 7);
    showStatus(error.message, "danger");
  }
  try {
    await loadHistory(month, activeLoad);
  } catch (error) {
    if (activeLoad === loadId) showPlaceholder(historyBody, "Unable to load close history.", 5);
  }
}

async function runAction(action) {
  if (busy) return;
  busy = true;
  monthInput.disabled = closeButton.disabled = reopenButton.disabled = true;
  try {
    const message = await action();
    await loadMonth();
    showStatus(message, "success");
  } catch (error) {
    period = null;
    openingConfirmed.checked = false;
    stateLabel.textContent = "Review is out of date. Reload the month before retrying.";
    showStatus(error.message, "danger");
  } finally {
    busy = false;
    monthInput.disabled = false;
    reopenButton.disabled = !period || Boolean(period.reopenBlock);
    recalculate();
  }
}

async function closeMonth() {
  if (!period || !reviewedSources || closeButton.disabled || !openingConfirmed.checked) return;
  const { month } = period;
  const reviewed = reviewedSources;
  await runAction(async () => {
    const entries = collectEntries();
    const eventId = crypto.randomUUID();
    await store.transact((sources) => closeWrites({ month, reviewed, entries, actor, eventId }, sources));
    return "Month closed. The snapshot and carry-forward balances are saved.";
  });
}

async function reopenMonth() {
  if (busy || period?.state?.status !== "closed" || period.reopenBlock) return;
  const { month, state: reviewed } = period;
  const reason = window.prompt("Enter the reason for reopening this month (required):")?.trim();
  if (!reason) return;
  if (reason.length < 8 || reason.length > 500) {
    showStatus("The reopen reason must be between 8 and 500 characters.", "warning");
    return;
  }
  await runAction(async () => {
    const eventId = crypto.randomUUID();
    await store.transact((sources) => reopenWrites({ month, reviewed, reason, actor, eventId }, sources),
      { lifecycleOnly: true });
    return "Month reopened. The prior snapshot is available in the close history.";
  });
}

async function initialize(user) {
  if (!user) {
    window.location.href = "../../login.html";
    return;
  }
  const profile = (await getDoc(doc(db, "users", user.uid))).data();
  if (!user.emailVerified || !profile?.messId || !["manager", "admin"].includes(profile.role) ||
    !["active", "Active", undefined].includes(profile.status)) {
    throw new Error("Monthly Close requires an active, verified mess manager or admin.");
  }
  messId = profile.messId;
  actor = { uid: user.uid, name: (profile.username || profile.name || user.email || user.uid).trim().slice(0, 120), role: profile.role };
  store = monthlyCloseStore({ projectId: app.options.projectId, messId, getToken: () => user.getIdToken() });
  monthInput.max = accountingMonth();
  monthInput.value = accountingMonth();
  monthInput.addEventListener("change", () => {
    statusBox.classList.add("d-none");
    loadMonth();
  });
  document.getElementById("reloadMonth").addEventListener("click", () => {
    if (busy) return;
    statusBox.classList.add("d-none");
    loadMonth();
  });
  openingConfirmed.addEventListener("change", recalculate);
  closeButton.addEventListener("click", closeMonth);
  reopenButton.addEventListener("click", reopenMonth);
  await loadMonth();
}

onAuthStateChanged(auth, (user) => {
  initialize(user).catch((error) => showStatus(error.message, "danger"));
}, (error) => showStatus(error.message, "danger"));
