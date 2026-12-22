import { runManagerRegistrationFlow } from "./auth-flow-helpers.mjs";
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { doc, getDoc, writeBatch } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { planManagerRegistrationRecords } from "./auth-flow-helpers.mjs";

export function registerMessManager(auth, db, { email, password, managerName, messName, countryCode = "BD", currencyCode = "BDT", language = "en" }, options = {}){
  return runManagerRegistrationFlow({
    createAccount: ()=>createUserWithEmailAndPassword(auth, email, password),
    signInExisting: ()=>signInWithEmailAndPassword(auth, email, password),
    refreshUser: async(user)=>{
      await user.reload();
      await user.getIdToken(true);
    },
    sendVerification: sendEmailVerification,
    ensureRecords: (user)=>options.ensureRecords
      ? options.ensureRecords(user, { managerName, messName, countryCode, currencyCode, language })
      : ensureManagerRecords(auth, db, user, { managerName, messName, countryCode, currencyCode, language }),
    deferProvisioningUntilVerified: options.deferProvisioningUntilVerified !== false
  });
}

async function ensureManagerRecords(auth, db, user, details){
  if(!user.emailVerified) throw new Error("Verify the account email before creating the Mess.");
  if(!db) throw new Error("Firestore is not initialized.");
  const profileRef = doc(db, "users", user.uid);
  const messRef = doc(db, "messes", user.uid);
  const settingsRef = doc(db, "messes", user.uid, "settings", "mess_settings");
  // The owner can always read their own profile. Read tenant documents only
  // after that profile proves ownership; Firestore Rules intentionally deny
  // probing another or not-yet-owned tenant.
  const profileSnap = await getDoc(profileRef);
  if(profileSnap.exists()){
    const [messSnap, settingsSnap] = await Promise.all([getDoc(messRef), getDoc(settingsRef)]);
    if(!messSnap.exists() || !settingsSnap.exists()){
      throw new Error("Existing account records are incomplete. Contact the administrator; no existing data was changed.");
    }
    const profile = profileSnap.data(), mess = messSnap.data();
    if(profile.email?.trim().toLowerCase() !== user.email.trim().toLowerCase() || profile.messId !== user.uid || mess.ownerUid !== user.uid){
      throw new Error("Existing account records do not match this signed-in owner.");
    }
    return { created:false, messId:user.uid, legacy:true };
  }
  const records = planManagerRegistrationRecords(user, details);
  const batch = writeBatch(db);
  for(const record of records){
    if(record.kind === "profile") batch.set(profileRef, record.data);
    else if(record.kind === "mess") batch.set(messRef, record.data);
    else if(record.kind === "settings") batch.set(settingsRef, record.data);
  }
  await batch.commit();
  const [savedProfile, savedMess, savedSettings] = await Promise.all([getDoc(profileRef), getDoc(messRef), getDoc(settingsRef)]);
  if(!savedProfile.exists() || !savedMess.exists() || !savedSettings.exists()) throw new Error("Mess creation could not be verified after saving.");
  return { created:true, messId:user.uid, legacy:false };
}

export function managerRegistrationMessage({ recordPlan, verificationError, user }){
  if(verificationError){
    return "যাচাইকরণ ইমেইল পাঠানো যায়নি। কিছুক্ষণ পর একই তথ্য দিয়ে আবার চেষ্টা করুন।";
  }
  if(!user.emailVerified){
    return "যাচাইকরণ ইমেইল পাঠানো হয়েছে। ইমেইল যাচাই করে একই ফর্মে আবার নিবন্ধন সম্পন্ন করুন। এখনো কোনো মেস তৈরি করা হয়নি।";
  }
  if(recordPlan?.legacy){
    return "আপনার আগের মেসের নিবন্ধন ও ID অপরিবর্তিত রাখা হয়েছে।";
  }
  return recordPlan.created ? `মেস নিবন্ধন সম্পন্ন হয়েছে। Mess ID: ${recordPlan.messId}` : `এই মেসের নিবন্ধন আগেই সম্পন্ন হয়েছে। Mess ID: ${recordPlan.messId}`;
}

export function managerRegistrationError(error){
  if(error.stage === "Registration profile and tenant setup"){
    if(error.code){
      return "মেস নিবন্ধন সম্পন্ন হয়নি। ইমেইল যাচাই করে একই ইমেইল ও পাসওয়ার্ড দিয়ে আবার চেষ্টা করুন।";
    }
    return error.cause.message;
  }
  if(error.stage === "Existing Firebase account sign-in"){
    return "বিদ্যমান অ্যাকাউন্টে সাইন ইন করা যায়নি। ইমেইল ও পাসওয়ার্ড পরীক্ষা করুন।";
  }
  return "অ্যাকাউন্ট তৈরি করা যায়নি। আবার চেষ্টা করুন।";
}
