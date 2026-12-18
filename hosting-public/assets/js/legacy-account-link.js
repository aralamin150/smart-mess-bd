import {
  doc,
  getDocFromServer,
  runTransaction
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

export async function loadOrLinkProfile(db, user){
  if(!user.emailVerified || !user.email){
    return null;
  }

  const profileRef = doc(db, "users", user.uid);
  const profile = await getDocFromServer(profileRef);
  if(profile.exists()){
    return profile.data();
  }

  const approvalRef = doc(db, "legacyAccountLinks", user.email.trim().toLowerCase());
  try{
    return await runTransaction(db, async(transaction)=>{
      const current = await transaction.get(profileRef);
      if(current.exists()){
        return current.data();
      }

      const approval = (await transaction.get(approvalRef)).data();
      if(approval?.state !== "approved" || approval.uid !== user.uid){
        return null;
      }

      const linked = {
        username: approval.legacyUsername,
        legacyUsername: approval.legacyUsername,
        email: user.email,
        role: approval.role,
        status: approval.profileStatus,
        messId: approval.messId
      };
      transaction.set(profileRef, linked);
      return linked;
    });
  }catch(error){
    if(error.code){
      const current = await getDocFromServer(profileRef).catch(()=>null);
      if(current?.exists()){
        return current.data();
      }
    }
    throw error;
  }
}
