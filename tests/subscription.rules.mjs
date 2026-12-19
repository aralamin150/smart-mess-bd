import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";

const host = /^(localhost|127\.0\.0\.1):(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST ?? "");
assert.ok(host, "Run this suite through the loopback Firestore Emulator.");

let env;
before(async () => {
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({
    projectId: "demo-smart-mess-p28",
    firestore: { host: host[1], port: Number(host[2]), rules }
  });
});
after(async () => env?.cleanup());

function dbFor(uid, email, role, tenant) {
  return env.authenticatedContext(uid, {
    email,
    email_verified: true
  }).firestore();
}

async function fixture() {
  const messId = `p28-sub-${randomUUID()}`;
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, "users/admin"), {
      email: "admin@example.test", role: "admin", messId, status: "active"
    });
    batch.set(doc(db, "users/manager"), {
      email: "manager@example.test", role: "manager", messId, status: "active"
    });
    batch.set(doc(db, "users/viewer"), {
      email: "viewer@example.test", role: "viewer", messId, status: "active"
    });
    batch.set(doc(db, "users/suspended"), {
      email: "suspended@example.test", role: "admin", messId, status: "disabled"
    });
    batch.set(doc(db, "users/expired"), {
      email: "expired@example.test", role: "admin", messId, status: "active",
      subscriptionStatus: "expired", subscriptionExpiresAt: new Date("2020-01-01T00:00:00.000Z")
    });
    batch.set(doc(db, "users/malformed-expiry"), {
      email: "malformed@example.test", role: "admin", messId, status: "active",
      subscriptionStatus: "active", subscriptionExpiresAt: "not-a-timestamp"
    });
    batch.set(doc(db, "users/unsupported-expiry"), {
      email: "unsupported@example.test", role: "admin", messId, status: "active",
      subscriptionStatus: "active", subscriptionExpiresAt: 123
    });
    batch.set(doc(db, "users/outsider"), {
      email: "outsider@example.test", role: "manager", messId: `${messId}-other`, status: "active"
    });
    batch.set(doc(db, `messes/${messId}`), { name: "P28 Test Mess", ownerUid: "admin" });
    await batch.commit();
  });
  return {
    messId,
    admin: dbFor("admin", "admin@example.test", "admin", messId),
    manager: dbFor("manager", "manager@example.test", "manager", messId),
    viewer: dbFor("viewer", "viewer@example.test", "viewer", messId),
    suspended: dbFor("suspended", "suspended@example.test", "admin", messId),
    expired: dbFor("expired", "expired@example.test", "admin", messId),
    malformedExpiry: dbFor("malformed-expiry", "malformed@example.test", "admin", messId),
    unsupportedExpiry: dbFor("unsupported-expiry", "unsupported@example.test", "admin", messId),
    outsider: dbFor("outsider", "outsider@example.test", "manager", `${messId}-other`)
  };
}

function planData(messId, enabled = true) {
  return {
    planId: "professional",
    messId,
    name: "Professional",
    description: "P28 test plan",
    priceCents: 1500,
    currency: "BDT",
    billingInterval: "monthly",
    trialDays: 0,
    graceDays: 7,
    enabled,
    features: ["Meals", "Reports"],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedBy: "admin"
  };
}

function paymentData(messId, paymentId = "payment-1", planId = "professional", amountCents = 1500) {
  return {
    paymentId,
    messId,
    planId,
    planName: "Professional",
    amountCents,
    currency: "BDT",
    provider: "manual",
    method: "bKash",
    reference: "p28-reference-1",
    status: "pending",
    payerUid: "manager",
    payerEmail: "manager@example.test",
    paidAt: null,
    reviewedAt: null,
    reviewedBy: null,
    notes: "P28 test payment",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };
}

test("subscription plans, gateway settings and payment review enforce tenant and role boundaries", async () => {
  const setup = await fixture();
  const planRef = doc(setup.admin, `messes/${setup.messId}/subscriptionPlans/professional`);
  await assertSucceeds(setDoc(planRef, planData(setup.messId)));
  await assertSucceeds(updateDoc(planRef, {
    enabled: false,
    updatedAt: serverTimestamp(),
    updatedBy: "admin"
  }));
  await assertSucceeds(updateDoc(planRef, {
    enabled: true,
    updatedAt: serverTimestamp(),
    updatedBy: "admin"
  }));
  await assertSucceeds(getDoc(doc(setup.manager, `messes/${setup.messId}/subscriptionPlans/professional`)));
  await assertFails(getDoc(doc(setup.outsider, `messes/${setup.messId}/subscriptionPlans/professional`)));

  const paymentRef = doc(setup.manager, `messes/${setup.messId}/subscriptionPayments/payment-1`);
  await assertSucceeds(setDoc(paymentRef, paymentData(setup.messId)));
  await assertFails(updateDoc(paymentRef, {
    status: "approved", reviewedAt: serverTimestamp(), reviewedBy: "manager", updatedAt: serverTimestamp()
  }));
  const adminPaymentRef = doc(setup.admin, `messes/${setup.messId}/subscriptionPayments/payment-1`);
  await assertSucceeds(updateDoc(adminPaymentRef, {
    status: "approved", reviewedAt: serverTimestamp(), reviewedBy: "admin", updatedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(adminPaymentRef, {
    status: "refunded", reviewedAt: serverTimestamp(), reviewedBy: "admin", updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(adminPaymentRef, {
    status: "pending", reviewedAt: serverTimestamp(), reviewedBy: "admin", updatedAt: serverTimestamp()
  }));
  await assertFails(setDoc(
    doc(setup.manager, `messes/${setup.messId}/subscriptionPayments/payment-zero`),
    paymentData(setup.messId, "payment-zero", "professional", 0)
  ));

  await assertFails(setDoc(doc(setup.viewer, `messes/${setup.messId}/subscriptionPlans/viewer-plan`), planData(setup.messId)));
  await assertFails(setDoc(doc(setup.suspended, `messes/${setup.messId}/subscriptionPlans/suspended-plan`), planData(setup.messId)));
  await assertFails(setDoc(doc(setup.expired, `messes/${setup.messId}/subscriptionPlans/expired-plan`), planData(setup.messId)));
  await assertFails(setDoc(doc(setup.malformedExpiry, `messes/${setup.messId}/subscriptionPlans/malformed-plan`), planData(setup.messId)));
  await assertFails(setDoc(doc(setup.unsupportedExpiry, `messes/${setup.messId}/subscriptionPlans/unsupported-plan`), planData(setup.messId)));

  const settingsRef = doc(setup.admin, `messes/${setup.messId}/subscriptionSettings/config`);
  await assertSucceeds(setDoc(settingsRef, {
    messId: setup.messId, provider: "bkash", mode: "sandbox", enabled: true,
    merchantName: "P28 Merchant", merchantId: "public-id", publicKey: "public-key",
    accountNumber: "01700000000", instructions: "Send the reference after payment.",
    secretConfigured: false, updatedAt: serverTimestamp(), updatedBy: "admin"
  }));
  await assertFails(setDoc(settingsRef, {
    messId: setup.messId, provider: "bkash", mode: "sandbox", enabled: true,
    merchantName: "P28 Merchant", merchantId: "public-id", publicKey: "public-key",
    accountNumber: "01700000000", instructions: "bad", secretConfigured: false,
    secretKey: "must-not-be-accepted", updatedAt: serverTimestamp(), updatedBy: "admin"
  }));
});
