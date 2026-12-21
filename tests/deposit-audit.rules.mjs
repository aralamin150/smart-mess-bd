import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, before, after } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, runTransaction, serverTimestamp, setDoc } from "firebase/firestore";

const host = /^(localhost|127\.0\.0\.1):(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST ?? "");
assert.ok(host, "Run this suite through the loopback Firestore Emulator.");
let env;
before(async()=>{
  const rules=await readFile(new URL("../firestore.rules",import.meta.url),"utf8");
  env=await initializeTestEnvironment({projectId:"demo-smart-mess-p25",firestore:{host:host[1],port:Number(host[2]),rules}});
});
after(async()=>env?.cleanup());
function actor(uid="manager"){return env.authenticatedContext(uid,{email_verified:true}).firestore();}
async function seed(messId,depositId,uid){
  await env.withSecurityRulesDisabled(async(ctx)=>{
    const db=ctx.firestore();
    await setDoc(doc(db,`users/${uid}`),{role:"manager",messId,status:"active"});
    await setDoc(doc(db,"users/admin"),{role:"admin",messId,status:"active"});
    await setDoc(doc(db,`messes/${messId}/deposits/${depositId}`),{
      member:"Rahim",memberId:"member-1",amount:25,method:"Cash",trxId:"",
      note:"old",date:"2026-12-10",month:"2026-12",billingMonth:"2026-12"
    });
    await setDoc(doc(db,`messes/${messId}/members/member-1`),{name:"Rahim",status:"active",advance:25});
  });
}
function audit(messId,depositId,auditId,action,uid,role="manager"){
  return {recordType:"fund",messId,actorUid:uid,actorRole:role,recordId:depositId,
    action,before:{amountCents:2500},after:action==="legacy_deposit_edited"?{amountCents:3000}:null,
    reason:"Rules emulator audit fixture",createdAt:serverTimestamp()};
}
test("Legacy deposit edit and delete require paired immutable Fund audit events",async()=>{
  const uid=`manager-${randomUUID()}`;
  const messId=`legacy-audit-${randomUUID()}`, depositId="legacy-1";
  await seed(messId,depositId,uid);
  const db=actor(uid);
  const depositRef=doc(db,`messes/${messId}/deposits/${depositId}`);
  const editAuditId="edit-audit-1";
  await assertFails((async()=>{
    await runTransaction(db,async(tx)=>{
      tx.update(depositRef,{amount:30,lastAuditId:editAuditId});
    });
  })());
  const adminDb=actor("admin");
  await assertSucceeds(runTransaction(adminDb,async(tx)=>{
    tx.update(doc(adminDb,depositRef.path),{amount:30,lastAuditId:editAuditId});
    tx.set(doc(adminDb,`messes/${messId}/membershipAudit/${editAuditId}`),
      audit(messId,depositId,editAuditId,"legacy_deposit_edited","admin","admin"));
  }));
  const deleteAuditId=`legacy-deposit-delete-${depositId}`;
  await assertFails((async()=>{await runTransaction(db,async(tx)=>tx.delete(depositRef));})());
  await assertSucceeds(runTransaction(adminDb,async(tx)=>{
    tx.delete(doc(adminDb,depositRef.path));
    tx.set(doc(adminDb,`messes/${messId}/membershipAudit/${deleteAuditId}`),
      audit(messId,depositId,deleteAuditId,"legacy_deposit_deleted","admin","admin"));
  }));
});

test("Closed currency periods block legacy deposit edits and deletes",async()=>{
  const uid=`closed-period-admin-${randomUUID()}`;
  const messId=`closed-deposit-${randomUUID()}`, depositId="legacy-closed-1";
  await seed(messId,depositId,uid);
  await env.withSecurityRulesDisabled(async(ctx)=>{
    const db=ctx.firestore();
    await setDoc(doc(db,`messes/${messId}/settings/mess_settings`),{
      activeCurrencyPeriodId:null,lastClosedCurrencyPeriodId:"cp_closed",currencyVersion:2
    });
    await setDoc(doc(db,`messes/${messId}/currencyPeriods/cp_closed`),{
      periodId:"cp_closed",messId,currencyCode:"BDT",currencySymbol:"৳",sequence:2,status:"closed"
    });
  });
  const db=actor("admin");
  const depositRef=doc(db,`messes/${messId}/deposits/${depositId}`);
  await assertFails(runTransaction(db,async(tx)=>{
    tx.update(depositRef,{amount:35,lastAuditId:"closed-edit-audit"});
    tx.set(doc(db,`messes/${messId}/membershipAudit/closed-edit-audit`),
      audit(messId,depositId,"closed-edit-audit","legacy_deposit_edited","admin","admin"));
  }));
  await assertFails(runTransaction(db,async(tx)=>{
    tx.delete(depositRef);
    tx.set(doc(db,`messes/${messId}/membershipAudit/legacy-deposit-delete-${depositId}`),
      audit(messId,depositId,"legacy-deposit-delete-${depositId}","legacy_deposit_deleted","admin","admin"));
  }));
});
