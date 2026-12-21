import { runManagerRegistrationFlow } from "./auth-flow-helpers.mjs";
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFunctions,
  httpsCallable
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";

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
      : ensureManagerRecords(auth, user, { managerName, messName, countryCode, currencyCode, language }),
    deferProvisioningUntilVerified: options.deferProvisioningUntilVerified !== false
  });
}

async function ensureManagerRecords(auth, user, details){
  if(!user.emailVerified){
    throw new Error("Verify the account email before creating the Mess.");
  }
  const provision = httpsCallable(getFunctions(auth.app, "asia-south1"), "provisionMess");
  const result = await provision({
    managerName: details.managerName,
    messName: details.messName,
    countryCode: details.countryCode,
    currencyCode: details.currencyCode,
    language: details.language
  });
  const data = result.data || {};
  if(typeof data.messId !== "string" || !data.messId){
    throw new Error("The secure service did not return a valid Mess ID.");
  }
  return {
    created: data.created === true,
    messId: data.messId,
    legacy: data.legacy === true
  };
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
