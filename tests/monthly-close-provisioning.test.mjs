import assert from "node:assert/strict";
import test from "node:test";
import { provisionBaseline, validateMonthlyCloseHistory } from "../tools/provision-monthly-close-baseline.mjs";

const may = "2025-05";
const june = "2025-06";

function historyFixture() {
  const timeline = { baselineMonth: may, states: [], events: [] };
  const states = new Map();
  const timestamp = () => `2025-08-01T00:00:${String(timeline.events.length).padStart(2, "0")}.000000001Z`;
  return {
    timeline,
    close(month, previousCloseId = null) {
      const previous = states.get(month);
      const version = (previous?.data.version ?? 0) + 1;
      const id = `${month}-close-${version}`;
      const createdAt = timestamp();
      const snapshot = {
        month, version, status: "closed", previousCloseId, closedBy: "manager", closedByName: "Manager",
        members: [{ memberId: "member-one", openingDueCents: 0 }], totals: { openingDueCents: 0 }, periodSummary: {}
      };
      timeline.events.push({ id, data: {
        action: "close", month, version, actorUid: "manager", actorName: "Manager", actorRole: "manager",
        createdAt, reason: null, snapshot: structuredClone(snapshot)
      } });
      states.set(month, { id: month, data: {
        ...previous?.data, ...snapshot, eventId: id, closedAt: createdAt, lastAction: "close"
      } });
      timeline.states = [...states.values()];
      return id;
    },
    reopen(month) {
      const current = states.get(month);
      const version = current.data.version;
      const id = `${month}-reopen-${version}`;
      const createdAt = timestamp();
      const reason = "Reconciliation correction";
      timeline.events.push({ id, data: {
        action: "reopen", month, version, actorUid: "manager", actorName: "Manager", actorRole: "manager",
        createdAt, reason
      } });
      Object.assign(current.data, {
        status: "reopened", lastAction: "reopen", lastEventId: id, reopenedAt: createdAt,
        reopenedBy: "manager", reopenReason: reason
      });
    }
  };
}

test("operator history verifier accepts an empty Mess and a contiguous closed prefix with a reopened suffix", () => {
  const history = historyFixture();
  assert.deepEqual(validateMonthlyCloseHistory(history.timeline), []);
  history.close(june, history.close(may));
  history.reopen(june);
  const before = structuredClone(history.timeline);
  assert.deepEqual(validateMonthlyCloseHistory(history.timeline), []);
  assert.deepEqual(history.timeline, before);
});

test("operator verifier accepts multiple reopen/re-close cycles and preserves the earlier versions", () => {
  const history = historyFixture();
  history.close(june, history.close(may));
  for (let version = 2; version <= 3; version++) {
    history.reopen(june);
    history.reopen(may);
    assert.deepEqual(validateMonthlyCloseHistory(history.timeline), []);
    history.close(june, history.close(may));
    assert.equal(history.timeline.states[0].data.version, version);
    assert.deepEqual(validateMonthlyCloseHistory(history.timeline), []);
  }
  assert.deepEqual(history.timeline.events.filter(({ data }) => data.month === may).map(({ data }) => data.version), [1, 1, 2, 2, 3]);
});

test("operator verifier rejects history before baseline, a month gap and reopening ahead of a later close", () => {
  const history = historyFixture();
  history.close("2025-07", history.close(may));
  assert.match(validateMonthlyCloseHistory(history.timeline).join("\n"), /gap at 2025-06/);
  assert.match(validateMonthlyCloseHistory({ ...history.timeline, baselineMonth: june }).join("\n"), /pre-baseline month/);
  const outOfOrder = historyFixture();
  outOfOrder.close(june, outOfOrder.close(may));
  outOfOrder.reopen(may);
  const issues = validateMonthlyCloseHistory(outOfOrder.timeline).join("\n");
  assert.match(issues, /does not reopen the final closed month/);
  assert.match(issues, /closed after a reopened month/);
});

test("operator verifier refuses orphaned and conflicting events, broken links and mismatched snapshots", () => {
  const history = historyFixture();
  history.close(june, history.close(may));
  const original = history.timeline.events[0];
  const orphan = { id: "orphan", data: { ...original.data, month: "2025-08" } };
  assert.match(validateMonthlyCloseHistory({ ...history.timeline, events: [...history.timeline.events, orphan] }).join("\n"), /orphaned/);
  const conflict = { id: "conflict", data: { ...original.data, createdAt: "2025-08-01T00:00:59Z" } };
  assert.match(validateMonthlyCloseHistory({ ...history.timeline, events: [...history.timeline.events, conflict] }).join("\n"), /breaks the month sequence/);
  history.timeline.events[1].data.snapshot.previousCloseId = "wrong-close";
  assert.match(validateMonthlyCloseHistory(history.timeline).join("\n"), /predecessor link/);
  history.timeline.events[1].data.snapshot.previousCloseId = original.id;
  history.timeline.states[0].data.version = 2;
  assert.match(validateMonthlyCloseHistory(history.timeline).join("\n"), /conflicts with its linked close or reopen events/);
  history.timeline.states[0].data.version = 1;
  history.timeline.states[0].data.members[0].openingDueCents = 1;
  assert.match(validateMonthlyCloseHistory(history.timeline).join("\n"), /conflicts with its linked close or reopen events/);
});

const args = { project: "demo-smart-mess", mess: "synthetic-mess", baseline: may,
  operator: "operator@example.test", token: "synthetic-token" };

function operatorTransport({ alreadyCreated = false, orphaned = false } = {}) {
  const requests = [];
  const mockFetch = async (url, options) => {
    const body = JSON.parse(options.body);
    const route = url.split(":").at(-1);
    requests.push({ route, body });
    const time = "2025-08-01T00:00:00Z";
    let result;
    if (route === "beginTransaction") result = { transaction: "operator-transaction" };
    else if (route === "batchGet") {
      const [root, control] = body.documents;
      result = [{ found: { name: root } }, alreadyCreated ? { found: { name: control } } : { missing: control }];
    } else if (route === "runQuery") {
      result = [{ readTime: time }];
      if (orphaned && body.structuredQuery.from[0].collectionId === "monthlyCloseEvents") {
        result.push({ readTime: time, document: {
          name: `projects/${args.project}/databases/(default)/documents/messes/${args.mess}/monthlyCloseEvents/orphan`,
          fields: { month: { stringValue: may } }
        } });
      }
    } else result = {};
    return { ok: true, json: async () => result };
  };
  return { requests, mockFetch };
}

test("operator review makes no writes and apply refuses an existing baseline or orphaned history", async () => {
  const review = operatorTransport();
  assert.equal((await provisionBaseline(args, review.mockFetch)).created, false);
  assert.deepEqual(review.requests.map(({ route }) => route), ["beginTransaction", "batchGet", "runQuery", "runQuery", "rollback"]);
  for (const fixture of [{ alreadyCreated: true }, { orphaned: true }]) {
    const transport = operatorTransport(fixture);
    const result = await provisionBaseline({ ...args, apply: true }, transport.mockFetch);
    assert.equal(result.created, false);
    assert.ok(result.issues.length > 0);
    assert.ok(!transport.requests.some(({ route }) => route === "commit"));
  }
});

test("operator apply uses a single create-only baseline write in the same transaction as the history review", async () => {
  const { requests, mockFetch } = operatorTransport();
  const result = await provisionBaseline({ ...args, apply: true }, mockFetch);
  assert.equal(result.created, true);
  assert.deepEqual(requests.slice(1).map(({ body }) => body.transaction), Array(4).fill("operator-transaction"));
  const [{ update, currentDocument, updateTransforms }] = requests.at(-1).body.writes;
  assert.equal(requests.at(-1).body.writes.length, 1);
  assert.match(update.name, /\/monthlyCloseControl\/sequence$/);
  assert.deepEqual(currentDocument, { exists: false });
  assert.deepEqual(Object.keys(update.fields).sort(), ["baselineMonth", "initializedBy"]);
  assert.deepEqual(updateTransforms, [{ fieldPath: "initializedAt", setToServerValue: "REQUEST_TIME" }]);
});
