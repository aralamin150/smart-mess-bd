import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { initializeTestEnvironment, assertFails } from "@firebase/rules-unit-testing";
import { initializeApp, deleteApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword, signOut } from "firebase/auth";
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDocFromServer, getDocsFromServer,
  getFirestore, query, runTransaction, serverTimestamp, setDoc, terminate, updateDoc, where, writeBatch
} from "firebase/firestore";
import { buildLegacyAccountIndex } from "../tools/prepare-legacy-account-links.mjs";
import { planManagerRegistrationRecords } from "../assets/js/auth-flow-helpers.mjs";

const projectId = "demo-smart-mess-p14";
const apps = [];
let env;
let registerMessManager;
let loadOrLinkProfile;
let authHost;
let firestoreHost;

function parseLoopback(name){
  const match = /^(localhost|127[.]0[.]0[.]1):([0-9]+)$/.exec(process.env[name] ?? "");
  assert.ok(match, `Run this suite with a loopback ${name}.`);
  return [match[1], Number(match[2])];
}

async function legacyRegistrationProvision(db, user, details){
  const profileRef = doc(db, "users", user.uid);
  const messRef = doc(db, "messes", user.uid);
  const settingsRef = doc(messRef, "settings", "mess_settings");
  async function readExisting(read){
    const current = (await read(profileRef)).data();
    if(!current) return null;
    if(typeof current.email !== "string"
      || current.email.trim().toLowerCase() !== user.email.trim().toLowerCase()
      || current.role !== "manager"
      || current.accountType !== "mess_manager"
      || current.messId !== user.uid
      || !["active", "Active"].includes(current.status)){
      throw new Error("This account already has a different profile.");
    }
    if(user.emailVerified){
      const [mess, settings] = await Promise.all([read(messRef), read(settingsRef)]);
      if(!mess.exists() || mess.data().ownerUid !== user.uid || !settings.exists()){
        throw new Error("Existing registration is incomplete.");
      }
    }
    return { created: false };
  }
  try{
    return await runTransaction(db, async(transaction)=>{
      const existing = await readExisting(ref=>transaction.get(ref));
      if(existing) return existing;
      const records = planManagerRegistrationRecords(user, details);
      transaction.set(profileRef, records[0].data);
      transaction.set(messRef, records[1].data);
      transaction.set(settingsRef, records[2].data);
      return { created: true };
    });
  }catch(error){
    if(error.code){
      const existing = await readExisting(getDocFromServer).catch(()=>null);
      if(existing) return existing;
    }
    throw error;
  }
}

async function importBrowserModule(file){
  const source = await readFile(new URL(`../assets/js/${file}`, import.meta.url), "utf8");
  const local = source
    .replaceAll("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js", import.meta.resolve("firebase/auth"))
    .replaceAll("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js", import.meta.resolve("firebase/firestore"))
    .replaceAll("https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js", import.meta.resolve("firebase/functions"))
    .replaceAll("./auth-flow-helpers.mjs", new URL("../assets/js/auth-flow-helpers.mjs", import.meta.url).href);
  return import(`data:text/javascript;base64,${Buffer.from(local).toString("base64")}`);
}

before(async()=>{
  firestoreHost = parseLoopback("FIRESTORE_EMULATOR_HOST");
  authHost = parseLoopback("FIREBASE_AUTH_EMULATOR_HOST");
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({
    projectId,
    firestore: { host: firestoreHost[0], port: firestoreHost[1], rules }
  });
  const registrationModule = await importBrowserModule("manager-registration.js");
  registerMessManager = (auth, db, details)=>registrationModule.registerMessManager(auth, db, details, {
    deferProvisioningUntilVerified: false,
    ensureRecords: (user)=>legacyRegistrationProvision(db, user, details)
  });
  ({ loadOrLinkProfile } = await importBrowserModule("legacy-account-link.js"));
});

after(async()=>{
  await Promise.all(apps.map(async({ app, db })=>{
    await terminate(db);
    await deleteApp(app);
  }));
  await env?.cleanup();
});

function registrationClient(){
  const app = initializeApp({ apiKey: "demo-key", projectId }, randomUUID());
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${authHost.join(":")}`, { disableWarnings: true });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, ...firestoreHost);
  apps.push({ app, db });
  return { auth, db };
}

function signupDetails(){
  return {
    email: `signup-${randomUUID()}@example.com`,
    password: "Emulator-fixture-only-63",
    managerName: "Test Manager",
    messName: "Test Mess"
  };
}

function refs(db, uid){
  return [doc(db, "users", uid), doc(db, "messes", uid), doc(db, "messes", uid, "settings", "mess_settings")];
}

async function snapshot(uid){
  let values;
  await env.withSecurityRulesDisabled(async(context)=>{
    const db = context.firestore();
    values = await Promise.all(refs(db, uid).map(async(ref)=>(await getDocFromServer(ref)).data()));
  });
  return values;
}

function managerBatch(db, uid, email, settingsId = "mess_settings", rootId = uid){
  const records = planManagerRegistrationRecords({ uid, email }, signupDetails());
  const batch = writeBatch(db);
  batch.set(doc(db, "users", uid), records[0].data);
  batch.set(doc(db, "messes", rootId), records[1].data);
  batch.set(doc(db, "messes", rootId, "settings", settingsId), records[2].data);
  return batch;
}

test("new signup creates a UID-owned profile, Mess, and exact settings atomically", async()=>{
  const { auth, db } = registrationClient();
  const result = await registerMessManager(auth, db, signupDetails());
  const [profile, mess, settings] = await snapshot(result.user.uid);
  assert.equal(result.recordPlan.created, true);
  assert.equal(result.verificationError, null);
  assert.equal(profile.messId, result.user.uid);
  assert.equal(profile.role, "manager");
  assert.equal(mess.ownerUid, result.user.uid);
  assert.equal(settings.messName, mess.name);
});

test("a fresh owner needs verified email and trusted approval for Admin access", async()=>{
  const { auth, db } = registrationClient();
  const details = signupDetails();
  const { user, verificationError } = await registerMessManager(auth, db, details);
  assert.equal(verificationError, null);
  const [profileRef, messRef, settingsRef] = refs(db, user.uid);
  const tenantUsers = query(collection(db, "users"), where("messId", "==", user.uid));

  await signOut(auth);
  const firstLogin = await signInWithEmailAndPassword(auth, details.email, details.password);
  assert.equal(firstLogin.user.emailVerified, false);
  assert.equal((await getDocFromServer(profileRef)).data().role, "manager");
  await assertFails(getDocFromServer(messRef));
  await assertFails(getDocFromServer(settingsRef));

  // Use an explicit verified Auth context to test Firestore's email_verified
  // gate; the Auth Emulator's outbound email action-code endpoint is not stable
  // across CI environments.
  const verifiedDb = env.authenticatedContext(user.uid, {
    email: details.email,
    email_verified: true
  }).firestore();
  assert.equal((await getDocFromServer(doc(verifiedDb, `messes/${user.uid}`))).data().ownerUid, user.uid);
  assert.equal((await getDocFromServer(doc(verifiedDb, `messes/${user.uid}/settings/mess_settings`))).data().messName, details.messName);
  const verifiedTenantUsers = query(collection(verifiedDb, "users"), where("messId", "==", user.uid));
  await assertFails(getDocsFromServer(verifiedTenantUsers));
  await assertFails(updateDoc(doc(verifiedDb, "users", user.uid), { role: "admin" }));

  await env.withSecurityRulesDisabled(context=>
    updateDoc(doc(context.firestore(), "users", user.uid), { role: "admin" }));
  assert.equal((await getDocsFromServer(verifiedTenantUsers)).docs[0].data().role, "admin");

  await signInWithEmailAndPassword(auth, details.email, details.password);
  const secondary = registrationClient();
  const { user: manager } = await registerMessManager(secondary.auth, secondary.db, signupDetails());
  const [newProfile, newMess, newSettings] = await snapshot(manager.uid);
  assert.equal(newProfile.role, "manager");
  assert.equal(newMess.ownerUid, manager.uid);
  assert.equal(newSettings.messName, newMess.name);
  assert.equal(auth.currentUser.uid, user.uid);
  await assertFails(getDocFromServer(doc(db, "messes", manager.uid)));
});

test("Managers cannot bypass server Member ID allocation with random document IDs", async()=>{
  const { owner, ownerUid } = await inviteFixture();
  await assertFails(setDoc(doc(owner, `messes/${ownerUid}/members/random-member-id`), {
    name: "Unlinked Member",
    status: "Active",
    accessStatus: "unlinked",
    permissions: []
  }));
});

async function inviteFixture(){
  const ownerUid = randomUUID();
  const email = `${randomUUID()}@example.invalid`;
  const invitationId = randomUUID();
  const memberId = `${ownerUid}-U001`;
  const owner = env.authenticatedContext(ownerUid, { email: `${ownerUid}@example.invalid`, email_verified: true }).firestore();
  await managerBatch(owner, ownerUid, `${ownerUid}@example.invalid`).commit();

  const tenant = (db, name, id)=>doc(db, "messes", ownerUid, name, id);
  const member = (db)=>tenant(db, "members", memberId);
  const invitation = (db)=>tenant(db, "invitations", email);
  const audit = (db, id)=>tenant(db, "membershipAudit", id);
  const creation = writeBatch(owner);
  creation.set(member(owner), {
    name: "Invited Member", role: "viewer", permissions: [], status: "Active",
    accessStatus: "pending", invitationEmail: email, invitationId
  });
  creation.set(invitation(owner), {
    invitationId, messId: ownerUid, memberId, memberName: "Invited Member", email,
    role: "viewer", permissions: [], invitedBy: ownerUid, status: "pending", createdAt: serverTimestamp()
  });
  creation.set(audit(owner, "invitation-created"), {
    messId: ownerUid, actorUid: ownerUid, actorRole: "manager", targetMemberId: memberId,
    targetUid: null, targetInvitationId: invitationId, action: "invitation_created",
    beforeStatus: "none", afterStatus: "pending", createdAt: serverTimestamp()
  });
  await creation.commit();

  const uid = randomUUID();
  const profile = (db)=>doc(db, "users", uid);
  const profileData = ()=>({
    username: "Invited Member", email, role: "viewer", accountType: "mess_member", messId: ownerUid,
    memberId, invitationId, invitationEmail: email, status: "active", createdAt: serverTimestamp()
  });
  const client = (emailVerified, accountEmail = email)=>
    env.authenticatedContext(uid, { email: accountEmail, email_verified: emailVerified }).firestore();

  async function accept(db, profileChanges){
    await runTransaction(db, async(transaction)=>{
      await Promise.all([profile(db), invitation(db), member(db)].map(ref=>transaction.get(ref)));
      transaction.update(invitation(db), { status: "accepted", acceptedUid: uid, acceptedAt: serverTimestamp() });
      transaction.update(member(db), { authUid: uid, accessStatus: "active", acceptedAt: serverTimestamp() });
      transaction.set(profile(db), { ...profileData(), ...profileChanges });
      transaction.set(audit(db, "invitation-accepted"), {
        messId: ownerUid, actorUid: uid, actorRole: "viewer", targetMemberId: memberId,
        targetUid: uid, targetInvitationId: invitationId, action: "invitation_accepted",
        beforeStatus: "pending", afterStatus: "active", createdAt: serverTimestamp()
      });
    });
  }

  return { ownerUid, owner, uid, client, profile, profileData, invitation, member, audit, accept };
}

test("a verified invitee joins atomically and obeys tenant and membership permissions", async()=>{
  const { ownerUid, owner, uid, client, profile, invitation, member, audit, accept } = await inviteFixture();
  const viewer = client(true);
  await accept(viewer);
  assert.equal((await getDocFromServer(profile(viewer))).data().role, "viewer");
  assert.equal((await getDocFromServer(member(viewer))).data().authUid, uid);
  assert.equal((await getDocFromServer(invitation(owner))).data().acceptedUid, uid);
  assert.equal((await getDocFromServer(audit(owner, "invitation-accepted"))).data().targetUid, uid);
  await assertFails(getDocFromServer(member(client(false))));
  await assertFails(getDocFromServer(audit(viewer, "invitation-accepted")));
  await assertFails(getDocsFromServer(collection(viewer, "messes", ownerUid, "members")));
  await assertFails(updateDoc(profile(viewer), { role: "manager" }));
  await assertFails(setDoc(doc(viewer, "messes", ownerUid, "meals", "unauthorized"), {
    date: "2025-05-02", total: 1
  }));

  const otherUid = randomUUID();
  const other = env.authenticatedContext(otherUid, { email: `${otherUid}@example.invalid`, email_verified: true }).firestore();
  await managerBatch(other, otherUid, `${otherUid}@example.invalid`).commit();
  await assertFails(getDocFromServer(member(other)));
  await assertFails(getDocFromServer(doc(viewer, "messes", otherUid)));

  const { invitationId, memberId } = (await getDocFromServer(profile(viewer))).data();
  await assertFails(updateDoc(member(owner), { status: "Inactive", accessStatus: "deactivated" }));
  const deactivation = writeBatch(owner);
  deactivation.update(profile(owner), { status: "disabled" });
  deactivation.update(invitation(owner), { status: "deactivated", deactivatedAt: serverTimestamp() });
  deactivation.update(member(owner), { status: "Inactive", accessStatus: "deactivated" });
  deactivation.set(audit(owner, "member-deactivated"), {
    messId: ownerUid, actorUid: ownerUid, actorRole: "manager", targetMemberId: memberId,
    targetUid: uid, targetInvitationId: invitationId, action: "member_deactivated",
    beforeStatus: "active", afterStatus: "deactivated", createdAt: serverTimestamp()
  });
  await deactivation.commit();
  assert.equal((await getDocFromServer(profile(viewer))).data().status, "disabled");
  await assertFails(getDocFromServer(member(viewer)));

  const reactivation = writeBatch(owner);
  reactivation.update(profile(owner), { status: "active" });
  reactivation.update(invitation(owner), { status: "accepted", reactivatedAt: serverTimestamp() });
  reactivation.update(member(owner), { status: "Active", accessStatus: "active" });
  reactivation.set(audit(owner, "member-reactivated"), {
    messId: ownerUid, actorUid: ownerUid, actorRole: "manager", targetMemberId: memberId,
    targetUid: uid, targetInvitationId: invitationId, action: "member_reactivated",
    beforeStatus: "deactivated", afterStatus: "active", createdAt: serverTimestamp()
  });
  await reactivation.commit();
  assert.equal((await getDocFromServer(profile(viewer))).data().status, "active");
  assert.equal((await getDocFromServer(member(viewer))).data().authUid, uid);
});

test("invitation creation cannot bypass verification, tenant, role or atomic acceptance", async()=>{
  const { owner, client, profile, profileData, invitation, member, audit, accept } = await inviteFixture();
  const viewer = client(true);
  await assertFails(accept(client(false)));
  await assertFails(accept(client(true, "different@example.invalid")));
  await assertFails(accept(viewer, { role: "manager" }));
  await assertFails(accept(viewer, { messId: randomUUID() }));
  await assertFails(setDoc(profile(viewer), profileData()));
  assert.equal((await getDocFromServer(profile(viewer))).exists(), false);
  assert.equal((await getDocFromServer(invitation(owner))).data().status, "pending");
  assert.equal((await getDocFromServer(member(owner))).data().accessStatus, "pending");
  assert.equal((await getDocFromServer(audit(owner, "invitation-accepted"))).exists(), false);
});

test("an earlier accepted invitation cannot recreate an absent UID profile", async()=>{
  const { uid, client, profile, profileData, invitation, member } = await inviteFixture();
  await env.withSecurityRulesDisabled(async(context)=>{
    const db = context.firestore();
    const batch = writeBatch(db);
    batch.update(invitation(db), { status: "accepted", acceptedUid: uid, acceptedAt: serverTimestamp() });
    batch.update(member(db), { accessStatus: "active", authUid: uid, acceptedAt: serverTimestamp() });
    await batch.commit();
  });
  const viewer = client(true);
  await assertFails(setDoc(profile(viewer), profileData()));
  assert.equal((await getDocFromServer(profile(viewer))).exists(), false);
});

test("bootstrap denies other settings, unrelated writes and wrong tenant paths", async()=>{
  const uid = randomUUID();
  const email = `${uid}@example.invalid`;
  const db = env.authenticatedContext(uid, { email, email_verified: false }).firestore();
  await assertFails(managerBatch(db, uid, email, "other_settings").commit());
  await assertFails(managerBatch(db, uid, email, "mess_settings", randomUUID()).commit());
  const extra = managerBatch(db, uid, email);
  extra.set(doc(db, "messes", uid, "members", "unexpected"), { name: "Unexpected" });
  await assertFails(extra.commit());
  assert.deepEqual(await snapshot(uid), [undefined, undefined, undefined]);
});

test("failed registration retains Auth and a retry reuses the UID", async()=>{
  const { auth, db } = registrationClient();
  const details = signupDetails();
  await env.withSecurityRulesDisabled((context)=>
    setDoc(doc(context.firestore(), "legacyAccountLinks", details.email), { state: "pending" }));
  await assert.rejects(registerMessManager(auth, db, details), (error)=>error.code === "permission-denied");
  const uid = auth.currentUser.uid;
  assert.deepEqual(await snapshot(uid), [undefined, undefined, undefined]);
  await signOut(auth);
  await env.withSecurityRulesDisabled((context)=>
    deleteDoc(doc(context.firestore(), "legacyAccountLinks", details.email)));
  const retried = await registerMessManager(auth, db, details);
  assert.equal(retried.user.uid, uid);
  assert.equal(retried.resumedExistingAccount, true);
  assert.equal(retried.recordPlan.created, true);
  assert.ok((await snapshot(uid)).every(Boolean));
});

test("concurrent signup and changed retry inputs cannot replace a completed registration", async()=>{
  const one = registrationClient();
  const two = registrationClient();
  const details = signupDetails();
  const results = await Promise.all([
    registerMessManager(one.auth, one.db, details),
    registerMessManager(two.auth, two.db, details)
  ]);
  assert.equal(results[0].user.uid, results[1].user.uid);
  assert.equal(results.filter(result=>result.recordPlan.created).length, 1);
  const uid = results[0].user.uid;
  const before = await snapshot(uid);
  await signOut(two.auth);
  const retry = await registerMessManager(two.auth, two.db, {
    ...details, managerName: "Replacement Manager", messName: "Replacement Mess"
  });
  assert.equal(retry.recordPlan.created, false);
  assert.deepEqual(await snapshot(uid), before);
  await assertFails(managerBatch(two.db, uid, details.email).commit());
  assert.deepEqual(await snapshot(uid), before);
});

test("registration does not attach to an existing tenant root without a profile", async()=>{
  const { auth, db } = registrationClient();
  const details = signupDetails();
  await env.withSecurityRulesDisabled((context)=>
    setDoc(doc(context.firestore(), "legacyAccountLinks", details.email), { state: "pending" }));
  await assert.rejects(registerMessManager(auth, db, details), (error)=>error.code === "permission-denied");
  const uid = auth.currentUser.uid;
  const oldMess = { name: "Existing history", ownerUid: uid };
  await env.withSecurityRulesDisabled(async(context)=>{
    const admin = context.firestore();
    await setDoc(doc(admin, "messes", uid), oldMess);
    await deleteDoc(doc(admin, "legacyAccountLinks", details.email));
  });
  await assert.rejects(registerMessManager(auth, db, details), (error)=>error.code === "permission-denied");
  assert.deepEqual(await snapshot(uid), [undefined, oldMess, undefined]);
});

function legacyFixture(){
  const uid = randomUUID();
  return {
    user: { uid, email: `owner-${uid}@example.invalid`, emailVerified: true },
    original: { id: `legacy-${uid}`, role: "admin", status: "Active", messId: `historical-${uid}` }
  };
}

async function storeLegacy(user, originals, accounts = [user]){
  const profiles = originals.map(original=>({ ...original, username: original.id, email: user.email.toUpperCase() }));
  const { entries } = buildLegacyAccountIndex({ profiles, authAccounts: accounts });
  await env.withSecurityRulesDisabled(async(context)=>{
    const db = context.firestore();
    const batch = writeBatch(db);
    for(const profile of profiles){
      const { id, ...fields } = profile;
      batch.set(doc(db, "users", id), { ...fields, password: "Legacy synthetic placeholder" });
    }
    for(const { path, data } of entries){
      batch.set(doc(db, path), data);
    }
    await batch.commit();
  });
  return entries[0].data;
}

test("verified unique approval links the original membership and preserves financial history", async()=>{
  const { user, original } = legacyFixture();
  const approval = await storeLegacy(user, [original]);
  assert.equal(approval.state, "approved");

  const expense = { amount: 245, title: "Historical fixture", date: "2025-02-14" };
  let legacyBefore;
  await env.withSecurityRulesDisabled(async(context)=>{
    const db = context.firestore();
    legacyBefore = (await getDocFromServer(doc(db, "users", original.id))).data();
    await setDoc(doc(db, "messes", original.messId, "expenses", "historic"), expense);
  });
  const db = env.authenticatedContext(user.uid, { email: user.email, email_verified: true }).firestore();
  const secondDb = env.authenticatedContext(user.uid, { email: user.email, email_verified: true }).firestore();
  const [linked, secondLink] = await Promise.all([loadOrLinkProfile(db, user), loadOrLinkProfile(secondDb, user)]);
  assert.deepEqual(linked, {
    username: original.id,
    legacyUsername: original.id,
    email: user.email,
    role: original.role,
    status: original.status,
    messId: original.messId
  });
  assert.deepEqual(secondLink, linked);
  assert.deepEqual(await loadOrLinkProfile(db, user), linked);
  assert.deepEqual((await getDocFromServer(doc(db, "messes", original.messId, "expenses", "historic"))).data(), expense);
  const outsider = env.authenticatedContext(randomUUID(), { email: "other@example.invalid", email_verified: true }).firestore();
  await assertFails(getDocFromServer(doc(outsider, "messes", original.messId, "expenses", "historic")));
  await assertFails(getDocFromServer(doc(outsider, "legacyAccountLinks", user.email)));
  await assertFails(deleteDoc(doc(db, "users", original.id)));
  await env.withSecurityRulesDisabled(async(context)=>{
    const db = context.firestore();
    assert.deepEqual((await getDocFromServer(doc(db, "users", original.id))).data(), legacyBefore);
    assert.deepEqual((await getDocFromServer(doc(db, "messes", original.messId, "expenses", "historic"))).data(), expense);
  });
});

test("Rules deny forged, ambiguous, wrong UID and unverified legacy links", async()=>{
  const { user, original } = legacyFixture();
  const verified = env.authenticatedContext(user.uid, { email: user.email, email_verified: true }).firestore();
  const candidate = {
    username: original.id, legacyUsername: original.id, email: user.email,
    role: original.role, status: original.status, messId: original.messId
  };
  const other = { ...original, id: original.id + "-duplicate" };
  assert.equal((await storeLegacy(user, [original, other])).state, "ambiguous");
  assert.equal(await loadOrLinkProfile(verified, user), null);
  await assertFails(setDoc(doc(verified, "users", user.uid), candidate));
  await assertFails(setDoc(doc(verified, "legacyAccountLinks", user.email), { state: "approved", uid: user.uid }));

  const approved = legacyFixture();
  assert.equal((await storeLegacy(approved.user, [approved.original])).state, "approved");
  const unverified = env.authenticatedContext(approved.user.uid, { email: approved.user.email, email_verified: false }).firestore();
  await assertFails(getDocFromServer(doc(unverified, "legacyAccountLinks", approved.user.email)));
  const approvedCandidate = {
    username: approved.original.id, legacyUsername: approved.original.id, email: approved.user.email,
    role: approved.original.role, status: approved.original.status, messId: approved.original.messId
  };
  await assertFails(setDoc(doc(unverified, "users", approved.user.uid), approvedCandidate));
  const wrongUid = randomUUID();
  const wrong = env.authenticatedContext(wrongUid, { email: approved.user.email, email_verified: true }).firestore();
  await assertFails(setDoc(doc(wrong, "users", wrongUid), approvedCandidate));
  const owner = env.authenticatedContext(approved.user.uid, { email: approved.user.email, email_verified: true }).firestore();
  await assertFails(setDoc(doc(owner, "users", approved.user.uid), { ...approvedCandidate, messId: "another-mess" }));
});

test("an unmatched legacy account needs reviewed recovery and cannot register a replacement Mess", async()=>{
  const { user, original } = legacyFixture();
  assert.equal((await storeLegacy(user, [original], [])).state, "pending");
  const db = env.authenticatedContext(user.uid, { email: user.email, email_verified: true }).firestore();
  assert.equal(await loadOrLinkProfile(db, user), null);
  await assertFails(managerBatch(db, user.uid, user.email).commit());
  assert.deepEqual(await snapshot(user.uid), [undefined, undefined, undefined]);

  assert.equal((await storeLegacy(user, [original])).state, "approved");
  assert.equal((await loadOrLinkProfile(db, user)).messId, original.messId);
  assert.equal((await snapshot(user.uid))[1], undefined);
});

test("username profiles without a Mess ID keep historical access without copying records", async()=>{
  const { user, original } = legacyFixture();
  delete original.messId;
  await storeLegacy(user, [original]);
  const amount = { amount: 925, title: "Legacy balance" };
  await env.withSecurityRulesDisabled((context)=>
    setDoc(doc(context.firestore(), "expenses", "old-" + original.id), amount));
  const db = env.authenticatedContext(user.uid, { email: user.email, email_verified: true }).firestore();
  assert.equal((await loadOrLinkProfile(db, user)).messId, "legacy_default");
  assert.deepEqual((await getDocFromServer(doc(db, "expenses", "old-" + original.id))).data(), amount);
  assert.equal((await getDocFromServer(doc(db, "messes", "legacy_default", "expenses", "old-" + original.id))).exists(), false);
});
