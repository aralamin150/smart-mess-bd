import { auth, db } from "../../firebase/firebase-config.js";
import { summarizeFundLedger, validateFundDepositLinks } from "./fund-helpers.mjs";
import { activateGlobalAdmin, saveGlobalMenuRegistry } from "./backend-client.js";
import { moneyToCents, sumMoneyInCents } from "./report-helpers.mjs";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc, tenantCollection, tenantDoc, updateDoc } from "../../firebase/tenant-data.js";
import { doc as rootDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const state = document.getElementById("adminState");
const content = document.getElementById("adminContent");
const setText = (id, value) => { const element = document.getElementById(id); if(element) element.textContent = value; };
const month = `${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,"0")}`;
const money = (cents) => `${(Number(cents || 0) / 100).toFixed(2)} BDT`;
const dateText = (value) => { const date = value?.toDate ? value.toDate() : new Date(value); return Number.isNaN(date.getTime()) ? "" : date.toLocaleString(); };
let adminUser = null;
let tenantId = null;
let plans = [];

function showError(message){ state.className = "alert alert-danger"; state.textContent = message; }
const defaultGlobalMenus = [{"id":"dashboard","label":"Dashboard","path":"dashboard.html","parentId":null,"icon":"🏠","order":10,"roles":["admin","manager","viewer"],"enabled":true},{"id":"members","label":"Members","path":"pages/members/members.html","parentId":null,"icon":"👥","order":20,"roles":["admin","manager","viewer"],"enabled":true},{"id":"meals","label":"Meals","path":"pages/meals/meals.html","parentId":null,"icon":"🍛","order":30,"roles":["admin","manager","viewer"],"enabled":true},{"id":"expenses","label":"Expenses","path":"pages/expenses/expenses.html","parentId":null,"icon":"💰","order":40,"roles":["admin","manager","viewer"],"enabled":true},{"id":"bills","label":"Bills","path":"pages/reports/Bills.html","parentId":null,"icon":"📄","order":50,"roles":["admin","manager","viewer"],"enabled":true},{"id":"reports","label":"Reports","path":"pages/reports/reports.html","parentId":null,"icon":"📊","order":60,"roles":["admin","manager","viewer"],"enabled":true},{"id":"deposits","label":"Deposit","path":"pages/deposits/deposit.html","parentId":null,"icon":"💳","order":70,"roles":["admin","manager","viewer"],"enabled":true},{"id":"bazar-duty","label":"Bazar Duty","path":"pages/bazar-duty/bazar-duty.html","parentId":null,"icon":"🛒","order":80,"roles":["admin","manager","viewer"],"enabled":true},{"id":"menu","label":"Menu","path":"pages/menu/menu.html","parentId":null,"icon":"🍽️","order":90,"roles":["admin","manager","viewer"],"enabled":true},{"id":"users","label":"Users","path":"pages/users/users.html","parentId":null,"icon":"🔐","order":100,"roles":["admin","manager"],"enabled":true},{"id":"settings","label":"Settings","path":"pages/settings/settings.html","parentId":null,"icon":"⚙️","order":110,"roles":["admin","manager"],"enabled":true},{"id":"admin-dashboard","label":"Admin Dashboard","path":"admin-dashboard.html","parentId":null,"icon":"🛠️","order":120,"roles":["admin"],"enabled":true},{"id":"admin-users","label":"Admin Users","path":"admin-users.html","parentId":"admin-dashboard","icon":"👤","order":130,"roles":["admin"],"enabled":true},{"id":"admin-activity","label":"Admin Activity","path":"admin-activity.html","parentId":"admin-dashboard","icon":"🧾","order":140,"roles":["admin"],"enabled":true},{"id":"developer","label":"Developer","path":"developer.html","parentId":null,"icon":"👨‍💻","order":150,"roles":["admin"],"enabled":true}];
let globalMenus = [];
let editingGlobalMenuId = null;

function menuStatus(message, error = false){
  const element = document.getElementById("globalMenuStatus");
  if(element){ element.textContent = message; element.className = "small align-self-center " + (error ? "text-danger" : "text-success"); }
}
function resetGlobalMenuForm(){
  const form = document.getElementById("globalMenuForm");
  if(!form) return;
  form.reset();
  editingGlobalMenuId = null;
  document.getElementById("globalMenuId").disabled = false;
  document.getElementById("globalMenuEnabled").checked = true;
  document.getElementById("globalMenuOrder").value = "100";
  document.querySelectorAll(".global-menu-role").forEach(input => input.checked = true);
  document.getElementById("globalMenuSave").textContent = "Save menu item";
  menuStatus("");
  renderGlobalMenus();
}
function renderGlobalMenus(){
  const rows = document.getElementById("globalMenuRows");
  const parent = document.getElementById("globalMenuParent");
  if(!rows || !parent) return;
  parent.replaceChildren();
  const rootOption = document.createElement("option");
  rootOption.value = "";
  rootOption.textContent = "Top-level menu";
  parent.append(rootOption);
  for(const entry of globalMenus){
    const option = document.createElement("option");
    option.value = entry.id;
    option.textContent = (entry.icon ? entry.icon + " " : "") + entry.label;
    option.disabled = entry.id === editingGlobalMenuId;
    parent.append(option);
  }
  rows.replaceChildren();
  if(!globalMenus.length){
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 6;
    cell.textContent = "No custom menu entries yet.";
    row.append(cell);
    rows.append(row);
    return;
  }
  for(const entry of [...globalMenus].sort((a,b)=>a.order-b.order || a.label.localeCompare(b.label))){
    const row = document.createElement("tr");
    const menuCell = document.createElement("td");
    menuCell.textContent = (entry.icon ? entry.icon + " " : "") + entry.label;
    const idCell = document.createElement("td");
    idCell.textContent = entry.id + (entry.parentId ? " / " + entry.parentId : " / top-level");
    const pathCell = document.createElement("td");
    pathCell.textContent = entry.path;
    const rolesCell = document.createElement("td");
    rolesCell.textContent = (entry.roles || []).join(", ");
    const statusCell = document.createElement("td");
    statusCell.textContent = entry.enabled ? "Enabled" : "Disabled";
    const actionCell = document.createElement("td");
    const edit = document.createElement("button");
    edit.type = "button"; edit.className = "btn btn-outline-primary btn-sm me-1"; edit.textContent = "Edit";
    edit.addEventListener("click",()=>editGlobalMenu(entry.id));
    const remove = document.createElement("button");
    remove.type = "button"; remove.className = "btn btn-outline-danger btn-sm"; remove.textContent = "Delete";
    remove.addEventListener("click",()=>deleteGlobalMenu(entry.id));
    actionCell.append(edit, remove);
    row.append(menuCell, idCell, pathCell, rolesCell, statusCell, actionCell);
    rows.append(row);
  }
}
function editGlobalMenu(id){
  const entry = globalMenus.find(item=>item.id===id);
  if(!entry) return;
  editingGlobalMenuId = id;
  document.getElementById("globalMenuId").value = entry.id;
  document.getElementById("globalMenuId").disabled = true;
  document.getElementById("globalMenuLabel").value = entry.label;
  document.getElementById("globalMenuPath").value = entry.path;
  document.getElementById("globalMenuParent").value = entry.parentId || "";
  document.getElementById("globalMenuIcon").value = entry.icon || "";
  document.getElementById("globalMenuOrder").value = String(entry.order ?? 100);
  document.getElementById("globalMenuEnabled").checked = entry.enabled !== false;
  document.querySelectorAll(".global-menu-role").forEach(input=>input.checked=(entry.roles||[]).includes(input.value));
  document.getElementById("globalMenuSave").textContent = "Update menu item";
  menuStatus("Editing " + entry.label);
  renderGlobalMenus();
}
async function persistGlobalMenus(nextMenus, successMessage){
  const save = document.getElementById("globalMenuSave");
  save.disabled = true;
  menuStatus("Saving securely…");
  try{
    const result = await saveGlobalMenuRegistry({ menus: nextMenus });
    globalMenus = nextMenus;
    resetGlobalMenuForm();
    menuStatus(successMessage + " · " + result.count + " menu item(s).");
  }catch(error){
    menuStatus(error.message || "Menu registry update failed.", true);
  }finally{
    save.disabled = false;
  }
}
async function deleteGlobalMenu(id){
  if(!confirm("Delete this menu and all its submenus?")) return;
  const removeIds = new Set([id]);
  let changed = true;
  while(changed){
    changed = false;
    for(const item of globalMenus){
      if(item.parentId && removeIds.has(item.parentId) && !removeIds.has(item.id)){
        removeIds.add(item.id); changed = true;
      }
    }
  }
  await persistGlobalMenus(globalMenus.filter(item=>!removeIds.has(item.id)), "Menu item(s) deleted and audited");
}
async function loadGlobalMenus(){
  document.getElementById("globalMenuPanel").hidden = false;
  const snapshot = await getDoc(rootDoc(db, "system", "uiRegistry"));
  globalMenus = snapshot.exists() && Array.isArray(snapshot.data().menus)
    ? snapshot.data().menus
    : defaultGlobalMenus.map(entry=>({...entry,roles:[...entry.roles]}));
  renderGlobalMenus();
  const form = document.getElementById("globalMenuForm");
  if(!form.dataset.bound){
    form.dataset.bound = "true";
    form.addEventListener("submit", async event=>{
      event.preventDefault();
      try{
        const id = document.getElementById("globalMenuId").value.trim().toLowerCase();
        const roles = [...document.querySelectorAll(".global-menu-role:checked")].map(input=>input.value);
        if(!roles.length) throw new Error("Select at least one role.");
        const entry = {
          id,
          label: document.getElementById("globalMenuLabel").value.trim(),
          path: document.getElementById("globalMenuPath").value.trim(),
          parentId: document.getElementById("globalMenuParent").value || null,
          icon: document.getElementById("globalMenuIcon").value.trim(),
          order: Number(document.getElementById("globalMenuOrder").value),
          enabled: document.getElementById("globalMenuEnabled").checked,
          roles
        };
        const next = editingGlobalMenuId
          ? globalMenus.map(item=>item.id===editingGlobalMenuId ? entry : item)
          : [...globalMenus, entry];
        await persistGlobalMenus(next, editingGlobalMenuId ? "Menu item updated and audited" : "Menu item added and audited");
      }catch(error){ menuStatus(error.message || "Check the menu fields.", true); }
    });
    document.getElementById("globalMenuReset").addEventListener("click",resetGlobalMenuForm);
  }
}
async function readCollection(name){
  try{ return (await getDocs(tenantCollection(db, tenantId, name))).docs.map((item)=>({...item.data(),id:item.id})); }
  catch(error){ return { error: error.message || "Permission denied" }; }
}
function centsFromAmount(value){
  const number = Number(value);
  if(!Number.isFinite(number) || number < 0 || number > 90071992547409.91) throw new Error("Enter a valid amount.");
  const cents = Math.round(number * 100);
  if(!Number.isSafeInteger(cents)) throw new Error("Amount is outside the supported range.");
  return cents;
}
function idFromName(name){ return String(name).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || `plan-${Date.now()}`; }
function statusMessage(id, message, error = false){ const element = document.getElementById(id); if(element){ element.textContent = message; element.className = `small mt-2 ${error ? "text-danger" : "text-success"}`; } }

async function loadPlans(){
  const snapshot = await getDocs(tenantCollection(db, tenantId, "subscriptionPlans"));
  plans = snapshot.docs.map((item)=>({id:item.id,...item.data()}));
  const rows = document.getElementById("planRows");
  const select = document.getElementById("paymentPlan");
  rows.innerHTML = plans.length ? plans.map((plan)=>`<tr><td>${String(plan.name).replaceAll("<", "&lt;")}</td><td>${money(plan.priceCents)}</td><td><span class="badge ${plan.enabled ? "text-bg-success" : "text-bg-secondary"}">${plan.enabled ? "Enabled" : "Disabled"}</span></td></tr>`).join("") : '<tr><td colspan="3">No plans configured yet.</td></tr>';
  select.innerHTML = plans.filter((plan)=>plan.enabled).map((plan)=>`<option value="${plan.id}">${String(plan.name).replaceAll("<", "&lt;")} — ${money(plan.priceCents)}</option>`).join("");
}
async function loadGateway(){
  const snapshot = await getDoc(tenantDoc(db, tenantId, "subscriptionSettings", "config"));
  if(!snapshot.exists()) return;
  const data = snapshot.data();
  for(const [id, value] of [["gatewayProvider",data.provider],["gatewayMode",data.mode],["gatewayMerchant",data.merchantName],["gatewayMerchantId",data.merchantId],["gatewayPublicKey",data.publicKey],["gatewayAccount",data.accountNumber],["gatewayInstructions",data.instructions]]){
    const element = document.getElementById(id); if(element && value != null) element.value = value;
  }
  document.getElementById("gatewayEnabled").checked = data.enabled === true;
}
async function loadPayments(){
  const payments = await readCollection("subscriptionPayments");
  const rows = document.getElementById("paymentRows");
  if(!Array.isArray(payments)){ rows.innerHTML = '<tr><td colspan="6">Payment records unavailable.</td></tr>'; return; }
  rows.innerHTML = payments.length ? payments.sort((a,b)=>String(b.createdAt||"").localeCompare(String(a.createdAt||""))).map((payment)=>`<tr><td>${String(payment.reference||"").replaceAll("<","&lt;")}</td><td>${String(payment.planName||payment.planId||"").replaceAll("<","&lt;")}</td><td>${money(payment.amountCents)}</td><td>${String(payment.provider||"manual")}</td><td><span class="badge text-bg-${payment.status === "approved" ? "success" : payment.status === "rejected" ? "danger" : "warning"}">${payment.status}</span></td><td>${payment.status === "pending" ? `<select class="form-select form-select-sm payment-status" data-payment-id="${payment.id}"><option value="pending">Pending</option><option value="approved">Approve</option><option value="rejected">Reject</option></select>` : "—"}</td></tr>`).join("") : '<tr><td colspan="6">No payment records.</td></tr>';
  rows.querySelectorAll(".payment-status").forEach((select)=>select.addEventListener("change", async()=>{
    try{ await updateDoc(tenantDoc(db, tenantId, "subscriptionPayments", select.dataset.paymentId), { status:select.value, reviewedAt:serverTimestamp(), reviewedBy:adminUser.uid, updatedAt:serverTimestamp() }); statusMessage("paymentStatus", "Payment status updated."); await loadPayments(); }
    catch(error){ statusMessage("paymentStatus", error.message || "Payment status update failed.", true); }
  }));
}
function bindControls(){
  document.getElementById("paymentPlan").addEventListener("change",()=>{
    const plan = plans.find((item)=>item.id === document.getElementById("paymentPlan").value);
    if(plan) document.getElementById("paymentAmount").value = (Number(plan.priceCents || 0) / 100).toFixed(2);
  });
  document.getElementById("planForm").addEventListener("submit", async(event)=>{
    event.preventDefault();
    try{
      const name = document.getElementById("planName").value.trim();
      const planId = idFromName(name);
      const existing = plans.find((plan)=>plan.id === planId);
      const data = { planId, messId:tenantId, name, description:document.getElementById("planDescription").value.trim(), priceCents:centsFromAmount(document.getElementById("planPrice").value), currency:"BDT", billingInterval:document.getElementById("planInterval").value, trialDays:Number(document.getElementById("planTrial").value || 0), graceDays:0, enabled:document.getElementById("planEnabled").checked, features:document.getElementById("planFeatures").value.split(/\r?\n/).map((item)=>item.trim()).filter(Boolean), createdAt:existing?.createdAt || serverTimestamp(), updatedAt:serverTimestamp(), updatedBy:adminUser.uid };
      await setDoc(tenantDoc(db, tenantId, "subscriptionPlans", planId), data, { merge:false });
      statusMessage("planStatus", "Plan saved."); event.target.reset(); document.getElementById("planEnabled").checked = true; await loadPlans();
    }catch(error){ statusMessage("planStatus", error.message || "Plan could not be saved.", true); }
  });
  document.getElementById("gatewayForm").addEventListener("submit", async(event)=>{
    event.preventDefault();
    try{
      await setDoc(tenantDoc(db, tenantId, "subscriptionSettings", "config"), { messId:tenantId, provider:document.getElementById("gatewayProvider").value, mode:document.getElementById("gatewayMode").value, enabled:document.getElementById("gatewayEnabled").checked, merchantName:document.getElementById("gatewayMerchant").value.trim(), merchantId:document.getElementById("gatewayMerchantId").value.trim(), publicKey:document.getElementById("gatewayPublicKey").value.trim(), accountNumber:document.getElementById("gatewayAccount").value.trim(), instructions:document.getElementById("gatewayInstructions").value.trim(), secretConfigured:false, updatedAt:serverTimestamp(), updatedBy:adminUser.uid }, { merge:false });
      statusMessage("gatewayStatus", "Gateway settings saved. No secret key was stored.");
    }catch(error){ statusMessage("gatewayStatus", error.message || "Gateway settings could not be saved.", true); }
  });
  document.getElementById("paymentForm").addEventListener("submit", async(event)=>{
    event.preventDefault();
    try{
      const plan = plans.find((item)=>item.id === document.getElementById("paymentPlan").value);
      if(!plan) throw new Error("Select an enabled plan.");
      const paymentId = `${Date.now()}-${crypto.randomUUID().slice(0,8)}`;
      await setDoc(tenantDoc(db, tenantId, "subscriptionPayments", paymentId), { paymentId, messId:tenantId, planId:plan.id, planName:plan.name, amountCents:centsFromAmount(document.getElementById("paymentAmount").value), currency:"BDT", provider:document.getElementById("paymentProvider").value, method:document.getElementById("paymentProvider").value, reference:document.getElementById("paymentReference").value.trim(), status:"pending", payerUid:adminUser.uid, payerEmail:adminUser.email, paidAt:null, reviewedAt:null, reviewedBy:null, notes:document.getElementById("paymentNotes").value.trim(), createdAt:serverTimestamp(), updatedAt:serverTimestamp() });
      statusMessage("paymentStatus", "Pending payment record added."); event.target.reset(); await loadPayments();
    }catch(error){ statusMessage("paymentStatus", error.message || "Payment record could not be added.", true); }
  });
}

onAuthStateChanged(auth, async(user)=>{
  if(!user){ showError("Sign in with an approved administrator account."); return; }
  try{
    await user.reload();
    if(auth.currentUser?.uid !== user.uid || !user.emailVerified) throw new Error("A verified email is required.");
    const profileSnapshot = await getDoc(doc(db, "users", user.uid));
    if(!profileSnapshot.exists()) throw new Error("Your tenant profile could not be verified.");
    const profile = profileSnapshot.data();
    const tokenResult = await user.getIdTokenResult(true);
    const globalAdmin = tokenResult.claims.globalAdmin === true;
    if(globalAdmin){
      document.querySelectorAll('[id="adminDashboardMenu"]').forEach((item)=>item.classList.remove("d-none"));
      sessionStorage.setItem("userRole","admin");
    }
    const activateButton = document.getElementById("activateGlobalAdminBtn");
    if(globalAdmin){ activateButton.hidden = true; }
    else {
      activateButton.addEventListener("click", async()=>{
        activateButton.disabled = true;
        try{
          const result = await activateGlobalAdmin({});
          await user.getIdToken(true);
          setText("adminGreeting", result.message || "Global Admin activated. Reloading…");
          location.reload();
        }catch(error){
          activateButton.disabled = false;
          showError(error.message || "Global Admin activation is not configured for this account.");
        }
      });
    }
    if(!globalAdmin && (profile.role !== "admin" || !["active", "Active", undefined].includes(profile.status) || !profile.messId)) throw new Error("This page is restricted to an active Mess Admin.");
    if(globalAdmin){
      await loadGlobalMenus();
      const panel = document.getElementById("globalAdminPanel");
      const selector = document.getElementById("globalMessSelect");
      const status = document.getElementById("globalMessStatus");
      panel.hidden = false;
      const messSnapshot = await getDocs(collection(db, "messes"));
      const messes = messSnapshot.docs.map((item)=>({id:item.id,...item.data()}))
        .sort((a,b)=>String(a.messName||a.name||a.id).localeCompare(String(b.messName||b.name||b.id)));
      if(!messes.length) throw new Error("No Mess records are available to this Global Admin.");
      const selectedId = sessionStorage.getItem("globalAdminMessId") || profile.messId || messes[0].id;
      selector.replaceChildren(...messes.map((mess)=>{
        const option = document.createElement("option");
        option.value = mess.id;
        option.textContent = `${mess.messName||mess.name||"Unnamed Mess"} · ${mess.id}`;
        return option;
      }));
      selector.value = messes.some((item)=>item.id===selectedId) ? selectedId : messes[0].id;
      sessionStorage.setItem("globalAdminMessId",selector.value);
      sessionStorage.setItem("messId",selector.value);
      sessionStorage.setItem("userRole","admin");
      status.textContent = `${messes.length} Mess account(s) available. Changes are recorded under your Global Admin UID.`;
      selector.addEventListener("change",()=>{
        sessionStorage.setItem("globalAdminMessId",selector.value);
        sessionStorage.setItem("messId",selector.value);
        sessionStorage.setItem("userRole","admin");
        location.reload();
      });
    }
    adminUser = user;
    tenantId = globalAdmin ? sessionStorage.getItem("globalAdminMessId") : profile.messId;
    const [members, meals, expenses, funds, deposits, audits, paymentRecords] = await Promise.all([readCollection("members"),readCollection("meals"),readCollection("expenses"),readCollection("fundTransactions"),readCollection("deposits"),readCollection("membershipAudit"),readCollection("subscriptionPayments")]);
    const rows = [["Members",members,(value)=>value.filter((item)=>!item.status||!["inactive","disabled"].includes(String(item.status).toLowerCase())).length],["Meals this month",meals,(value)=>value.filter((item)=>String(item.date||"").startsWith(month)).length],["Active expenses",expenses,(value)=>value.filter((item)=>String(item.status||"active").toLowerCase()!=="void").length],["Fund transactions",funds,(value)=>value.length],["Deposits",deposits,(value)=>value.length]];
    const financialAlert = document.getElementById("financialIntegrityAlert");
    const fundSummary = Array.isArray(funds) && Array.isArray(deposits)
      ? validateFundDepositLinks(
          summarizeFundLedger(funds.map((item)=>({...item, documentId:item.id}))),
          funds.map((item)=>({...item, documentId:item.id})),
          deposits
        )
      : { verified:false, reason:"source_unavailable" };
    const moneyText = (cents)=>Number.isSafeInteger(cents) ? `${(cents/100).toFixed(2)} ৳` : "Unavailable";
    const monthlyExpenseRows = Array.isArray(expenses)
      ? expenses.filter((item)=>String(item.status||"active").toLowerCase()!=="void" && String(item.date||"").startsWith(month))
      : null;
    let monthlyExpenseCents = null;
    try {
      if(monthlyExpenseRows) monthlyExpenseCents = sumMoneyInCents(monthlyExpenseRows.map((item)=>item.amount),monthlyExpenseRows.map((item)=>`Expense ${item.id} amount`));
    } catch { monthlyExpenseCents = null; }
    setText("financialFundBalance",fundSummary.verified?moneyText(fundSummary.balanceCents):"Unavailable");
    setText("financialFundInflow",fundSummary.verified?moneyText(fundSummary.inflowsCents):"Unavailable");
    setText("financialFundOutflow",fundSummary.verified?moneyText(fundSummary.outflowsCents):"Unavailable");
    setText("financialMonthExpenses",moneyText(monthlyExpenseCents));
    setText("financialFundStatus",fundSummary.verified?"Ledger and deposit links verified":`Not verified: ${fundSummary.reason||"unknown"}`);
    financialAlert.className = `small mt-3 ${fundSummary.verified?"text-success":"text-warning"}`;
    financialAlert.textContent = fundSummary.verified
      ? "Fund ledger checks passed, including tenant, transaction identity and member-deposit links. This is a ledger figure, not a physical cash count."
      : "Fund balance is hidden because ledger integrity could not be verified. Review Fund reconciliation before relying on balances.";

    setText("metricMembers",Array.isArray(members)?rows[0][2](members):"Unavailable"); setText("metricMeals",Array.isArray(meals)?rows[1][2](meals):"Unavailable"); setText("metricExpenses",Array.isArray(expenses)?rows[2][2](expenses):"Unavailable"); setText("metricFund",Array.isArray(funds)?funds.length:"Unavailable"); setText("metricDeposits",Array.isArray(deposits)?deposits.length:"Unavailable"); setText("metricPending",Array.isArray(paymentRecords)?paymentRecords.filter((item)=>item.status==="pending").length:"Unavailable"); setText("metricAudit",Array.isArray(audits)?audits.length:"Unavailable"); const availableSources=[members,meals,expenses,funds,deposits,audits,paymentRecords].filter(Array.isArray).length; setText("metricSources",`${availableSources}/7`); setText("adminGreeting",`${profile.username||profile.name||user.email} · ${profile.messId}`);
    const attention=[];
    if(!Array.isArray(members)||!Array.isArray(meals)||!Array.isArray(expenses)||!Array.isArray(funds)||!Array.isArray(deposits)||!Array.isArray(audits)) attention.push("Some tenant collections could not be read. Check access and data health before making financial decisions.");
    if(Array.isArray(members)&&members.length===0) attention.push("No member records were found in this Mess.");
    if(Array.isArray(paymentRecords)&&paymentRecords.some((item)=>item.status==="pending")) attention.push(`${paymentRecords.filter((item)=>item.status==="pending").length} subscription payment(s) are waiting for review.`);
    if(!attention.length) attention.push("No dashboard-level attention items were detected. This does not replace Fund reconciliation or monthly close checks.");
    document.getElementById("adminAlerts").innerHTML=attention.map((message)=>`<div class="alert ${message.includes("could not")?"alert-warning":"alert-info"} py-2 mb-2">${message.replaceAll("<","&lt;")}</div>`).join("");
    document.getElementById("healthRows").innerHTML = rows.map(([label,value,count])=>`<tr><td>${label}</td><td>${Array.isArray(value)?count(value):"—"}</td><td><span class="badge ${Array.isArray(value)?"text-bg-success":"text-bg-warning"}">${Array.isArray(value)?"Available":"Unavailable"}</span></td></tr>`).join("");
    const activity = document.getElementById("activityList");
    if(Array.isArray(audits)&&audits.length){ audits.sort((a,b)=>String(b.createdAt||"").localeCompare(String(a.createdAt||""))); activity.innerHTML=audits.slice(0,6).map((item)=>`<div class="activity-item"><strong>${String(item.action||"Activity").replaceAll("<","&lt;")}</strong><br><small class="text-muted">${String(item.recordId||"").replaceAll("<","&lt;")} · ${dateText(item.createdAt)}</small></div>`).join(""); } else activity.textContent="No recent audited activity available.";
    bindControls(); await loadPlans(); await loadGateway(); await loadPayments(); state.hidden=true; content.hidden=false;
  }catch(error){ showError(error.message||"Admin dashboard could not be loaded."); }
});
