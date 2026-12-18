import { assertReopenState, assertReviewedSources, buildMonthlyCloseSnapshot,
  prepareMonthlyClose, reviewMonthState } from "./monthly-close-helpers.mjs";

const financialCollections = ["members", "meals", "expenses", "deposits", "monthlyCloses"];

export function closeWrites({ month, reviewed, entries, actor, eventId }, sources) {
  assertReviewedSources(reviewed, sources);
  const live = prepareMonthlyClose(month, sources);
  const snapshot = buildMonthlyCloseSnapshot({ period: live, entries, version: (live.state?.version ?? 0) + 1, actor });
  return [
    { collection: "monthlyCloses", id: month, stamp: "closedAt", update: live.state !== null,
      data: { ...snapshot, eventId, lastAction: "close" } },
    { collection: "monthlyCloseEvents", id: eventId, stamp: "createdAt", update: false,
      data: { action: "close", month, version: snapshot.version, actorUid: actor.uid, actorRole: actor.role,
        actorName: actor.name, reason: null, snapshot } }
  ];
}

export function reopenWrites({ month, reviewed, reason, actor, eventId }, sources) {
  assertReopenState(reviewed, reviewMonthState(month, sources.monthlyCloses, sources.monthlyCloseControl));
  return [
    { collection: "monthlyCloses", id: month, stamp: "reopenedAt", update: true,
      data: { status: "reopened", lastAction: "reopen", lastEventId: eventId, reopenedBy: actor.uid, reopenReason: reason } },
    { collection: "monthlyCloseEvents", id: eventId, stamp: "createdAt", update: false,
      data: { action: "reopen", month, version: reviewed.version, actorUid: actor.uid, actorRole: actor.role,
        actorName: actor.name, reason } }
  ];
}

function decode(value) {
  const [type, content] = Object.entries(value)[0];
  switch (type) {
    case "integerValue": {
      const number = Number(content);
      return Number.isSafeInteger(number) ? number : BigInt(content);
    }
    case "doubleValue": return Number(content);
    case "arrayValue": return (content.values ?? []).map(decode);
    case "mapValue": return decodeFields(content.fields);
    case "nullValue": return null;
    default: return content;
  }
}

export function decodeFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decode(value)]));
}

function encode(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (Number.isSafeInteger(value)) return { integerValue: String(value) };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  if (value && typeof value === "object") return { mapValue: { fields: encodeFields(value) } };
  throw new Error("Monthly Close encountered an unsupported snapshot value.");
}

function encodeFields(data) {
  return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, encode(value)]));
}

export function monthlyCloseStore({ projectId, messId, getToken, origin = "https://firestore.googleapis.com" }) {
  const database = "projects/" + projectId + "/databases/(default)";
  const endpoint = origin + "/v1/" + database + "/documents";
  const tenantPath = "/messes/" + encodeURIComponent(messId);
  const namePrefix = database + "/documents/messes/" + messId + "/";
  const baselineName = namePrefix + "monthlyCloseControl/sequence";

  async function request(path, token, body) {
    const response = await fetch(endpoint + path, {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const result = await response.json();
    if (!response.ok || result.error) {
      const status = result.error?.status;
      const message = status === "ABORTED"
        ? "Another change conflicted with this operation. Reload and review the month."
        : "Firestore did not complete the Monthly Close request (" + (status ?? response.status) + ").";
      throw new Error(message);
    }
    return result;
  }

  async function readCollections(token, transaction, names) {
    const sources = {};
    const baseline = await request(":batchGet", token, {
      documents: [baselineName], ...(transaction && { transaction })
    });
    if (!Array.isArray(baseline) || baseline.length !== 1) {
      throw new Error("Firestore did not return the Monthly Close baseline lookup.");
    }
    const { found, missing } = baseline[0];
    if (found?.name === baselineName && found.updateTime) {
      sources.monthlyCloseControl = [{ id: "sequence", updateTime: found.updateTime, data: decodeFields(found.fields) }];
    } else if (missing === baselineName) {
      sources.monthlyCloseControl = [];
    } else {
      throw new Error("Firestore returned an invalid Monthly Close baseline lookup.");
    }
    for (const name of names) {
      const result = await request(tenantPath + ":runQuery", token, {
        structuredQuery: { from: [{ collectionId: name }] },
        ...(transaction && { transaction })
      });
      if (!Array.isArray(result) || result.length === 0 || result.some((row) => row.error)) {
        throw new Error("Firestore did not return a complete result for " + name + ".");
      }
      sources[name] = result.filter((row) => row.document).map(({ document }) => {
        const prefix = namePrefix + name + "/";
        if (!document.name.startsWith(prefix) || !document.updateTime) {
          throw new Error("Firestore returned an invalid source record.");
        }
        return { id: document.name.slice(prefix.length), updateTime: document.updateTime, data: decodeFields(document.fields) };
      });
    }
    return sources;
  }

  function prepareWrite({ collection, id, data, stamp, update }) {
    return {
      update: { name: namePrefix + collection + "/" + id, fields: encodeFields(data) },
      ...(update && { updateMask: { fieldPaths: Object.keys(data) } }),
      updateTransforms: [{ fieldPath: stamp, setToServerValue: "REQUEST_TIME" }],
      currentDocument: { exists: update }
    };
  }

  return {
    async read() {
      return readCollections(await getToken(), null, financialCollections);
    },
    async transact(prepare, { lifecycleOnly = false } = {}) {
      const token = await getToken();
      const { transaction } = await request(":beginTransaction", token, {
        options: { readWrite: { concurrencyMode: "OPTIMISTIC" } }
      });
      if (!transaction) throw new Error("Firestore did not start a Monthly Close transaction.");
      try {
        const names = lifecycleOnly ? ["monthlyCloses"] : financialCollections;
        const sources = await readCollections(token, transaction, names);
        const writes = (await prepare(sources)).map(prepareWrite);
        await request(":commit", token, { transaction, writes });
      } catch (error) {
        // An aborted or already-completed transaction can reject rollback.
        await request(":rollback", token, { transaction }).catch(() => {});
        throw error;
      }
    }
  };
}
