import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, setDoc, updateDoc } from "firebase/firestore";

const projectId = "demo-smart-mess-manager-permissions";
let env;
before(async()=>{
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({ projectId, firestore: { rules } });
});
after(async()=>env?.cleanup());

async function setup(){
  const messId = `mess-${randomUUID().replaceAll("-", "")}`;
  await env.withSecurityRulesDisabled(async context=>{
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, "users/admin"), { messId, role:"admin", status:"active" }),
      setDoc(doc(db, "users/manager"), { messId, role:"manager", status:"active", actionPermissions:["menus.create"] }),
      setDoc(doc(db, "users/legacy-manager"), { messId, role:"manager", status:"active" }),
      setDoc(doc(db, `messes/${messId}`), { ownerUid:"admin", name:"Permission Test Mess" }),
      setDoc(doc(db, `messes/${messId}/userPermissions/manager`), {
        messId, uid:"manager", permissions:["menus.create"], updatedBy:"admin"
      })
    ]);
  });
  const dbFor = uid => env.authenticatedContext(uid, {
    email:`${uid}@example.test`, email_verified:true
  }).firestore();
  return { messId, admin:dbFor("admin"), manager:dbFor("manager"), legacy:dbFor("legacy-manager") };
}

test("Manager CRUD overrides are enforced by Firestore Rules while legacy defaults remain compatible", async()=>{
  const s = await setup();
  const managerMenu = doc(s.manager, `messes/${s.messId}/menus/manager-menu`);
  await assertSucceeds(setDoc(managerMenu, { day:"Sunday", breakfast:"Egg" }));
  await assertFails(updateDoc(managerMenu, { breakfast:"Rice" }));
  await assertFails(deleteDoc(managerMenu));

  const legacyMenu = doc(s.legacy, `messes/${s.messId}/menus/legacy-menu`);
  await assertSucceeds(setDoc(legacyMenu, { day:"Monday" }));
  await assertSucceeds(updateDoc(legacyMenu, { lunch:"Fish" }));
  await assertSucceeds(deleteDoc(legacyMenu));

  const adminMenu = doc(s.admin, `messes/${s.messId}/menus/manager-menu`);
  await assertSucceeds(updateDoc(adminMenu, { breakfast:"Admin correction" }));
  await assertFails(setDoc(doc(s.manager, `messes/${s.messId}/userPermissions/legacy-manager`), {
    messId:s.messId, uid:"legacy-manager", permissions:[], updatedBy:"manager"
  }));
});


test("secondary Mess membership grants only that tenant role and inactive membership blocks legacy fallback", async()=>{
  const primaryId = `primary-${randomUUID().replaceAll("-", "")}`;
  const secondaryId = `secondary-${randomUUID().replaceAll("-", "")}`;
  const inactiveId = `inactive-${randomUUID().replaceAll("-", "")}`;
  await env.withSecurityRulesDisabled(async context=>{
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, "users/multi"), { messId:primaryId, role:"manager", status:"active" }),
      setDoc(doc(db, `messes/${primaryId}`), { ownerUid:"primary-owner" }),
      setDoc(doc(db, `messes/${secondaryId}`), { ownerUid:"secondary-owner" }),
      setDoc(doc(db, `messes/${secondaryId}/memberships/multi`), {
        uid:"multi", messId:secondaryId, role:"manager", status:"active", actionPermissions:["menus.create"]
      }),
      setDoc(doc(db, "users/inactive"), { messId:inactiveId, role:"manager", status:"active" }),
      setDoc(doc(db, `messes/${inactiveId}`), { ownerUid:"inactive-owner" }),
      setDoc(doc(db, `messes/${inactiveId}/memberships/inactive`), {
        uid:"inactive", messId:inactiveId, role:"manager", status:"disabled", actionPermissions:[]
      }),
      setDoc(doc(db, `messes/${secondaryId}/menus/existing`), { day:"Sunday" })
    ]);
  });
  const multiDb = env.authenticatedContext("multi", {
    email:"multi@example.test", email_verified:true
  }).firestore();
  const inactiveDb = env.authenticatedContext("inactive", {
    email:"inactive@example.test", email_verified:true
  }).firestore();

  await assertSucceeds(setDoc(doc(multiDb, `messes/${secondaryId}/menus/allowed`), { day:"Monday" }));
  await assertFails(setDoc(doc(multiDb, `messes/${primaryId}/menus/not-a-member`), { day:"Tuesday" }));
  await assertFails(getDoc(doc(inactiveDb, `messes/${inactiveId}/menus/existing`)));
  await assertFails(setDoc(doc(inactiveDb, `messes/${inactiveId}/menus/blocked`), { day:"Wednesday" }));
});
