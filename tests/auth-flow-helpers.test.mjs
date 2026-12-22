import test from "node:test";
import assert from "node:assert/strict";

import {
  AuthFlowError,
  formatAuthFlowError,
  planManagerRegistrationRecords,
  runLoginFlow,
  runManagerRegistrationFlow
} from "../assets/js/auth-flow-helpers.mjs";

test("login distinguishes Firebase authentication from profile permission failure", async()=>{
  const calls = [];
  const permissionError = Object.assign(
    new Error("Missing or insufficient permissions."),
    {code:"permission-denied"}
  );

  await assert.rejects(
    runLoginFlow({
      signIn:async()=>{
        calls.push("sign-in");
        return {user:{emailVerified:true}};
      },
      refreshUser:async()=>calls.push("refresh"),
      sendVerification:async()=>calls.push("verify"),
      loadProfile:async()=>{
        calls.push("profile");
        throw permissionError;
      }
    }),
    (error)=>{
      assert.ok(error instanceof AuthFlowError);
      assert.equal(error.stage, "User profile read");
      assert.equal(error.code, "permission-denied");
      assert.match(formatAuthFlowError(error), /Authentication succeeded/);
      assert.match(formatAuthFlowError(error), /User profile read/);
      return true;
    }
  );
  assert.deepEqual(calls, ["sign-in", "refresh", "profile"]);
});

test("unverified login sends verification and never reads a profile", async()=>{
  const calls = [];
  const user = {emailVerified:false};
  const result = await runLoginFlow({
    signIn:async()=>({user}),
    refreshUser:async()=>calls.push("refresh"),
    sendVerification:async(receivedUser)=>{
      assert.equal(receivedUser, user);
      calls.push("verification");
    },
    loadProfile:async()=>calls.push("profile")
  });

  assert.equal(result.status, "verification-required");
  assert.deepEqual(calls, ["refresh", "verification"]);
});

test("registration retains Auth account after profile setup failure and resumes by UID", async()=>{
  const user = {
    uid:"auth-uid",
    email:"manager@example.com",
    emailVerified:false
  };
  let authAccountCreated = false;
  let recordsCreated = false;
  let setupAttempts = 0;
  const signInAttempts = [];

  async function ensureRecords(receivedUser){
    assert.equal(receivedUser.uid, user.uid);
    setupAttempts++;
    if(setupAttempts === 1){
      throw Object.assign(new Error("Missing or insufficient permissions."), {
        code:"permission-denied"
      });
    }
    if(!recordsCreated){
      recordsCreated = true;
    }
    return {created:recordsCreated};
  }

  await assert.rejects(
    runManagerRegistrationFlow({
      createAccount:async()=>{
        authAccountCreated = true;
        return {user};
      },
      signInExisting:async()=>({user}),
      refreshUser:async()=>{},
      sendVerification:async()=>{},
      ensureRecords,
      deferProvisioningUntilVerified:false
    }),
    (error)=>{
      assert.equal(error.stage, "Registration profile and tenant setup");
      assert.equal(error.code, "permission-denied");
      return true;
    }
  );
  assert.equal(authAccountCreated, true);
  assert.equal(recordsCreated, false);

  const result = await runManagerRegistrationFlow({
    createAccount:async()=>{
      throw Object.assign(new Error("Email already in use."), {
        code:"auth/email-already-in-use"
      });
    },
    signInExisting:async()=>{
      signInAttempts.push(user.uid);
      return {user};
    },
    refreshUser:async()=>{},
    sendVerification:async()=>{},
    ensureRecords,
    deferProvisioningUntilVerified:false
  });

  assert.equal(result.resumedExistingAccount, true);
  assert.equal(result.user.uid, user.uid);
  assert.deepEqual(signInAttempts, ["auth-uid"]);
  assert.equal(setupAttempts, 2);
  assert.equal(recordsCreated, true);
});

test("unverified registration sends verification and defers Mess creation", async()=>{
  const calls = [];
  const user = { uid:"pending-manager", email:"pending@example.com", emailVerified:false };
  const result = await runManagerRegistrationFlow({
    createAccount:async()=>({user}),
    signInExisting:async()=>({user}),
    refreshUser:async()=>calls.push("refresh"),
    sendVerification:async()=>calls.push("verification"),
    ensureRecords:async()=>calls.push("provision")
  });
  assert.equal(result.recordPlan.pendingVerification, true);
  assert.deepEqual(calls, ["refresh", "verification"]);
});


test("registration plans create only missing UID-owned records", ()=>{
  const user = {
    uid:"manager-uid",
    email:"Manager@Example.com",
    emailVerified:true
  };
  const profile = {
    email:"manager@example.com",
    role:"manager",
    accountType:"mess_manager",
    messId:"manager-uid",
    status:"active",
    username:"Manager"
  };

  assert.deepEqual(
    planManagerRegistrationRecords(
      user,
      {managerName:"Changed name", messName:"Changed mess"},
      {
        profile,
        mess:{ownerUid:"manager-uid", name:"Existing mess"},
        settings:{messName:"Existing mess"}
      }
    ),
    []
  );

  const missingSettings = planManagerRegistrationRecords(
    user,
    {managerName:"Changed name", messName:"Changed mess"},
    {
      profile,
      mess:{ownerUid:"manager-uid", name:"Existing mess"}
    }
  );
  assert.deepEqual(missingSettings, [{
    kind:"settings",
    data:{messName:"Existing mess", adminName:"Manager", countryCode:"BD", currencyCode:"BDT", currency:"৳", currencyName:"Bangladeshi Taka", language:"en", currencyVersion:1}
  }]);
});

test("registration refuses legacy profiles and conflicting tenant ownership", ()=>{
  const user = {
    uid:"manager-uid",
    email:"manager@example.com",
    emailVerified:true
  };
  assert.throws(
    ()=>planManagerRegistrationRecords(
      user,
      {managerName:"Manager", messName:"New mess"},
      {legacyProfileFound:true}
    ),
    /legacy account profile exists/
  );

  assert.throws(
    ()=>planManagerRegistrationRecords(
      user,
      {managerName:"Manager", messName:"New mess"},
      {mess:{ownerUid:"other-uid", name:"Existing mess"}}
    ),
    /belongs to a different account/
  );
});

test("new mess provisioning persists the selected country currency and language", ()=>{
  const records = planManagerRegistrationRecords(
    {uid:"new-manager",email:"new@example.com",emailVerified:true},
    {managerName:"New Manager",messName:"New Mess",countryCode:"AE",currencyCode:"AED",language:"bn"}
  );
  const settings = records.find((record)=>record.kind === "settings").data;
  assert.equal(settings.countryCode,"AE");
  assert.equal(settings.currencyCode,"AED");
  assert.equal(settings.currency,"د.إ");
  assert.equal(settings.language,"bn");
  assert.equal(settings.currencyVersion,1);
});
