import { isValidMealDate, mealUnitsFromRecord } from "./meal-helpers.mjs";
import { makeFundTransactionId } from "./fund-helpers.mjs";

const MONTH_PATTERN = /^(19\d{2}|[2-9]\d{3})-(0[1-9]|1[0-2])$/;
const MAX_CENTS = BigInt(Number.MAX_SAFE_INTEGER);
const knownUnpaid = new Set(["PENDING", "UNPAID", "FAILED", "VOID", "CANCELLED", "CANCELED", "REFUNDED"]);
const accountingCalendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit"
});

export function isValidCloseMonth(value) {
  return typeof value === "string" && MONTH_PATTERN.test(value);
}

export function accountingMonth(now = new Date()) {
  const parts = accountingCalendar.formatToParts(now);
  return parts.find(({ type }) => type === "year").value + "-" +
    parts.find(({ type }) => type === "month").value;
}

function previousMonth(month) {
  const [year, number] = month.split("-").map(Number);
  return number === 1 ? (year - 1) + "-12" : year + "-" + String(number - 1).padStart(2, "0");
}

function safeNumber(cents, label) {
  if (cents > MAX_CENTS) throw new Error(label + " is outside the supported range.");
  return Number(cents);
}

export function amountToCents(value, label = "Amount") {
  const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text)) {
    throw new Error(label + " must be a non-negative amount with up to two decimal places.");
  }
  const [whole, fraction = ""] = text.split(".");
  return safeNumber(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0")), label);
}

function balanceCents(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(label + " must be a non-negative safe integer number of cents.");
  }
  return value;
}

function decimalText(value, localized) {
  const whole = value / 100n;
  const fraction = String(value % 100n).padStart(2, "0");
  return (localized ? whole.toLocaleString() : String(whole)) + "." + fraction;
}

export function centsToDecimal(cents, localized = false) {
  return decimalText(BigInt(balanceCents(cents, "Amount")), localized);
}

export function committedCentsText(cents) {
  if (typeof cents !== "bigint" && !Number.isInteger(cents)) return "Invalid stored amount";
  const value = BigInt(cents);
  return value < 0n ? "−" + decimalText(-value, true) : decimalText(value, true);
}

function addCents(left, right, label) {
  return safeNumber(BigInt(left) + BigInt(right), label);
}

export function calculateMemberCarryForward(member) {
  const net = BigInt(balanceCents(member.openingDueCents, "Opening due"))
    - BigInt(balanceCents(member.openingCreditCents, "Opening credit"))
    + BigInt(balanceCents(member.confirmedChargeCents, "Confirmed charge"))
    - BigInt(balanceCents(member.periodDepositCents, "Period deposits"));
  return {
    closingDueCents: net > 0n ? safeNumber(net, "Closing due") : 0,
    closingCreditCents: net < 0n ? safeNumber(-net, "Closing credit") : 0
  };
}

export function calculateCloseTotals(members) {
  const totals = {
    openingDueCents: 0, openingCreditCents: 0, confirmedChargeCents: 0,
    periodDepositCents: 0, closingDueCents: 0, closingCreditCents: 0
  };
  for (const row of members) {
    for (const key of Object.keys(totals)) {
      totals[key] = addCents(totals[key], balanceCents(row[key], key), "Total " + key);
    }
  }
  return totals;
}

function normalizedName(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function recordMonth(data, label, needsDate = false) {
  const periods = [];
  if (Object.hasOwn(data, "date")) {
    if (!isValidMealDate(data.date)) throw new Error(label + " has an invalid date.");
    periods.push(data.date.slice(0, 7));
  } else if (needsDate) {
    throw new Error(label + " is missing its date.");
  }
  for (const key of ["month", "billingMonth"]) {
    if (Object.hasOwn(data, key)) {
      if (!isValidCloseMonth(data[key])) throw new Error(label + " has an invalid " + key + ".");
      periods.push(data[key]);
    }
  }
  if (!periods.length || new Set(periods).size !== 1) {
    throw new Error(label + " has a missing or conflicting accounting period.");
  }
  return periods[0];
}

function storedAmount(data, label) {
  const cents = Object.hasOwn(data, "amountCents")
    ? balanceCents(data.amountCents, label) : amountToCents(data.amount, label);
  if (Object.hasOwn(data, "amount") && amountToCents(data.amount, label) !== cents) {
    throw new Error(label + " has conflicting amounts.");
  }
  if (cents === 0) throw new Error(label + " must be positive.");
  return cents;
}

function resolveMember(data, memberById, membersByName, label) {
  if (Object.hasOwn(data, "memberId") && data.memberId !== "") {
    if (memberById.has(data.memberId)) return data.memberId;
    throw new Error(label + " references an unknown member ID.");
  }
  const ids = membersByName.get(normalizedName(data.member));
  if (ids?.length !== 1) throw new Error(label + " cannot be matched to exactly one member.");
  return ids[0];
}

function receiptKeys(data) {
  const keys = [normalizedName(data.trxId), normalizedName(data.receiptNo).replace(/^rct-/, "")];
  const fundId = normalizedName(data.fundTransactionId);
  if (fundId) keys.push(fundId.replace(/^member_deposit__/, ""));
  return new Set(keys.filter(Boolean));
}

function baselineMonthFrom(records) {
  const record = records.find(({ id }) => id === "sequence")?.data;
  if (!record || !isValidCloseMonth(record.baselineMonth) ||
    typeof record.initializedAt !== "string" || !Number.isFinite(Date.parse(record.initializedAt)) ||
    typeof record.initializedBy !== "string" || !record.initializedBy.trim()) return null;
  return record.baselineMonth;
}

export function reviewMonthState(month, records, baselineRecords = [], now = new Date()) {
  if (!isValidCloseMonth(month)) throw new Error("Choose a valid accounting month.");
  const baselineMonth = baselineMonthFrom(baselineRecords);
  const states = new Map(records.map(({ id, data }) => [id, data]));
  const state = states.get(month) ?? null;
  const priorMonth = previousMonth(month);
  const previous = states.get(priorMonth) ?? null;
  const laterClosed = records.some(({ id, data }) => id > month && data.status === "closed");
  const earlier = records.filter(({ id }) => id < month);
  const priorClose = previous?.status === "closed" ? previous : null;
  const baselineBlock = !baselineMonth ? "Monthly Close is waiting for a trusted baseline."
    : month < baselineMonth ? "This month is before the approved starting month (" + baselineMonth + ")." : "";
  let closeBlock = "";
  if (baselineBlock) closeBlock = baselineBlock;
  else if (state?.status === "closed") closeBlock = "This month is already closed.";
  else if (state && (state.status !== "reopened" || !Number.isSafeInteger(state.version) || state.version < 1)) {
    closeBlock = "This month has an invalid close state.";
  }
  else if (month >= accountingMonth(now)) closeBlock = "Only completed accounting months can close.";
  else if (laterClosed) closeBlock = "Reopen later closed months first.";
  else if (earlier.some(({ data }) => data.status !== "closed")) closeBlock = "Close earlier reopened months first.";
  else if (month > baselineMonth && !priorClose) closeBlock = "Close the immediately preceding month (" + priorMonth + ") first.";
  else if (month === baselineMonth && earlier.length) closeBlock = "History before the approved starting month requires operator review.";
  else if (priorClose && (typeof priorClose.eventId !== "string" || !priorClose.eventId || !Array.isArray(priorClose.members))) {
    closeBlock = "The previous month is missing its snapshot or close event reference.";
  }
  return { state, priorClose, baselineMonth, closeBlock,
    reopenBlock: baselineBlock || (laterClosed ? "Reopen later closed months first." : "") };
}

export function prepareMonthlyClose(month, sources, now) {
  const period = reviewMonthState(month, sources.monthlyCloses, sources.monthlyCloseControl, now);
  const memberById = new Map(sources.members.map(({ id, data }) => [id, data]));
  const membersByName = new Map();
  const carried = new Map();
  for (const row of period.priorClose?.members ?? []) {
    if (typeof row.memberId !== "string" || !row.memberId || carried.has(row.memberId)) {
      throw new Error("The previous snapshot has missing or duplicate member IDs.");
    }
    carried.set(row.memberId, row);
  }
  for (const [id, data] of memberById) {
    const name = normalizedName(data.name);
    if (!id || !name) throw new Error("Member " + id + " is missing a name or ID.");
    if (!membersByName.has(name)) membersByName.set(name, []);
    membersByName.get(name).push(id);
  }
  const paidRecords = [];
  const receiptCounts = new Map();
  for (const { id, data } of sources.deposits) {
    const label = "Deposit " + id;
    const depositMonth = recordMonth(data, label);
    const status = typeof data.status === "string" ? data.status.trim().toUpperCase() : "";
    if (knownUnpaid.has(status)) continue;
    if (status !== "PAID") {
      if (depositMonth === month) throw new Error(label + " has an invalid payment status.");
      continue;
    }
    const keys = receiptKeys(data);
    for (const key of keys) receiptCounts.set(key, (receiptCounts.get(key) ?? 0) + 1);
    if (depositMonth === month) paidRecords.push({ data, id, keys });
  }
  const allocation = new Map();
  for (const { data, id, keys } of paidRecords) {
    const label = "Deposit " + id;
    if (!keys.size) throw new Error(label + " is missing a receipt or transaction reference.");
    if (Object.hasOwn(data, "fundTransactionId") && (
      data.fundTransactionId !== id ||
      typeof data.trxId !== "string" || !/^[a-z0-9][a-z0-9._-]{2,79}$/.test(data.trxId) ||
      makeFundTransactionId("member_deposit", data.trxId) !== id || data.receiptNo !== "RCT-" + data.trxId
    )) {
      throw new Error(label + " has inconsistent Fund receipt identifiers.");
    }
    if ([...keys].some((key) => receiptCounts.get(key) > 1)) {
      throw new Error(label + " shares a receipt or transaction reference. Resolve the duplicate before closing.");
    }
    const memberId = resolveMember(data, memberById, membersByName, label);
    allocation.set(memberId, addCents(allocation.get(memberId) ?? 0, storedAmount(data, label), "Paid deposits"));
  }
  const members = [...memberById].map(([memberId, data]) => {
    const prior = carried.get(memberId);
    return {
      memberId, name: data.name.trim(),
      openingDueCents: prior ? balanceCents(prior.closingDueCents, "Prior due") : null,
      openingCreditCents: prior ? balanceCents(prior.closingCreditCents, "Prior credit") : null,
      periodDepositCents: allocation.get(memberId) ?? 0
    };
  });
  const periodSummary = { mealRecordCount: 0, mealUnitsMilli: 0, activeExpenseCount: 0, expenseCents: 0 };
  const mealDays = new Set();
  for (const { id, data } of sources.meals) {
    const label = "Meal " + id;
    if (recordMonth(data, label, true) !== month) continue;
    const memberId = resolveMember(data, memberById, membersByName, label);
    const key = JSON.stringify([memberId, data.date]);
    if (mealDays.has(key)) throw new Error(label + " duplicates a member's meal record for this day.");
    mealDays.add(key);
    const record = Object.hasOwn(data, "total") ? data : { ...data, total: data.meals };
    for (const key of ["total", "breakfast", "lunch", "dinner", "guestMeals", "guestMeal"]) {
      if (record[key] !== undefined && typeof record[key] !== "number" &&
        !(typeof record[key] === "string" && /^\d+(?:\.\d{1,3})?$/.test(record[key].trim()))) {
        throw new Error(label + " has an invalid " + key + ".");
      }
    }
    let units;
    try {
      units = mealUnitsFromRecord(record);
    } catch (error) {
      throw new Error(label + " is invalid. " + error.message, { cause: error });
    }
    periodSummary.mealUnitsMilli = addCents(periodSummary.mealUnitsMilli, units, "Meal units");
    periodSummary.mealRecordCount++;
  }
  for (const { id, data } of sources.expenses) {
    if (data.status === "void" || recordMonth(data, "Expense " + id) !== month) continue;
    periodSummary.expenseCents = addCents(periodSummary.expenseCents, storedAmount(data, "Expense " + id), "Expense total");
    periodSummary.activeExpenseCount++;
  }
  return {
    ...period, month, members, periodSummary,
    previousCloseId: period.priorClose?.eventId ?? null,
    closeBlock: period.closeBlock || (members.length < 1 || members.length > 100
      ? "Monthly Close requires between 1 and 100 members." : "")
  };
}

export function buildMonthlyCloseSnapshot({ period, entries, version, actor }) {
  if (period.closeBlock) throw new Error(period.closeBlock);
  if (!Number.isSafeInteger(version) || version < 1) throw new Error("Close version is invalid.");
  if (typeof actor.uid !== "string" || !actor.uid || !actor.name?.trim()) {
    throw new Error("A signed-in manager is required to close this month.");
  }
  const byId = new Map(entries.map((entry) => [entry.memberId, entry]));
  if (entries.length !== period.members.length || byId.size !== entries.length) {
    throw new Error("Confirm balances for every current member.");
  }
  const members = period.members.map((member) => {
    const entry = byId.get(member.memberId);
    if (!entry) throw new Error("A confirmed member is missing.");
    const row = {
      memberId: member.memberId, memberName: member.name,
      openingDueCents: member.openingDueCents ?? entry.openingDueCents,
      openingCreditCents: member.openingCreditCents ?? entry.openingCreditCents,
      confirmedChargeCents: entry.confirmedChargeCents,
      periodDepositCents: member.periodDepositCents
    };
    return { ...row, ...calculateMemberCarryForward(row) };
  });
  return {
    month: period.month, version, status: "closed", previousCloseId: period.previousCloseId,
    closedBy: actor.uid, closedByName: actor.name, members, totals: calculateCloseTotals(members),
    periodSummary: period.periodSummary
  };
}

export function assertReopenState(reviewed, current) {
  if (
    current.state?.status !== "closed" || current.state.version !== reviewed.version ||
    current.state.eventId !== reviewed.eventId || current.reopenBlock
  ) {
    throw new Error("The closed version or period order changed. Reload and review the month before reopening.");
  }
}

export function assertReviewedSources(reviewed, live) {
  for (const name of Object.keys(reviewed)) {
    const before = new Map(reviewed[name].map(({ id, updateTime }) => [id, updateTime]));
    if (before.size !== live[name].length || live[name].some(({ id, updateTime }) =>
      !updateTime || before.get(id) !== updateTime
    )) {
      throw new Error("Monthly Close source data changed. Reload and confirm the balances and charges again.");
    }
  }
}
