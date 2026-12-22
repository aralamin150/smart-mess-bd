import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";

const db = () => getFirestore();
const OPTIONS = { enforceAppCheck: process.env.ENFORCE_APP_CHECK === "true" };
// Keep the Global Admin identity consistent with the main callable backend.
const GLOBAL_ADMIN_UID = process.env.GLOBAL_ADMIN_UID || "PGtTb4jI9sSSLKiDjavxijlU5ft2";
const CURRENCIES: Record<string,{countryCode:string;symbol:string}> = {
  BDT:{countryCode:"BD",symbol:"৳"},INR:{countryCode:"IN",symbol:"₹"},USD:{countryCode:"US",symbol:"$"},
  GBP:{countryCode:"GB",symbol:"£"},AED:{countryCode:"AE",symbol:"د.إ"},SAR:{countryCode:"SA",symbol:"﷼"},
  QAR:{countryCode:"QA",symbol:"ر.ق"},KWD:{countryCode:"KW",symbol:"د.ك"},OMR:{countryCode:"OM",symbol:"ر.ع."},
  BHD:{countryCode:"BH",symbol:"د.ب"},MYR:{countryCode:"MY",symbol:"RM"},SGD:{countryCode:"SG",symbol:"S$"},
  CAD:{countryCode:"CA",symbol:"C$"},AUD:{countryCode:"AU",symbol:"A$"},EUR:{countryCode:"EU",symbol:"€"},
  JPY:{countryCode:"JP",symbol:"¥"},KRW:{countryCode:"KR",symbol:"₩"},TRY:{countryCode:"TR",symbol:"₺"},
  PKR:{countryCode:"PK",symbol:"₨"},NPR:{countryCode:"NP",symbol:"रू"},LKR:{countryCode:"LK",symbol:"Rs"},
  ZAR:{countryCode:"ZA",symbol:"R"}
};

type Actor = { uid: string; messId: string; role: string; name: string };
function input(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HttpsError("invalid-argument","Request must be an object.");
  return value as Record<string, unknown>;
}
function id(value: unknown, field: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,120}$/.test(value)) throw new HttpsError("invalid-argument",field+" is invalid.");
  return value;
}
function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
function reason(value: unknown): string {
  if (typeof value !== "string" || value.trim().length < 8 || value.length > 500) throw new HttpsError("invalid-argument","A reason of at least 8 characters is required.");
  return value.trim();
}
async function actorFor(request: { auth?: { uid: string; token: Record<string, unknown> } | null }, messId: string): Promise<Actor> {
  if (!request.auth?.uid || request.auth.token.email_verified !== true) throw new HttpsError("unauthenticated","Verified sign-in is required.");
  const uid = request.auth.uid;
  const [profileSnap, messSnap, membershipSnap] = await Promise.all([
    db().doc(`users/${uid}`).get(),
    db().doc(`messes/${messId}`).get(),
    db().doc(`messes/${messId}/memberships/${uid}`).get()
  ]);
  const profile = profileSnap.data(), m = messSnap.data();
  const membership = membershipSnap.exists ? membershipSnap.data() : null;
  const actor = membership ? { ...profile, ...membership } : profile;
  const globalAdmin = GLOBAL_ADMIN_UID === uid && request.auth.token.globalAdmin === true;
  const expiry = profile?.subscriptionExpiresAt && typeof profile.subscriptionExpiresAt.toMillis === "function"
    ? profile.subscriptionExpiresAt.toMillis()
    : typeof profile?.subscriptionExpiresAt === "number" ? profile.subscriptionExpiresAt : null;
  const subscriptionValid = profile?.subscriptionStatus === undefined ||
    ["active","trial","paid"].includes(String(profile.subscriptionStatus));
  if (!profile || !actor || !m || typeof m.ownerUid !== "string" ||
      (!globalAdmin && !membership && profile.messId !== messId) ||
      !["active","Active"].includes(String(profile.status ?? "active")) ||
      !["active","Active"].includes(String(actor.status ?? "active")) ||
      !subscriptionValid || (expiry !== null && expiry < Date.now()) ||
      (!globalAdmin && actor.role !== "admin")) {
    throw new HttpsError("permission-denied","Only an active Mess Admin or the configured Global Admin may manage currency periods.");
  }
  return {uid,messId,role:globalAdmin ? "admin" : String(actor.role),name:String(profile.username ?? profile.name ?? "Global Admin")};
}
function currencyData(data: Record<string, unknown>) {
  const currencyCode = data.currencyCode;
  const currency = typeof currencyCode === "string" ? CURRENCIES[currencyCode] : undefined;
  if (!currency) throw new HttpsError("invalid-argument","Unsupported currency code.");
  if (data.countryCode !== currency.countryCode) throw new HttpsError("invalid-argument","Country and currency do not match.");
  const startDate = data.startDate;
  if (!isValidIsoDate(startDate) || startDate > new Date().toISOString().slice(0,10)) throw new HttpsError("invalid-argument","A valid start date not later than today is required.");
  const currencySymbol = typeof data.currencySymbol === "string" ? data.currencySymbol.trim() : "";
  if (currencySymbol !== currency.symbol) throw new HttpsError("invalid-argument","Currency symbol does not match the selected currency.");
  return {currencyCode,currencySymbol,countryCode:currency.countryCode,startDate};
}

export const openCurrencyPeriod = onCall(OPTIONS, async (request) => {
  const data = input(request.data), messId = id(data.messId,"messId"), actor = await actorFor(request,messId);
  const {currencyCode,currencySymbol,countryCode,startDate} = currencyData(data);
  const periodId = `cp_${startDate.replaceAll("-","")}_${currencyCode}`;
  const settingsRef = db().doc(`messes/${messId}/settings/mess_settings`);
  const periodRef = db().doc(`messes/${messId}/currencyPeriods/${periodId}`);
  const auditRef = db().collection(`messes/${messId}/currencyPeriodAudit`).doc();
  return db().runTransaction(async tx => {
    const [settingsSnap,periodSnap] = await Promise.all([tx.get(settingsRef),tx.get(periodRef)]);
    const settings = settingsSnap.data() ?? {};
    const activeId = settings.activeCurrencyPeriodId;
    if (activeId) {
      const activeSnap = await tx.get(db().doc(`messes/${messId}/currencyPeriods/${String(activeId)}`));
      if (activeSnap.exists && ["open","closing"].includes(String(activeSnap.data()?.status))) throw new HttpsError("failed-precondition","Finish closing the active currency period before opening another.");
    }
    if (periodSnap.exists) throw new HttpsError("already-exists","This currency period already exists.");
    const previousCurrency = typeof settings.currencyCode === "string" ? settings.currencyCode : "BDT";
    const configuredVersion=Number.isSafeInteger(settings.currencyVersion) && Number(settings.currencyVersion)>=1
      ? Number(settings.currencyVersion) : 1;
    const configuredCounter=Number.isSafeInteger(settings.currencyVersionCounter) && Number(settings.currencyVersionCounter)>=1
      ? Number(settings.currencyVersionCounter) : configuredVersion;
    const currentVersion=Math.max(configuredVersion,configuredCounter);
    if(currentVersion>=10000) throw new HttpsError("failed-precondition","Currency period version limit reached.");
    const record = {periodId,messId,currencyCode,currencySymbol,countryCode,startDate,endDate:null,status:"open",sequence:currentVersion+1,previousPeriodId:activeId ?? null,previousCurrencyCode:previousCurrency,openedAt:FieldValue.serverTimestamp(),openedBy:actor.uid,openedByName:actor.name,createdAt:FieldValue.serverTimestamp()};
    tx.create(periodRef,record);
    tx.set(settingsRef,{currencyCode,currency:currencySymbol,countryCode,currencyVersion:record.sequence,currencyVersionCounter:record.sequence,activeCurrencyPeriodId:periodId,currencyEffectiveAt:FieldValue.serverTimestamp(),updatedAt:FieldValue.serverTimestamp(),updatedBy:actor.uid},{merge:true});
    tx.create(auditRef,{messId,periodId,action:"opened",actorUid:actor.uid,actorRole:actor.role,reason:typeof data.reason==="string"?data.reason.slice(0,500):"New currency period",before:{currencyCode:previousCurrency},after:{currencyCode},createdAt:FieldValue.serverTimestamp()});
    return {periodId,currencyCode,status:"open"};
  });
});

export const closeCurrencyPeriod = onCall(OPTIONS, async request => {
  const data=input(request.data), messId=id(data.messId,"messId"), periodId=id(data.periodId,"periodId"), actor=await actorFor(request,messId), closeReason=reason(data.reason);
  const periodRef=db().doc(`messes/${messId}/currencyPeriods/${periodId}`), settingsRef=db().doc(`messes/${messId}/settings/mess_settings`), auditRef=db().collection(`messes/${messId}/currencyPeriodAudit`).doc();
  const endDate=typeof data.endDate==="string"?data.endDate:new Date().toISOString().slice(0,10);
  if(!isValidIsoDate(endDate) || endDate > new Date().toISOString().slice(0,10)) throw new HttpsError("invalid-argument","A valid end date not later than today is required.");
  // First acquire a close lock. New entries must be rejected while the period is closing.
  const lockedPeriod = await db().runTransaction(async tx=>{
    const [periodSnap,settingsSnap]=await Promise.all([tx.get(periodRef),tx.get(settingsRef)]);
    if(!periodSnap.exists) throw new HttpsError("not-found","Currency period not found.");
    const period=periodSnap.data()!;
    if(period.status!=="open" && period.status!=="closing") throw new HttpsError("failed-precondition","Only an open or interrupted-closing period can be reconciled.");
    if(settingsSnap.data()?.activeCurrencyPeriodId!==periodId && period.status!=="closing") throw new HttpsError("failed-precondition","This is not the active currency period.");
    if(endDate < String(period.startDate)) throw new HttpsError("invalid-argument","End date cannot precede the period start.");
    if(period.status==="open") tx.update(periodRef,{status:"closing",closingAt:FieldValue.serverTimestamp(),closingBy:actor.uid,closeReason});
    return period;
  });
  const collections=["expenses","personalExpenses","deposits","fundTransactions","fundReconciliations"];
  const reconciliation:Record<string,{count:number;amountCents:number}>={};
  for(const collectionName of collections){
    const snapshot=await db().collection(`messes/${messId}/${collectionName}`)
      .where("currencyPeriodId","==",periodId).get();
    let amountCents=0;
    for(const document of snapshot.docs){
      const record=document.data();
      const cents=Number.isSafeInteger(record.amountCents) ? Number(record.amountCents)
        : Number.isFinite(record.amount) ? Math.round(Number(record.amount)*100) : 0;
      amountCents+=cents;
      if(!Number.isSafeInteger(amountCents)) throw new HttpsError("failed-precondition","Reconciliation total exceeds the supported range.");
    }
    reconciliation[collectionName]={count:snapshot.size,amountCents};
  }
  const totalRecords=Object.values(reconciliation).reduce((sum,item)=>sum+item.count,0);
  await db().runTransaction(async tx=>{
    const [periodSnap,settingsSnap]=await Promise.all([tx.get(periodRef),tx.get(settingsRef)]);
    if(!periodSnap.exists || periodSnap.data()?.status!=="closing") throw new HttpsError("aborted","Currency period close lock was lost.");
    const period=periodSnap.data()!;
    const summary={periodId,messId,currencyCode:period.currencyCode,currencySymbol:period.currencySymbol,
      currencyVersion:period.sequence,counts:reconciliation,totalRecords,
      reconciledAt:FieldValue.serverTimestamp(),reconciledBy:actor.uid};
    tx.update(periodRef,{status:"closed",endDate,closedAt:FieldValue.serverTimestamp(),closedBy:actor.uid,
      closedByName:actor.name,closeReason,reconciliation:summary});
    if(settingsSnap.data()?.activeCurrencyPeriodId===periodId){
      tx.set(settingsRef,{activeCurrencyPeriodId:null,lastClosedCurrencyPeriodId:periodId,updatedAt:FieldValue.serverTimestamp(),updatedBy:actor.uid},{merge:true});
    }
    tx.create(auditRef,{messId,periodId,action:"closed",actorUid:actor.uid,actorRole:actor.role,
      reason:closeReason,before:{status:"closing"},after:{status:"closed",totalRecords,counts:reconciliation},
      createdAt:FieldValue.serverTimestamp()});
  });
  return {periodId,status:"closed",totalRecords,reconciliation};
});

export const reopenCurrencyPeriod = onCall(OPTIONS, async request => {
  const data=input(request.data), messId=id(data.messId,"messId"), periodId=id(data.periodId,"periodId"), actor=await actorFor(request,messId), reopenReason=reason(data.reason);
  const periodRef=db().doc(`messes/${messId}/currencyPeriods/${periodId}`), settingsRef=db().doc(`messes/${messId}/settings/mess_settings`), auditRef=db().collection(`messes/${messId}/currencyPeriodAudit`).doc();
  return db().runTransaction(async tx=>{
    const [periodSnap,settingsSnap]=await Promise.all([tx.get(periodRef),tx.get(settingsRef)]);
    if(!periodSnap.exists) throw new HttpsError("not-found","Currency period not found.");
    if(periodSnap.data()?.status!=="closed") throw new HttpsError("failed-precondition","Only a closed period can be reopened.");
    const activeId=settingsSnap.data()?.activeCurrencyPeriodId;
    if(activeId) {
      const activeSnap=await tx.get(db().doc(`messes/${messId}/currencyPeriods/${String(activeId)}`));
      if(activeSnap.exists && ["open","closing"].includes(String(activeSnap.data()?.status))) throw new HttpsError("failed-precondition","Finish closing the current period before reopening another.");
    }
    const settings=settingsSnap.data() ?? {};
    const configuredVersion=Number.isSafeInteger(settings.currencyVersion) && Number(settings.currencyVersion)>=1
      ? Number(settings.currencyVersion) : Number(periodSnap.data()?.sequence) || 1;
    const configuredCounter=Number.isSafeInteger(settings.currencyVersionCounter) && Number(settings.currencyVersionCounter)>=1
      ? Number(settings.currencyVersionCounter) : configuredVersion;
    const versionCounter=Math.max(configuredVersion,configuredCounter,Number(periodSnap.data()?.sequence) || 1);
    tx.update(periodRef,{status:"open",endDate:null,reopenedAt:FieldValue.serverTimestamp(),reopenedBy:actor.uid,reopenReason});
    tx.set(settingsRef,{currencyCode:periodSnap.data()?.currencyCode,currency:periodSnap.data()?.currencySymbol,countryCode:periodSnap.data()?.countryCode,currencyVersion:periodSnap.data()?.sequence,currencyVersionCounter:versionCounter,activeCurrencyPeriodId:periodId,updatedAt:FieldValue.serverTimestamp(),updatedBy:actor.uid},{merge:true});
    tx.create(auditRef,{messId,periodId,action:"reopened",actorUid:actor.uid,actorRole:actor.role,reason:reopenReason,before:{status:"closed"},after:{status:"open"},createdAt:FieldValue.serverTimestamp()});
    return {periodId,status:"open"};
  });
});
