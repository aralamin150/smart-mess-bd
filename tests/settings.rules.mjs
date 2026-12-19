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
    projectId: "demo-smart-mess-settings",
    firestore: { host: host[1], port: Number(host[2]), rules }
  });
});
after(async () => env?.cleanup());

async function setup() {
  const messId = `settings-${randomUUID()}`;
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, "users/admin"), { messId, role: "admin", status: "active" }),
      setDoc(doc(db, "users/manager"), { messId, role: "manager", status: "active" }),
      setDoc(doc(db, "users/viewer"), { messId, role: "viewer", status: "active" }),
      setDoc(doc(db, "users/outsider"), { messId: `${messId}-other`, role: "manager", status: "active" })
    ]);
  });
  const dbFor = uid => env.authenticatedContext(uid, {
    email: `${uid}@example.test`, email_verified: true
  }).firestore();
  return { messId, admin: dbFor("admin"), manager: dbFor("manager"),
    viewer: dbFor("viewer"), outsider: dbFor("outsider") };
}
function settingsData() {
  return {
    messName: "Settings Test Mess", adminName: "Test Admin",
    contactNumber: "01700000000", email: "mess@example.test",
    address: "Tangail", logo: "", currency: "৳",
    buaSalary: 600, bazaarAlertEnabled: true, bazaarMonthlyLimit: 20000,
    fundLowAlertEnabled: true, fundLowBalanceLimit: 1000,
    notifyBazarDuty: true, notifyBazarExpense: true, notifyFundAlerts: true,
    notifyMealReminder: true, notifyMonthlyClose: true, notifySystem: true,
    updatedBy: "manager", updatedAt: serverTimestamp()
  };
}

test("Mess settings restrict identity, currency and financial configuration to Admin", async () => {
  const s = await setup();
  const path = `messes/${s.messId}/settings/mess_settings`;
  const managerRef = doc(s.manager, path);
  const adminRef = doc(s.admin, path);
  await assertSucceeds(setDoc(adminRef, settingsData()));
  await assertSucceeds(getDoc(doc(s.viewer, path)));
  await assertSucceeds(updateDoc(managerRef, {
    notifySystem: false, updatedBy: "manager", updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(managerRef, {
    bazaarMonthlyLimit: 25000, updatedBy: "manager", updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(managerRef, {
    countryCode: "AE", currencyCode: "AED", currency: "د.إ",
    currencyName: "UAE Dirham", language: "bn", currencyVersion: 2,
    currencyEffectiveAt: serverTimestamp(),
    updatedBy: "manager", updatedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(adminRef, {
    countryCode: "AE", currencyCode: "AED", currency: "د.إ",
    currencyName: "UAE Dirham", language: "bn", currencyVersion: 2,
    currencyEffectiveAt: serverTimestamp(),
    updatedBy: "admin", updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(adminRef, {
    countryCode: "AE", currencyCode: "XYZ", currency: "$",
    currencyName: "US Dollar", language: "en", currencyVersion: 3,
    currencyEffectiveAt: serverTimestamp(),
    updatedBy: "manager", updatedAt: serverTimestamp()
  }));
  await assertFails(getDoc(doc(s.outsider, path)));
  await assertFails(updateDoc(doc(s.viewer, path), {
    bazaarMonthlyLimit: 30000, updatedBy: "viewer", updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(managerRef, {
    secretKey: "must-not-be-stored", updatedBy: "manager", updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(managerRef, {
    bazaarMonthlyLimit: -1, updatedBy: "manager", updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(managerRef, {
    updatedBy: "admin", updatedAt: serverTimestamp()
  }));
});
