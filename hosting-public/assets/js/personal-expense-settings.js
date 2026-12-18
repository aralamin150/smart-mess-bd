import { auth, db } from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  currentMessId,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp
} from "../../firebase/tenant-data.js";
import { canManageExpenses, isPersonalExpenseEnabled } from "./expense-helpers.mjs";

const panel = document.getElementById("personalExpenseSettings");
const toggle = document.getElementById("personalExpenseEnabled");
toggle.disabled = true;
const status = document.getElementById("personalExpenseSettingStatus");
const authReady = new Promise((resolve)=>{
  let unsubscribe = ()=>{};
  unsubscribe = onAuthStateChanged(auth, (user)=>{
    unsubscribe();
    resolve(user);
  });
});

function showStatus(text, isError = false){
  status.textContent = text;
  status.className = `small mt-2 ${isError ? "text-danger" : "text-muted"}`;
}

async function initialize(){
  try{
    const user = auth.currentUser || await authReady;
    if(!user) throw new Error("Sign in as a Mess Manager/Admin to change this setting.");
    const messId = currentMessId();
    const profileSnapshot = await getDoc(doc(db, "users", user.uid));
    if(!profileSnapshot.exists() || !canManageExpenses(profileSnapshot.data(), messId)){
      panel.hidden = true;
      return;
    }

    panel.hidden = false;
    const settingSnapshot = await getDoc(doc(db, "moduleSettings", "personalExpense"));
    toggle.checked = settingSnapshot.exists() &&
      isPersonalExpenseEnabled(settingSnapshot.data());
    showStatus(toggle.checked
      ? "Personal Expense is enabled for this mess."
      : "Personal Expense is disabled. Existing records are preserved.");
    toggle.disabled = false;
  }catch(error){
    console.error("Unable to load Personal Expense setting:", error);
    toggle.disabled = true;
    showStatus(error.message || "Unable to load module settings.", true);
  }
}

toggle.addEventListener("change", async()=>{
  if(toggle.disabled) return;
  const enabled = toggle.checked;
  const previous = !enabled;
  if(!enabled && !confirm(
    "Disable Personal Expense? Existing records will remain stored and accessible to authorized managers."
  )){
    toggle.checked = true;
    return;
  }

  toggle.disabled = true;
  try{
    const user = auth.currentUser || await authReady;
    if(!user) throw new Error("Sign in again before changing settings.");
    const messId = currentMessId();
    const profileSnapshot = await getDoc(doc(db, "users", user.uid));
    if(!profileSnapshot.exists() || !canManageExpenses(profileSnapshot.data(), messId)){
      throw new Error("Only an active Manager/Admin can change this setting.");
    }
    const settingRef = doc(db, "moduleSettings", "personalExpense");
    const auditId = crypto.randomUUID();
    const auditRef = doc(db, "membershipAudit", auditId);
    await runTransaction(db, async(transaction)=>{
      const current = await transaction.get(settingRef);
      const before = current.exists() && isPersonalExpenseEnabled(current.data());
      if(before === enabled) return;
      transaction.set(settingRef, {
        enabled,
        messId,
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
        lastAuditId: auditId
      });
      transaction.set(auditRef, {
        recordType: "expense",
        messId,
        actorUid: user.uid,
        actorRole: profileSnapshot.data().role,
        recordId: "moduleSettings/personalExpense",
        action: enabled
          ? "personal_expense_enabled"
          : "personal_expense_disabled",
        before: { enabled: before },
        after: { enabled },
        reason: null,
        createdAt: serverTimestamp()
      });
    });
    showStatus(enabled
      ? "Personal Expense enabled. Existing history is unchanged."
      : "Personal Expense disabled. Existing history is preserved.");
  }catch(error){
    console.error("Personal Expense setting update failed:", error);
    toggle.checked = previous;
    showStatus(error.message || "Unable to save the setting.", true);
  }finally{
    toggle.disabled = false;
  }
});

initialize();
