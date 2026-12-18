import { auth, db } from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, getDoc, getDocs } from "../../firebase/tenant-data.js";

const state = document.getElementById("subscriptionState");
const content = document.getElementById("subscriptionContent");
const setText = (id, value) => { const element = document.getElementById(id); if(element) element.textContent = value; };
const money = (cents) => `${(Number(cents || 0) / 100).toFixed(2)} BDT`;
const formatDate = (value) => {
  if(!value) return "Not specified";
  const date = value?.toDate ? value.toDate() : new Date(value);
  return Number.isNaN(date.getTime()) ? "Not specified" : date.toLocaleDateString();
};

function fail(message){
  state.className = "alert alert-danger";
  state.textContent = message;
}

onAuthStateChanged(auth, async(user)=>{
  if(!user){ fail("Sign in with an approved account to view subscription details."); return; }
  try{
    const profileSnapshot = await getDoc(doc(db, "users", user.uid));
    if(!profileSnapshot.exists()) throw new Error("Your tenant profile could not be verified.");
    const profile = profileSnapshot.data();
    const messId = profile.messId;
    if(!messId || !["admin", "manager"].includes(profile.role) || profile.status === "disabled"){
      throw new Error("Only an active Mess Admin or Manager can view subscription details.");
    }
    const [messSnapshot, planSnapshot, gatewaySnapshot] = await Promise.all([
      getDoc(doc(db, "messes", messId)),
      getDocs(collection(db, "subscriptionPlans")),
      getDoc(doc(db, "subscriptionSettings", "config"))
    ]);
    const mess = messSnapshot.exists() ? messSnapshot.data() : {};
    const subscription = profile.subscription || mess.subscription || {};
    const plan = subscription.plan || profile.subscriptionPlan || mess.subscriptionPlan || "Not assigned";
    const statusValue = String(subscription.status || profile.subscriptionStatus || mess.subscriptionStatus || "active");
    setText("subscriptionIntro", `${mess.name || "Your Mess"} · access is controlled by the approved tenant record.`);
    setText("currentPlan", plan);
    setText("subscriptionStatus", statusValue.replaceAll("_", " "));
    document.getElementById("subscriptionStatus")?.classList.toggle("warning", !["active", "trial", "paid"].includes(statusValue.toLowerCase()));
    setText("subscriptionExpiry", formatDate(subscription.expiresAt || profile.subscriptionExpiresAt || mess.subscriptionExpiresAt));
    setText("subscriptionMess", mess.name || messId);
    setText("subscriptionOwner", mess.ownerUid ? `Owner: ${mess.ownerUid}` : "Tenant ID: " + messId);
    const plans = planSnapshot.docs.map((item)=>({ id:item.id, ...item.data() })).filter((item)=>item.enabled);
    const wrapper = document.querySelector("[data-plan-request]")?.closest(".row");
    if(plans.length && wrapper){
      setText("plansTitle", "Available plans configured by Admin");
      wrapper.innerHTML = plans.map((item)=>`<div class="col-md-4"><article class="subscription-card ${item.id === plan ? "featured" : ""}"><h3 class="h5">${String(item.name).replaceAll("<", "&lt;")}</h3><p class="text-muted">${String(item.description || "").replaceAll("<", "&lt;")}</p><p class="h4">${money(item.priceCents)} <small class="text-muted">/${item.billingInterval}</small></p><ul>${(item.features || []).map((feature)=>`<li>${String(feature).replaceAll("<", "&lt;")}</li>`).join("")}</ul><button class="btn btn-outline-success w-100" data-plan-request="${String(item.name).replaceAll('"','&quot;')}">Request ${String(item.name).replaceAll("<", "&lt;")}</button></article></div>`).join("");
      wrapper.querySelectorAll("[data-plan-request]").forEach((button)=>button.addEventListener("click",()=>showRequest(button.dataset.planRequest)));
    }
    const gateway = gatewaySnapshot.exists() ? gatewaySnapshot.data() : null;
    if(gateway?.enabled && gateway.provider !== "none"){
      setText("gatewaySummary", `${gateway.merchantName || gateway.provider} is available in ${gateway.mode} mode.`);
      setText("gatewayInstructions", gateway.instructions || "Follow the administrator's payment instructions.");
    }else{
      setText("gatewaySummary", "No online gateway has been enabled by the administrator. Manual approval may still be available.");
    }
    state.hidden = true;
    content.hidden = false;
  }catch(error){ fail(error.message || "Subscription details could not be loaded."); }
});

function showRequest(plan){
  const message = document.getElementById("subscriptionRequestMessage");
  if(!message) return;
  message.hidden = false;
  message.textContent = `${plan} request noted locally. Ask the Mess owner or support to approve it; no billing or access change was made.`;
}

document.querySelectorAll("[data-plan-request]").forEach((button)=>button.addEventListener("click",()=>showRequest(button.dataset.planRequest)));
