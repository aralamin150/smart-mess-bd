import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";

const host = /^(localhost|127\.0\.0\.1):(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST ?? "");
assert.ok(host, "Run this suite through the loopback Firestore Emulator.");
let env;
before(async () => {
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({
    projectId: "demo-smart-mess-bazar-duty",
    firestore: { host: host[1], port: Number(host[2]), rules }
  });
});
after(async () => env?.cleanup());

async function setup() {
  const messId = `bazar-duty-${randomUUID()}`;
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, "users/manager"), { messId, role: "manager", status: "active" }),
      setDoc(doc(db, "users/member"), { messId, role: "viewer", status: "active" }),
      setDoc(doc(db, "users/outsider"), { messId: `${messId}-other`, role: "manager", status: "active" }),
      setDoc(doc(db, `messes/${messId}/members/member-1`), { messId, name: "Test Member", status: "active" })
    ]);
  });
  const dbFor = uid => env.authenticatedContext(uid, {
    email: `${uid}@example.test`, email_verified: true
  }).firestore();
  return { messId, manager: dbFor("manager"), member: dbFor("member"), outsider: dbFor("outsider") };
}
function assignments() {
  return Object.fromEntries(["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"]
    .map(day => [day, { memberId: "member-1", memberName: "Test Member" }]));
}

test("weekly bazar duty is tenant-readable and manager-writable only", async () => {
  const s = await setup();
  const ref = doc(s.manager, `messes/${s.messId}/bazarDutySchedules/weekly`);
  await assertSucceeds(setDoc(ref, {
    assignments: assignments(), revision: 1, updatedBy: "manager", updatedAt: serverTimestamp()
  }));
  await assertSucceeds(getDoc(doc(s.member, `messes/${s.messId}/bazarDutySchedules/weekly`)));
  await assertFails(getDoc(doc(s.outsider, `messes/${s.messId}/bazarDutySchedules/weekly`)));
  await assertFails(setDoc(doc(s.member, `messes/${s.messId}/bazarDutySchedules/weekly`), {
    assignments: assignments(), revision: 1, updatedBy: "member", updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(ref, { updatedBy: "member", updatedAt: serverTimestamp() }));
  const incomplete = assignments();
  delete incomplete.Saturday;
  await assertFails(setDoc(ref, {
    assignments: incomplete, revision: 2, updatedBy: "manager", updatedAt: serverTimestamp()
  }));
});

test("weekly duty assignments must reference an active member in the same Mess with the matching name", async () => {
  const s = await setup();
  const ref = doc(s.manager, `messes/${s.messId}/bazarDutySchedules/weekly`);
  await assertSucceeds(setDoc(ref, {
    assignments: assignments(), revision: 1, updatedBy: "manager", updatedAt: serverTimestamp()
  }));

  const unknownMember = assignments();
  unknownMember.Monday = { memberId: "not-in-this-mess", memberName: "Test Member" };
  await assertFails(updateDoc(ref, {
    assignments: unknownMember, revision: 2, updatedBy: "manager", updatedAt: serverTimestamp()
  }));

  const mismatchedName = assignments();
  mismatchedName.Tuesday = { memberId: "member-1", memberName: "Different Name" };
  await assertFails(updateDoc(ref, {
    assignments: mismatchedName, revision: 2, updatedBy: "manager", updatedAt: serverTimestamp()
  }));

  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore(), `messes/${s.messId}/members/member-1`), { status: "disabled" });
  });
  await assertFails(updateDoc(ref, {
    assignments: assignments(), revision: 2, updatedBy: "manager", updatedAt: serverTimestamp()
  }));
});
