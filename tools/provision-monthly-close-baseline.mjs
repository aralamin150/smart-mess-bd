import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { accountingMonth, isValidCloseMonth } from "../assets/js/monthly-close-helpers.mjs";
import { decodeFields } from "../assets/js/monthly-close-store.mjs";

const closeFields = ["month", "version", "previousCloseId", "closedBy", "closedByName", "members", "totals", "periodSummary"];
const eventId = /^[A-Za-z0-9_-]{1,120}$/;

function nextMonth(month) {
  const [year, number] = month.split("-").map(Number);
  return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, "0")}`;
}

function instant(timestamp) {
  const parts = typeof timestamp === "string" && /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(timestamp);
  if (!parts) return null;
  const milliseconds = Date.parse(`${parts[1]}Z`);
  if (!Number.isFinite(milliseconds) || new Date(milliseconds).toISOString().slice(0, 19) !== parts[1]) return null;
  return BigInt(milliseconds) * 1000000n + BigInt((parts[2] ?? "").padEnd(9, "0"));
}

function lastEventMatches(state, latest) {
  const { close, reopen } = latest;
  if (state.eventId !== close.id || state.version !== close.data.version ||
      instant(state.closedAt) !== close.time || closeFields.some((key) => !isDeepStrictEqual(state[key], close.data.snapshot[key]))) {
    return false;
  }
  if (reopen) {
    return state.lastEventId === reopen.id && instant(state.reopenedAt) === reopen.time &&
      state.reopenedBy === reopen.data.actorUid && state.reopenReason === reopen.data.reason;
  }
  return !["lastEventId", "reopenedAt", "reopenedBy", "reopenReason"].some((key) => Object.hasOwn(state, key));
}

export function validateMonthlyCloseHistory({ baselineMonth, states, events }) {
  const issues = [];
  const stateByMonth = new Map();
  const eventIds = new Set();
  const timeline = [];
  if (!isValidCloseMonth(baselineMonth)) return ["Invalid proposed baseline month."];

  for (const { id, data } of states) {
    if (!isValidCloseMonth(id) || id !== data.month || id < baselineMonth || stateByMonth.has(id)) {
      issues.push(`State ${id} has a duplicate, invalid or pre-baseline month.`);
      continue;
    }
    stateByMonth.set(id, data);
    if (!Number.isSafeInteger(data.version) || data.version < 1 || !["closed", "reopened"].includes(data.status)) {
      issues.push(`State ${id} has an invalid version or status.`);
    }
  }

  for (const { id, data } of events) {
    const time = instant(data.createdAt);
    if (typeof id !== "string" || !eventId.test(id) || eventIds.has(id) || !stateByMonth.has(data.month)) {
      issues.push(`Event ${id} is orphaned, duplicated or has an invalid ID.`);
      continue;
    }
    eventIds.add(id);
    if (time === null || !Number.isSafeInteger(data.version) || data.version < 1 ||
        !["manager", "admin"].includes(data.actorRole) || typeof data.actorUid !== "string" || !data.actorUid ||
        typeof data.actorName !== "string" || !data.actorName.trim()) {
      issues.push(`Event ${id} has invalid time, version or actor metadata.`);
      continue;
    }
    if (data.action === "close") {
      const snapshot = data.snapshot;
      if (!snapshot || data.reason !== null || snapshot.month !== data.month || snapshot.version !== data.version ||
          snapshot.status !== "closed" || snapshot.closedBy !== data.actorUid || snapshot.closedByName !== data.actorName ||
          !Array.isArray(snapshot.members) || !snapshot.totals || !snapshot.periodSummary ||
          !Object.hasOwn(snapshot, "previousCloseId") || data.month >= accountingMonth(new Date(Number(time / 1000000n)))) {
        issues.push(`Event ${id} has a conflicting close snapshot.`);
        continue;
      }
    } else if (data.action !== "reopen" || Object.hasOwn(data, "snapshot") ||
        typeof data.reason !== "string" || data.reason.trim().length < 8 || data.reason.length > 500) {
      issues.push(`Event ${id} has an invalid action or reopen reason.`);
      continue;
    }
    timeline.push({ id, data, time });
  }

  timeline.sort((left, right) => left.time < right.time ? -1 : left.time > right.time ? 1 : left.id.localeCompare(right.id));
  const history = new Map();
  const closed = [];
  let lastTime = null;
  for (const event of timeline) {
    const { id, data, time } = event;
    if (time === lastTime) issues.push(`Event ${id} shares a timestamp with another transition. The order needs review.`);
    lastTime = time;
    const prior = closed.at(-1);
    const entry = history.get(data.month);
    if (data.action === "close") {
      const expectedMonth = prior ? nextMonth(prior.data.month) : baselineMonth;
      const expectedVersion = (entry?.close.data.version ?? 0) + 1;
      if (data.month !== expectedMonth || data.version !== expectedVersion || (entry && !entry.isReopened) ||
          data.snapshot.previousCloseId !== (prior?.id ?? null)) {
        issues.push(`Event ${id} breaks the month sequence, predecessor link or close version sequence.`);
        continue;
      }
      history.set(data.month, { close: event, reopen: entry?.reopen, isReopened: false });
      closed.push(event);
    } else {
      if (prior?.data.month !== data.month || prior.data.version !== data.version) {
        issues.push(`Event ${id} does not reopen the final closed month at its current version.`);
        continue;
      }
      history.set(data.month, { ...entry, reopen: event, isReopened: true });
      closed.pop();
    }
  }

  let expectedMonth = baselineMonth;
  let reachedReopened = false;
  for (const [month, state] of [...stateByMonth].sort(([a], [b]) => a.localeCompare(b))) {
    if (month !== expectedMonth) issues.push(`State ${month} leaves a gap at ${expectedMonth}.`);
    expectedMonth = nextMonth(month);
    if (reachedReopened && state.status === "closed") issues.push(`State ${month} is closed after a reopened month.`);
    reachedReopened ||= state.status === "reopened";
    const latest = history.get(month);
    const status = latest?.isReopened ? "reopened" : "closed";
    const lastAction = latest?.isReopened ? "reopen" : "close";
    if (!latest || state.status !== status || state.lastAction !== lastAction || !lastEventMatches(state, latest)) {
      issues.push(`State ${month} conflicts with its linked close or reopen events.`);
    }
  }
  return issues;
}

async function readOperatorToken() {
  if (process.stdin.isTTY) throw new Error("Pipe a Google Cloud OAuth access token into stdin from the trusted operator account.");
  let value = "";
  for await (const chunk of process.stdin) {
    value += chunk;
    if (value.length > 8192) throw new Error("Invalid operator token input.");
  }
  const token = value.trim();
  if (!token || /\s/.test(token)) {
    throw new Error("A Google Cloud OAuth access token is required.");
  }
  return token;
}

export async function provisionBaseline({ project, mess, baseline, operator, apply = false, token }, fetchRequest = fetch) {
  if (typeof project !== "string" || typeof mess !== "string" || typeof operator !== "string" ||
      !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project) || !/^[A-Za-z0-9_-]{1,128}$/.test(mess) ||
      !isValidCloseMonth(baseline) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(operator)) {
    throw new Error("Specify --project, --mess, --baseline (YYYY-MM) and --operator (Google IAM principal email).");
  }
  const endpoint = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;
  const messPath = `/messes/${mess}`;
  const root = `projects/${project}/databases/(default)/documents${messPath}`;
  const control = `${root}/monthlyCloseControl/sequence`;
  const report = { project, mess, baseline, operator, action: apply ? "apply" : "review", issues: [], created: false };

  async function request(path, body) {
    const response = await fetchRequest(endpoint + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await response.json();
    if (!response.ok || data.error || (Array.isArray(data) && data.some((row) => row.error))) {
      throw new Error(`Firestore ${path} failed (${data.error?.status ?? response.status}). Review the baseline before retrying.`);
    }
    return data;
  }

  const { transaction } = await request(":beginTransaction", { options: apply ? { readWrite: {} } : { readOnly: {} } });
  if (!transaction) throw new Error("Firestore did not start an operator transaction.");
  try {
    const documents = await request(":batchGet", { documents: [root, control], transaction });
    if (!Array.isArray(documents) || !documents.some((row) => row.found?.name === root)) {
      report.issues.push("The specified Mess does not exist or its root document could not be verified.");
    }
    if (!Array.isArray(documents) || !documents.some((row) => row.missing === control)) {
      report.issues.push("The baseline already exists or its absence could not be verified.");
    }
    if (report.issues.length) return report;

    async function readHistory(collectionId) {
      const rows = await request(`${messPath}:runQuery`, { transaction, structuredQuery: { from: [{ collectionId }] } });
      const prefix = `${root}/${collectionId}/`;
      if (!Array.isArray(rows) || !rows.length || !rows.some((row) => row.readTime)) {
        throw new Error(`Firestore did not complete the ${collectionId} query.`);
      }
      return rows.filter((row) => row.document).map(({ document }) => {
        if (!document.name?.startsWith(prefix)) throw new Error(`Unexpected ${collectionId} document path.`);
        return { id: document.name.slice(prefix.length), data: decodeFields(document.fields) };
      });
    }

    const states = await readHistory("monthlyCloses");
    const events = await readHistory("monthlyCloseEvents");
    report.states = states.length;
    report.events = events.length;
    report.issues = validateMonthlyCloseHistory({ baselineMonth: baseline, states, events });
    if (report.issues.length || !apply) return report;
    await request(":commit", { transaction, writes: [{
      update: { name: control, fields: { baselineMonth: { stringValue: baseline }, initializedBy: { stringValue: operator } } },
      currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: "initializedAt", setToServerValue: "REQUEST_TIME" }]
    }] });
    report.created = true;
    return report;
  } finally {
    if (!report.created) await request(":rollback", { transaction }).catch(() => {});
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    project: { type: "string" }, mess: { type: "string" }, baseline: { type: "string" },
    operator: { type: "string" }, apply: { type: "boolean" }, help: { type: "boolean" }
  } });
  if (values.help) {
    process.stdout.write("Pipe an authorized Google Cloud OAuth access token into stdin.\n" +
      "node tools/provision-monthly-close-baseline.mjs --project PROJECT --mess MESS --baseline YYYY-MM --operator EMAIL [--apply]\n" +
      "The default is review-only. Use --apply only after the reviewed baseline and fail-closed Rules rollout are approved.\n");
    return;
  }
  if (!values.project || !values.mess || !values.baseline || !values.operator) {
    throw new Error("Specify --project, --mess, --baseline and --operator, or run with --help.");
  }
  const report = await provisionBaseline({ ...values, token: await readOperatorToken() });
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (report.issues.length) process.exitCode = 2;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    process.stderr.write(error.message + "\n");
    process.exitCode = 1;
  });
}
