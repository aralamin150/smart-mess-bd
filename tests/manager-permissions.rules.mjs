import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, setDoc, updateDoc } from "firebase/firestore";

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
