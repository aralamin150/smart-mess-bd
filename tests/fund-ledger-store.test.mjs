import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { runTenantTransaction } from "../assets/js/tenant-transaction.mjs";

const root = "projects/demo-fund-test/databases/(default)/documents";
const tenant = `${root}/messes/fixture`;
const transaction = "local-transaction";
const marker = Symbol("server timestamp");

async function withFirestoreStub(reply, run){
  const requests = [];
  const server = createServer(async(request,response)=>{
    const chunks = [];
    for await(const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString());
    const call = { path:request.url.slice(("/v1/" + root).length), body };
    requests.push(call);
    response.setHeader("Content-Type","application/json");
    const result = reply(call);
    response.writeHead(result.status || 200).end(JSON.stringify(result.body));
  });
  server.listen(0,"127.0.0.1");
  await once(server,"listening");
  const db = {
    toJSON:()=>({
      databaseId:{ projectId:"demo-fund-test", database:"(default)" },
      settings:{ host:`127.0.0.1:${server.address().port}`, ssl:false }
    })
  };
  const options = {
    db,
    user:{ emailVerified:true, getIdToken:async()=>"local-fixture-token" },
    messId:"fixture",
    timestamp:{ isEqual:(value)=>value === marker },
    operation:"Fund"
  };
  try{
    await run(options,requests);
  }finally{
    await new Promise((resolve)=>server.close(resolve));
  }
}

test("Fund reads the full ledger and commits linked writes in the same transaction", async()=>{
  await withFirestoreStub(({path,body})=>{
    if(path === ":beginTransaction") return {body:{transaction}};
    if(path === ":batchGet") return {body:[{missing:body.documents[0]}]};
    if(path === "/messes/fixture:runQuery") return {body:[{
      document:{ name:`${tenant}/fundTransactions/opening_balance`, fields:{
        amountCents:{integerValue:"1550"}, confirmedActual:{booleanValue:true}
      }}
    }]};
    return {body:{}};
  }, async(options,requests)=>{
    const ref = (path)=>({ firestore:options.db, path:`messes/fixture/${path}` });
    await runTenantTransaction(options, async(tx)=>{
      const ledger = await tx.getCollectionData("fundTransactions");
      assert.deepEqual(ledger,[{amountCents:1550,confirmedActual:true}]);
      assert.equal(await tx.get(ref("fundTransactions/outflow")),null);
      tx.create(ref("fundTransactions/outflow"),{amountCents:225,confirmedActual:true,createdAt:marker});
      tx.update(ref("expenses/bill"),{fundPaymentStatus:"paid",legacyAmount:2.25,updatedAt:marker});
    });
    assert.deepEqual(requests.map(({path})=>path),[
      ":beginTransaction","/messes/fixture:runQuery",":batchGet",":commit"
    ]);
    assert.ok(requests.slice(1).every(({body})=>body.transaction===transaction));
    const [create,update] = requests.at(-1).body.writes;
    assert.deepEqual(create.currentDocument,{exists:false});
    assert.deepEqual(create.update.fields,{
      amountCents:{integerValue:"225"}, confirmedActual:{booleanValue:true}
    });
    assert.deepEqual(create.updateTransforms,[{fieldPath:"createdAt",setToServerValue:"REQUEST_TIME"}]);
    assert.deepEqual(update.currentDocument,{exists:true});
    assert.deepEqual(update.updateMask,{fieldPaths:["fundPaymentStatus","legacyAmount"]});
    assert.deepEqual(update.update.fields.legacyAmount,{doubleValue:2.25});
    assert.deepEqual(update.updateTransforms,[{fieldPath:"updatedAt",setToServerValue:"REQUEST_TIME"}]);
  });
});

test("Fund rolls back a conflicted commit and never silently retries an actual payment", async()=>{
  await withFirestoreStub(({path})=>{
    if(path === ":beginTransaction") return {body:{transaction}};
    if(path === ":commit") return {status:409,body:{error:{status:"ABORTED"}}};
    return {body:{}};
  }, async(options,requests)=>{
    await assert.rejects(runTenantTransaction(options, (tx)=>{
      tx.create({firestore:options.db,path:"messes/fixture/fundTransactions/outflow"},{amountCents:225});
    }),/changed during this operation/);
    assert.deepEqual(requests.map(({path})=>path),[":beginTransaction",":commit",":rollback"]);
    assert.equal(requests.at(-1).body.transaction,transaction);
  });
});
