import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import {
  collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp,
  setDoc, updateDoc, where
} from "firebase/firestore";

const host = /^(localhost|127\.0\.0\.1):(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST ?? "");
assert.ok(host, "Run this suite through the loopback Firestore Emulator.");

let env;
before(async () => {
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({
    projectId: "demo-smart-mess-notifications",
    firestore: { host: host[1], port: Number(host[2]), rules }
  });
});
after(async () => env?.cleanup());

async function setup() {
  const messId = `notification-${randomUUID()}`;
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, "users/manager"), { messId, role: "manager", status: "active" }),
      setDoc(doc(db, "users/member"), { messId, role: "viewer", status: "active" }),
      setDoc(doc(db, "users/disabled"), { messId, role: "viewer", status: "disabled" }),
      setDoc(doc(db, "users/outsider"), { messId: `${messId}-other`, role: "viewer", status: "active" }),
      setDoc(doc(db, `messes/${messId}`), { name: "Notification test mess" })
    ]);
  });
  const dbFor = uid => env.authenticatedContext(uid, {
    email: `${uid}@example.test`, email_verified: true
  }).firestore();
  return { messId, manager: dbFor("manager"), member: dbFor("member"),
    disabled: dbFor("disabled"), outsider: dbFor("outsider") };
}

function payload(recipientUid, actorUid = "manager") {
  return {
    recipientUid, actorUid, type: "bazar_duty", priority: "high",
    title: "Tomorrow's bazar duty", message: "You are assigned for tomorrow.",
    sourceId: "duty-1", readAt: null, readBy: null, createdAt: serverTimestamp()
  };
}

test("notifications enforce same-Mess recipient, manager creation, recipient-only read and immutability", async () => {
  const s = await setup();
  const path = `messes/${s.messId}/notifications/bazar_duty_member_duty-1`;
  const managerRef = doc(s.manager, path);
  await assertSucceeds(setDoc(managerRef, payload("member")));
  await assertFails(setDoc(managerRef, payload("member")));
  await assertFails(setDoc(doc(s.manager, `messes/${s.messId}/notifications/not-deterministic`), payload("member")));
  await assertFails(setDoc(doc(s.manager, `messes/${s.messId}/notifications/disabled`), payload("disabled")));
  await assertFails(setDoc(doc(s.manager, `messes/${s.messId}/notifications/outsider`), payload("outsider")));
  await assertFails(setDoc(doc(s.member, `messes/${s.messId}/notifications/member-create`), payload("member", "member")));

  await assertSucceeds(getDoc(doc(s.member, path)));
  await assertFails(getDoc(doc(s.outsider, path)));
  const ownQuery = query(
    collection(s.member, `messes/${s.messId}/notifications`),
    where("recipientUid", "==", "member")
  );
  await assertSucceeds(getDocs(ownQuery));
  const broadQuery = collection(s.member, `messes/${s.messId}/notifications`);
  await assertFails(getDocs(broadQuery));

  await assertSucceeds(updateDoc(doc(s.member, path), {
    readAt: serverTimestamp(), readBy: "member"
  }));
  await assertFails(updateDoc(doc(s.member, path), {
    title: "tampered", readAt: serverTimestamp(), readBy: "member"
  }));
  await assertFails(deleteDoc(doc(s.member, path)));
  await assertFails(updateDoc(doc(s.manager, path), {
    readAt: serverTimestamp(), readBy: "manager"
  }));
});
