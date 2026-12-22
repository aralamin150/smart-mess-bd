import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, doc, getDocFromServer, getDocsFromServer, query, setDoc, where } from "firebase/firestore";

const projectId = "demo-smart-mess-global-admin";
let env;
before(async()=>{
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({ projectId, firestore: { rules } });
});
after(async()=>env?.cleanup());

async function setup(){
  const id = randomUUID().replaceAll("-", "");
  const ownerMess = `owner-${id}`;
  const targetMess = `target-${id}`;
  await env.withSecurityRulesDisabled(async context=>{
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, "system/globalAdmin"), { uid:"global-admin", activatedBy:"global-admin" }),
      setDoc(doc(db, "system/uiRegistry"), { menus:[{id:"custom",label:"Custom",path:"custom.html",enabled:true,roles:["admin"]}] }),
      setDoc(doc(db, "globalAdminAudit/menu-event"), { actorUid:"global-admin", action:"global_menu_registry_updated" }),
      setDoc(doc(db, "users/global-admin"), { messId:ownerMess, role:"manager", status:"active" }),
      setDoc(doc(db, "users/other-admin"), { messId:ownerMess, role:"admin", status:"active" }),
      setDoc(doc(db, "users/target-user"), { messId:targetMess, role:"manager", status:"active" }),
      setDoc(doc(db, `messes/${ownerMess}`), { ownerUid:"global-admin", name:"Owner Mess" }),
      setDoc(doc(db, `messes/${targetMess}`), { ownerUid:"target-user", name:"Target Mess" }),
      setDoc(doc(db, `messes/${targetMess}/settings/mess_settings`), { messName:"Target Mess" })
    ]);
  });
  const globalAdmin = env.authenticatedContext("global-admin", {
    email:"global-admin@example.test", email_verified:true, globalAdmin:true
  }).firestore();
  const ordinaryAdmin = env.authenticatedContext("other-admin", {
    email:"other-admin@example.test", email_verified:true
  }).firestore();
  return { globalAdmin, ordinaryAdmin, targetMess };
}

test("the single configured Global Admin can read another Mess and its users", async()=>{
  const s = await setup();
  assert.equal((await getDocFromServer(doc(s.globalAdmin, `messes/${s.targetMess}`))).data().ownerUid, "target-user");
  assert.equal((await getDocFromServer(doc(s.globalAdmin, `messes/${s.targetMess}/settings/mess_settings`))).data().messName, "Target Mess");
  const users = await getDocsFromServer(query(collection(s.globalAdmin, "users"), where("messId", "==", s.targetMess)));
  assert.equal(users.size, 1);
  await assertFails(getDocFromServer(doc(s.globalAdmin, "system/globalAdmin")));
  assert.equal((await getDocFromServer(doc(s.globalAdmin, "system/uiRegistry"))).exists(), true);
  assert.equal((await getDocFromServer(doc(s.globalAdmin, "globalAdminAudit/menu-event"))).exists(), true);
  assert.equal((await getDocFromServer(doc(s.ordinaryAdmin, "system/uiRegistry"))).exists(), true);
  await assertFails(getDocFromServer(doc(s.ordinaryAdmin, "globalAdminAudit/menu-event")));
  await assertFails(setDoc(doc(s.globalAdmin, "system/uiRegistry"), { menus:[] }));
  await assertFails(setDoc(doc(s.ordinaryAdmin, "system/uiRegistry"), { menus:[] }));
});

test("an ordinary Mess Admin cannot access another tenant without the trusted Global Admin claim", async()=>{
  const s = await setup();
  await assertFails(getDocFromServer(doc(s.ordinaryAdmin, `messes/${s.targetMess}`)));
  await assertFails(getDocsFromServer(query(collection(s.ordinaryAdmin, "users"), where("messId", "==", s.targetMess))));
});
