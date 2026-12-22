import { validateMessConfiguration } from "./mess-config-helpers.mjs";

export class AuthFlowError extends Error {
  constructor(stage, cause){
    super(`${stage}: ${cause?.message || "Unknown error"}`);
    this.name = "AuthFlowError";
    this.stage = stage;
    this.code = typeof cause?.code === "string" ? cause.code : "";
    this.cause = cause;
  }
}

export async function runAuthStage(stage, operation){
  try{
    return await operation();
  }catch(error){
    if(error instanceof AuthFlowError){
      throw error;
    }
    throw new AuthFlowError(stage, error);
  }
}

export async function runLoginFlow({
  signIn,
  refreshUser,
  sendVerification,
  loadProfile
}){
  const credential = await runAuthStage("Firebase sign-in", signIn);
  const user = credential?.user;
  if(!user){
    throw new AuthFlowError(
      "Firebase sign-in",
      new Error("Firebase returned no authenticated user.")
    );
  }

  await runAuthStage("Authentication refresh", ()=>refreshUser(user));
  if(!user.emailVerified){
    await runAuthStage(
      "Email verification",
      ()=>sendVerification(user)
    );
    return {status:"verification-required", credential};
  }

  const profile = await runAuthStage(
    "User profile read",
    ()=>loadProfile(user)
  );
  return {status:"authenticated", credential, profile};
}

export async function runManagerRegistrationFlow({
  createAccount,
  signInExisting,
  refreshUser,
  sendVerification,
  ensureRecords,
  deferProvisioningUntilVerified = true
}){
  let credential;
  let resumedExistingAccount = false;

  try{
    credential = await runAuthStage(
      "Firebase account creation",
      createAccount
    );
  }catch(error){
    if(error.code !== "auth/email-already-in-use"){
      throw error;
    }
    credential = await runAuthStage(
      "Existing Firebase account sign-in",
      signInExisting
    );
    resumedExistingAccount = true;
  }

  const user = credential?.user;
  if(!user){
    throw new AuthFlowError(
      "Firebase account recovery",
      new Error("Firebase returned no authenticated user.")
    );
  }

  await runAuthStage("Authentication refresh", ()=>refreshUser(user));

  let verificationError = null;
  if(!user.emailVerified && deferProvisioningUntilVerified){
    try{
      await runAuthStage("Email verification", ()=>sendVerification(user));
    }catch(error){
      verificationError = error;
    }
    return {
      credential,
      user,
      resumedExistingAccount,
      verificationError,
      recordPlan: { created: false, pendingVerification: true }
    };
  }

  const recordPlan = await runAuthStage(
    "Registration profile and tenant setup",
    ()=>ensureRecords(user, resumedExistingAccount)
  );

  if(!user.emailVerified && recordPlan?.created !== false){
    try{
      await sendVerification(user);
    }catch(error){
      verificationError = new AuthFlowError("Email verification", error);
    }
  }

  return {
    credential,
    user,
    resumedExistingAccount,
    verificationError,
    recordPlan
  };
}

export function planManagerRegistrationRecords(
  user,
  details = {},
  options = {}
){
  const {managerName, messName} = details;
  const {
    profile = null,
    mess = null,
    settings = null,
    legacyProfileFound = false
  } = options;
  if(!user?.uid || !user.email){
    throw new Error("A signed-in email account is required.");
  }

  const email = user.email.trim().toLowerCase();
  const configuration = validateMessConfiguration({
    countryCode:details.countryCode || "BD",
    currencyCode:details.currencyCode || "BDT",
    language:details.language || "en"
  });
  if(profile){
    if(
      typeof profile.email !== "string"
      || profile.email.trim().toLowerCase() !== email
      || profile.role !== "manager"
      || profile.accountType !== "mess_manager"
      || profile.messId !== user.uid
      || profile.status !== "active"
    ){
      throw new Error(
        "This Firebase account already has a different user profile."
      );
    }
  }else if(legacyProfileFound){
    throw new Error(
      "A legacy account profile exists. Sign in to recover that account instead."
    );
  }

  if(profile && !user.emailVerified){
    return [];
  }

  if(mess && mess.ownerUid !== user.uid){
    throw new Error("The existing tenant belongs to a different account.");
  }
  if(settings && !mess){
    throw new Error("Tenant settings exist without the tenant owner record.");
  }

  const tenantName = mess ? mess.name : messName;
  if(typeof tenantName !== "string" || !tenantName.trim()){
    throw new Error("A valid mess name is required to complete registration.");
  }
  if(
    settings
    && typeof settings.messName === "string"
    && settings.messName
    && settings.messName !== tenantName
  ){
    throw new Error("The existing tenant settings do not match its owner record.");
  }

  const records = [];
  if(!profile){
    records.push({
      kind:"profile",
      data:{
        username:managerName,
        email:user.email,
        role:"manager",
        accountType:"mess_manager",
        messId:user.uid,
        status:"active",
        createdAt:new Date().toISOString()
      }
    });
  }
  if(!mess){
    records.push({
      kind:"mess",
      data:{
        name:tenantName,
        ownerUid:user.uid,
        createdAt:new Date().toISOString()
      }
    });
  }
  if(!settings){
    records.push({
      kind:"settings",
      data:{
        messName:tenantName,
        adminName:profile?.username || managerName,
        ...configuration,
        currencyVersion:1
      }
    });
  }
  return records;
}

export function formatAuthFlowError(error){
  const stage = error instanceof AuthFlowError
    ? error.stage
    : "Application operation";
  const code = error instanceof AuthFlowError && error.code
    ? ` (${error.code})`
    : "";
  const cause = error instanceof AuthFlowError
    ? error.cause
    : error;
  const message = cause?.message || "Unknown error";

  if(
    error instanceof AuthFlowError
    && error.stage !== "Firebase sign-in"
    && error.stage !== "Firebase account creation"
    && error.stage !== "Existing Firebase account sign-in"
  ){
    return `Firebase Authentication succeeded, but ${stage} failed${code}: ${message}`;
  }
  return `${stage} failed${code}: ${message}`;
}
