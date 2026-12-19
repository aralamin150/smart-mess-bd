import { runManagerRegistrationFlow, planManagerRegistrationRecords } from "./auth-flow-helpers.mjs";
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  doc,
  getDocFromServer,
  runTransaction
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export function registerMessManager(auth, db, { email, password, managerName, messName, countryCode = "BD", currencyCode = "BDT", language = "en" }){
  return runManagerRegistrationFlow({
    createAccount: ()=>createUserWithEmailAndPassword(auth, email, password),
    signInExisting: ()=>signInWithEmailAndPassword(auth, email, password),
    refreshUser: async(user)=>{
      await user.reload();
      await user.getIdToken(true);
    },
    sendVerification: sendEmailVerification,
    ensureRecords: (user)=>ensureManagerRecords(db, user, { managerName, messName, countryCode, currencyCode, language })
  });
}

async function ensureManagerRecords(db, user, details){
  const profileRef = doc(db, "users", user.uid);
  const messRef = doc(db, "messes", user.uid);
  const settingsRef = doc(messRef, "settings", "mess_settings");

  async function readExisting(read){
    const current = (await read(profileRef)).data();
    if(!current){
      return null;
    }
    if(typeof current.email !== "string"
      || current.email.trim().toLowerCase() !== user.email.trim().toLowerCase()
      || current.role !== "manager"
      || current.accountType !== "mess_manager"
      || current.messId !== user.uid
      || !["active", "Active"].includes(current.status)){
      throw new Error("এই অ্যাকাউন্টে আগে থেকেই অন্য একটি প্রোফাইল আছে। অ্যাডমিনের সঙ্গে যোগাযোগ করুন।");
    }
    if(user.emailVerified){
      const [mess, settings] = await Promise.all([read(messRef), read(settingsRef)]);
      if(!mess.exists() || mess.data().ownerUid !== user.uid || !settings.exists()){
        throw new Error("আগের নিবন্ধন অসম্পূর্ণ। অ্যাডমিনের সঙ্গে যোগাযোগ করুন।");
      }
    }
    return { created: false };
  }

  try{
    return await runTransaction(db, async(transaction)=>{
      const existing = await readExisting(ref=>transaction.get(ref));
      if(existing){
        return existing;
      }

      const [profileRecord, messRecord, settingsRecord] = planManagerRegistrationRecords(user, details);
      transaction.set(profileRef, profileRecord.data);
      transaction.set(messRef, messRecord.data);
      transaction.set(settingsRef, settingsRecord.data);
      return { created: true };
    });
  }catch(error){
    if(error.code){
      // Another submission may have committed the records while this write was in flight.
      const existing = await readExisting(getDocFromServer).catch(()=>null);
      if(existing){
        return existing;
      }
    }
    throw error;
  }
}

export function managerRegistrationMessage({ recordPlan, verificationError, user }){
  if(verificationError){
    return "মেস নিবন্ধন সম্পন্ন হয়েছে। যাচাইকরণ ইমেইল পাঠানো যায়নি। আবার সাইন ইন করে চেষ্টা করুন।";
  }
  if(!user.emailVerified){
    return "মেস নিবন্ধন আছে। সাইন ইন করতে ইমেইল যাচাই করুন।";
  }
  return recordPlan.created ? "মেস নিবন্ধন সম্পন্ন হয়েছে।" : "এই মেসের নিবন্ধন আগেই সম্পন্ন হয়েছে।";
}

export function managerRegistrationError(error){
  if(error.stage === "Registration profile and tenant setup"){
    if(error.code){
      return "মেস নিবন্ধন সম্পন্ন হয়নি। একই ইমেইল ও পাসওয়ার্ড দিয়ে আবার চেষ্টা করুন। সমস্যা থাকলে অ্যাডমিনের সঙ্গে যোগাযোগ করুন।";
    }
    return error.cause.message;
  }
  if(error.stage === "Existing Firebase account sign-in"){
    return "বিদ্যমান অ্যাকাউন্টে সাইন ইন করা যায়নি। ইমেইল ও পাসওয়ার্ড পরীক্ষা করুন।";
  }
  return "অ্যাকাউন্ট তৈরি করা যায়নি। আবার চেষ্টা করুন।";
}
