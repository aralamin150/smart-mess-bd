import { auth, db }
from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import {
collection,
getDoc,
getDocs,
doc,
getCurrentMessActor,
runTransaction,
serverTimestamp,
currentMessId
}

from "../../firebase/tenant-data.js";
import {
  buildFundTransaction,
  canManageFund,
  makeFundTransactionId,
  normalizeFundReference,
  parseFundAmountToCents,
  validateFundDepositMember
} from "./fund-helpers.mjs";
import { normalizeExpenseDate } from "./expense-helpers.mjs";

// ==========================
// USER ROLE
// ==========================

const userRole =
localStorage.getItem(
"userRole"
);

// =====================================
// Smart Mess BD ERP
// Deposit Enterprise v5.2
// =====================================

// ==========================
// ELEMENTS
// ==========================

const depositForm =
document.getElementById(
'depositForm'
);

const memberName =
document.getElementById(
'memberName'
);

const depositTable =
document.getElementById(
'depositTable'
);

const searchPayment =
document.getElementById(
'searchPayment'
);

const totalCollection =
document.getElementById(
'totalCollection'
);

const cashBalance =
document.getElementById(
'cashBalance'
);

const todayCollection =
document.getElementById(
'todayCollection'
);

const totalPayments =
document.getElementById(
'totalPayments'
);

const totalAdvance =
document.getElementById(
'totalAdvance'
);

const depositAmount =
document.getElementById(
'depositAmount'
);

const depositDate =
document.getElementById(
'depositDate'
);

const paymentMethod =
document.getElementById(
'paymentMethod'
);

const trxId =
document.getElementById(
'trxId'
);

const paymentNote =
document.getElementById(
'paymentNote'
);

let editDepositId = null;
let editedDeposit = null;
let depositMembers = [];
let depositBusy = false;
let filteredDepositRows = [];
const depositFilterIds = ["depositFilterMember","depositFilterFrom","depositFilterTo","depositFilterMethod","depositFilterStatus"];

const authReady = new Promise((resolve)=>{
  let unsubscribe = ()=>{};
  unsubscribe = onAuthStateChanged(auth, (user)=>{
    unsubscribe();
    resolve(user);
  });
});


// ==========================
// SAFE FUNCTION
// ==========================

function localDateInputValue(){
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
}

function setText(
element,
value
){

if(
element
){

element.innerText =
value;

}

}


// ==========================
// LOAD MEMBERS
// ==========================

async function loadMembers(){

if(
!memberName
){

return;

}

memberName.innerHTML =

`

<option value="">

Select Member

</option>

`;

try{

const snapshot =

await getDocs(

collection(
db,
'members'
)

);

depositMembers = snapshot.docs.map((item)=>({
  id:item.id,
  ...item.data()
}));
depositMembers.forEach((member)=>{
    const option = document.createElement("option");
    option.value = member.id;
    option.textContent = member.name || "Unnamed member";
    option.disabled = !["Active", "active"].includes(member.status);
    memberName.appendChild(option);
  });
  const filterMember = document.getElementById("depositFilterMember");
  if(filterMember){
    const previous = filterMember.value;
    filterMember.replaceChildren(new Option("All members",""));
    depositMembers.slice().sort((a,b)=>String(a.name || "").localeCompare(String(b.name || "")))
      .forEach(member=>filterMember.add(new Option(member.name || "Unnamed member",member.id)));
    filterMember.value = previous;
  }
  renderBulkDepositMembers();
  renderSelectedMemberContext();

}catch(error){

console.error(
error
);

alert(
'Member Load Failed'
);

}

}

function renderBulkDepositMembers(){
  const body = document.getElementById("bulkDepositMembers");
  if(!body) return;
  body.replaceChildren();
  const activeMembers = depositMembers.filter((member)=>["Active","active"].includes(member.status));
  activeMembers.forEach((member)=>{
    const row = document.createElement("tr");
    const name = document.createElement("td");
    name.textContent = member.name || "Unnamed member";
    const amountCell = document.createElement("td");
    const amount = document.createElement("input");
    amount.type = "number";
    amount.min = "0.01";
    amount.step = "0.01";
    amount.required = true;
    amount.className = "form-control form-control-sm bulk-deposit-amount";
    amount.dataset.memberId = member.id;
    amount.placeholder = "Amount received";
    amountCell.appendChild(amount);
    row.append(name,amountCell);
    body.appendChild(row);
  });
  const date = document.getElementById("bulkDepositDate");
  if(date && !date.value) date.value = new Date().toISOString().slice(0,10);
  const button = document.getElementById("saveBulkDeposits");
  if(button) button.disabled = activeMembers.length === 0 || activeMembers.length > 100;
  const batchReference = document.getElementById("bulkBatchReference");
  if(batchReference && !batchReference.value && date?.value){
    batchReference.value = `BULK-${date.value.replaceAll("-","")}-001`;
  }
  const status = document.getElementById("bulkDepositStatus");
  if(status && activeMembers.length > 100){
    status.textContent = "Bulk deposit supports up to 100 active members per batch.";
  }
}

async function saveBulkDeposits(){
  const button = document.getElementById("saveBulkDeposits");
  const status = document.getElementById("bulkDepositStatus");
  if(!button || depositBusy) return;
  depositBusy = true;
  button.disabled = true;
  status.textContent = "Saving all member deposits…";
  try{
    const {user,messId,profile,currencyContext} = await requireFundManager();
    const activeMembers = depositMembers.filter((member)=>["Active","active"].includes(member.status));
    if(!activeMembers.length || activeMembers.length > 100){
      throw new Error("Bulk deposit requires 1–100 active members.");
    }
    if(!document.getElementById("bulkDepositConfirmed").checked){
      throw new Error("Confirm that all entered amounts were actually received.");
    }
    const date = document.getElementById("bulkDepositDate").value;
    const {billingMonth} = normalizeExpenseDate(date,date.slice(0,7));
    const note = document.getElementById("bulkDepositNote").value.trim();
    if(!note || note.length > 500) throw new Error("Enter a meaningful bulk payment note.");
    const batchReference = normalizeFundReference(
      document.getElementById("bulkBatchReference").value
    ).toLowerCase();
    const method = document.getElementById("bulkPaymentMethod").value;
    const rows = Array.from(document.querySelectorAll(".bulk-deposit-amount"));
    if(rows.length !== activeMembers.length) throw new Error("Member list changed. Refresh and try again.");
    const plans = activeMembers.map((member,index)=>{
      const input = rows.find((item)=>item.dataset.memberId === member.id);
      if(!input) throw new Error("An active member is missing from the bulk form.");
      const amountCents = parseFundAmountToCents(input.value);
      const validatedMember = validateFundDepositMember({...member,messId},messId);
      const memberKey = member.id.toLowerCase().replace(/[^a-z0-9]/g,"").slice(-10)
        || String(index+1).padStart(3,"0");
      const reference = normalizeFundReference(
        `${batchReference}-${memberKey}`
      ).toLowerCase();
      const transactionId = makeFundTransactionId("member_deposit",reference);
      const auditId = crypto.randomUUID();
      return {member:validatedMember,amountCents,reference,transactionId,auditId};
    });
    const openingRef = doc(db,"fundTransactions",makeFundTransactionId("opening_balance",null,currencyContext.currencyPeriodId));
    await runTransaction(db,async(transaction)=>{
      const opening = await transaction.get(openingRef);
      if(!opening.exists()) throw new Error("Register a verified opening balance before accepting Fund deposits.");
      const snapshots = await Promise.all(plans.map(async(plan)=>{
        const memberRef = doc(db,"members",plan.member.id);
        const depositRef = doc(db,"deposits",plan.transactionId);
        const fundRef = doc(db,"fundTransactions",plan.transactionId);
        const [memberDoc,depositDoc,fundDoc] = await Promise.all([
          transaction.get(memberRef),transaction.get(depositRef),transaction.get(fundRef)
        ]);
        return {plan,memberRef,memberDoc,depositRef,depositDoc,fundRef,fundDoc};
      }));
      for(const item of snapshots){
        if(item.depositDoc.exists() || item.fundDoc.exists()){
          throw new Error("A generated bulk deposit reference already exists. Refresh and retry.");
        }
        if(!item.memberDoc.exists()) throw new Error("A member record no longer exists.");
        const liveMember = validateFundDepositMember({
          id:item.plan.member.id,
          name:item.memberDoc.data().name,
          status:item.memberDoc.data().status,
          messId
        },messId);
        if(liveMember.name !== item.plan.member.name){
          throw new Error("Member details changed. Refresh the member list and retry.");
        }
      }
      for(const item of snapshots){
        const {plan,memberDoc,memberRef,depositRef,fundRef} = item;
        if(!currencyContext.currencyPeriodId){
          const currentAdvance = parseFundAmountToCents(
            String(memberDoc.data().advance || 0),{allowZero:true}
          );
          const nextAdvance = currentAdvance + plan.amountCents;
          if(!Number.isSafeInteger(nextAdvance)) throw new Error("A member advance exceeds the supported financial range.");
          transaction.update(memberRef,{advance:nextAdvance/100});
        }
        const depositData = {
          messId,member:plan.member.name,memberId:plan.member.id,
          amount:plan.amountCents/100,amountCents:plan.amountCents,
          method,trxId:plan.reference,receiptNo:`RCT-${plan.reference}`,
          note,date,month:billingMonth,billingMonth,
          status:"PAID",fundTransactionId:plan.transactionId,
          currencyCode:currencyContext.currencyCode,currencySymbol:currencyContext.currencySymbol,
          currencyVersion:currencyContext.currencyVersion,
          ...(currencyContext.currencyPeriodId ? {currencyPeriodId:currencyContext.currencyPeriodId} : {}),
          createdBy:user.uid,createdAt:serverTimestamp()
        };
        const fundTransaction = buildFundTransaction({
          ...currencyContext,
          messId,type:"member_deposit",amountCents:plan.amountCents,date,
          createdBy:user.uid,
          createdByName:profile.username || profile.name || user.email || user.uid,
          description:`${note} — ${plan.member.name}`,
          reference:plan.reference,relatedType:"deposit",
          relatedRecordId:plan.transactionId,member:plan.member,
          auditId:plan.auditId,createdAt:serverTimestamp(),confirmedActual:true
        });
        transaction.set(depositRef,depositData);
        transaction.set(fundRef,fundTransaction);
        transaction.set(doc(db,"membershipAudit",plan.auditId),{
          recordType:"fund",messId,actorUid:user.uid,actorRole:profile.role,
          recordId:plan.transactionId,action:"fund_member_deposit",
          before:null,
          after:{
            type:"member_deposit",amountCents:plan.amountCents,direction:"inflow",
            memberId:plan.member.id,memberName:plan.member.name,
            reference:plan.reference,relatedRecordId:plan.transactionId
          },
          reason:"Bulk deposit: manager confirmed actual funds received.",
          createdAt:serverTimestamp()
        });
      }
    });
    document.querySelectorAll(".bulk-deposit-amount").forEach((input)=>{input.value="";});
    document.getElementById("bulkDepositNote").value = "";
    document.getElementById("bulkDepositConfirmed").checked = false;
    status.textContent = `Successfully posted ${plans.length} deposits atomically. Change the Batch Reference before the next batch.`;
    await loadMembers();
    await loadDeposits();
    window.dispatchEvent(new CustomEvent("fund-data-changed"));
  }catch(error){
    console.error("Bulk deposit failed:",error);
    status.textContent = error.message || "Bulk deposit failed. No partial batch was posted.";
  }finally{
    depositBusy = false;
    button.disabled = false;
  }
}

document.getElementById("saveBulkDeposits")?.addEventListener("click",saveBulkDeposits);

// ==========================
// SAVE DEPOSIT
// ==========================

async function requireFundManager(){
  const user = auth.currentUser || await authReady;
  if(!user?.emailVerified) throw new Error("Sign in with a verified email before recording a deposit.");
  const messId = currentMessId();
  const [profile,settingsSnapshot] = await Promise.all([
    getCurrentMessActor(db, user.uid),
    getDoc(doc(db, "settings", "mess_settings"))
  ]);
  if(!profile || !canManageFund(profile, messId)){
    throw new Error("Only an active Manager/Admin in this mess can record deposits.");
  }
  const settings = settingsSnapshot.exists() ? settingsSnapshot.data() : {};
  if(!settings.activeCurrencyPeriodId &&
    (settings.lastClosedCurrencyPeriodId || (Number.isSafeInteger(settings.currencyVersion) && settings.currencyVersion > 1))){
    throw new Error("The Currency Period is closed. Open a new period before recording deposits.");
  }
  const currencyContext = {
    currencyPeriodId:settings.activeCurrencyPeriodId || null,
    currencyCode:settings.currencyCode || "BDT",
    currencySymbol:settings.currency || "৳",
    currencyVersion:Number.isSafeInteger(settings.currencyVersion) ? settings.currencyVersion : 1
  };
  return { user, messId, profile, currencyContext };
}

function resolveLegacyMember(deposit){
  if(deposit.memberId){
    return depositMembers.find((member)=>member.id === deposit.memberId);
  }
  const matches = depositMembers.filter((member)=>member.name === deposit.member);
  return matches.length === 1 ? matches[0] : undefined;
}

if(depositForm){
  depositForm.addEventListener("submit", async(event)=>{
    event.preventDefault();
    if(depositBusy) return;
    depositBusy = true;
    const submitButton = depositForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    try{
      if(!memberName.value) throw new Error("Select an active member.");
      const amountCents = parseFundAmountToCents(depositAmount.value);
      const { date, billingMonth } = normalizeExpenseDate(
        depositDate.value, depositDate.value.slice(0, 7)
      );
      const note = paymentNote.value.trim();
      if(!note || note.length > 500) throw new Error("Enter a meaningful payment note.");
      const memberSnapshot = depositMembers.find((item)=>item.id === memberName.value);
      if(!memberSnapshot) throw new Error("The selected member is not available.");

      if(editDepositId){
        const reference = trxId.value.trim();
        const { messId } = await requireFundManager();
        const depositRef = doc(db, "deposits", editDepositId);
        const existing = editedDeposit;
        const oldMember = resolveLegacyMember(existing);
        if(!oldMember) throw new Error("The original member record could not be resolved.");
        const newMember = validateFundDepositMember({
          ...memberSnapshot,
          messId
        }, messId);
        const oldCents = parseFundAmountToCents(String(existing.amount), { allowZero:true });
        const newDeposit = {
          member:newMember.name,
          memberId:newMember.id,
          amount:amountCents / 100,
          amountCents,
          method:paymentMethod.value,
          trxId:reference,
          note,
          date,
          month:billingMonth,
          ...(Object.hasOwn(existing, "billingMonth") && { billingMonth }),
          updatedAt:serverTimestamp()
        };
        const oldMemberRef = doc(db, "members", oldMember.id);
        const newMemberRef = doc(db, "members", newMember.id);
        await runTransaction(db, async(transaction)=>{
          const liveDeposit = await transaction.get(depositRef);
          if(!liveDeposit.exists() || Object.hasOwn(liveDeposit.data(), "fundTransactionId")){
            throw new Error("Deposit changed or was linked to the Fund; reload before editing.");
          }
          const live = liveDeposit.data();
          if(["memberId", "member", "amount", "amountCents", "method", "trxId",
            "note", "date", "month", "billingMonth", "status"].some((key)=>live[key] !== existing[key])){
            throw new Error("This deposit changed elsewhere. Open it again before editing.");
          }
          const oldBalanceSnapshot = await transaction.get(oldMemberRef);
          const newBalanceSnapshot = oldMember.id === newMember.id
            ? oldBalanceSnapshot
            : await transaction.get(newMemberRef);
          if(!oldBalanceSnapshot.exists() || !newBalanceSnapshot.exists()){
            throw new Error("Member record no longer exists.");
          }
          const liveMember = validateFundDepositMember({
            ...newBalanceSnapshot.data(), id:newMember.id, messId
          }, messId);
          if(liveMember.name !== newMember.name){
            throw new Error("Member details changed. Refresh the page before saving.");
          }
          const oldBalanceCents = parseFundAmountToCents(
            String(oldBalanceSnapshot.data().advance || 0),
            { allowZero:true }
          );
          const nextOldBalance = Math.max(0, oldBalanceCents - oldCents);
          const nextNewBalance = oldMember.id === newMember.id
            ? nextOldBalance + amountCents
            : parseFundAmountToCents(
              String(newBalanceSnapshot.data().advance || 0),
              { allowZero:true }
            ) + amountCents;
          if(!Number.isSafeInteger(nextNewBalance)){
            throw new Error("Member advance exceeds the supported financial range.");
          }
          if(oldMember.id !== newMember.id){
            transaction.update(oldMemberRef, { advance:nextOldBalance / 100 });
          }
          transaction.update(newMemberRef, { advance:nextNewBalance / 100 });
          transaction.update(depositRef, newDeposit);
        });
        editDepositId = null;
        editedDeposit = null;
        depositForm.reset();
        document.getElementById("depositActualConfirmation").hidden = false;
        document.getElementById("depositActualConfirmed").required = true;
        submitButton.innerHTML = '<i class="fas fa-save"></i> Save Deposit';
        alert("Legacy deposit updated. It was not converted into a Fund transaction.");
        await loadMembers();
        await loadDeposits();
        return;
      }

      ensureCashDepositReference();
      const { user, messId, profile, currencyContext } = await requireFundManager();
      const reference = normalizeFundReference(trxId.value).toLowerCase();
      if(!document.getElementById("depositActualConfirmed").checked){
        throw new Error("Confirm that the money was actually received into the Mess Fund.");
      }
      const member = validateFundDepositMember({
        ...memberSnapshot,
        messId
      }, messId);
      const transactionId = makeFundTransactionId("member_deposit", reference);
      const depositRef = doc(db, "deposits", transactionId);
      const fundTransactionRef = doc(db, "fundTransactions", transactionId);
      const auditId = crypto.randomUUID();
      const auditRef = doc(db, "membershipAudit", auditId);
      const depositData = {
        messId,
        member:member.name,
        memberId:member.id,
        amount:amountCents / 100,
        amountCents,
        method:paymentMethod.value,
        trxId:reference,
        receiptNo:`RCT-${reference}`,
        note,
        status:"PAID",
        date,
        month:billingMonth,
        fundTransactionId:transactionId,
        currencyCode:currencyContext.currencyCode,currencySymbol:currencyContext.currencySymbol,
        currencyVersion:currencyContext.currencyVersion,
        ...(currencyContext.currencyPeriodId ? {currencyPeriodId:currencyContext.currencyPeriodId} : {}),
        createdBy:user.uid,
        createdAt:serverTimestamp()
      };
      const fundTransaction = buildFundTransaction({
        ...currencyContext,
        messId,
        type:"member_deposit",
        amountCents,
        date,
        createdBy:user.uid,
        createdByName:profile.username || profile.name || user.email || user.uid,
        description:depositData.note || `Deposit received from ${member.name}`,
        reference,
        relatedType:"deposit",
        relatedRecordId:transactionId,
        member,
        auditId,
        createdAt:serverTimestamp(),
        confirmedActual:true
      });
      const memberRef = doc(db, "members", member.id);
      await runTransaction(db, async(transaction)=>{
        const [opening, existingDeposit, existingFundTx, memberDoc] = await Promise.all([
          transaction.get(doc(db, "fundTransactions", makeFundTransactionId("opening_balance",null,currencyContext.currencyPeriodId))),
          transaction.get(depositRef),
          transaction.get(fundTransactionRef),
          transaction.get(memberRef)
        ]);
        if(!opening.exists()){
          throw new Error("Register a verified opening balance before accepting Fund deposits.");
        }
        if(existingDeposit.exists() || existingFundTx.exists()){
          throw new Error("This deposit reference was already recorded.");
        }
        if(!memberDoc.exists()){
          throw new Error("Selected member no longer exists.");
        }
        const liveMember = validateFundDepositMember({
          id:member.id,
          name:memberDoc.data().name,
          status:memberDoc.data().status,
          messId
        }, messId);
        if(liveMember.name !== member.name){
          throw new Error("Member details changed; refresh the page.");
        }
        if(!currencyContext.currencyPeriodId){
          const advanceCents = parseFundAmountToCents(
            String(memberDoc.data().advance || 0),
            { allowZero:true }
          );
          const nextAdvanceCents = advanceCents + amountCents;
          if(!Number.isSafeInteger(nextAdvanceCents)){
            throw new Error("Member advance exceeds the supported financial range.");
          }
          transaction.update(memberRef, { advance:nextAdvanceCents / 100 });
        }
        transaction.set(depositRef, depositData);
        transaction.set(fundTransactionRef, fundTransaction);
        transaction.set(auditRef, {
          recordType:"fund",
          messId,
          actorUid:user.uid,
          actorRole:profile.role,
          recordId:transactionId,
          action:"fund_member_deposit",
          before:null,
          after:{
            type:"member_deposit",
            amountCents,
            direction:"inflow",
            memberId:member.id,
            memberName:member.name,
            reference,
            relatedRecordId:transactionId
          },
          reason:"Manager confirmed actual money was received into the Fund",
          createdAt:serverTimestamp()
        });
      });
      depositForm.reset();
      depositDate.value = localDateInputValue();
      document.getElementById("depositActualConfirmation").hidden = false;
      document.getElementById("depositActualConfirmed").required = true;
      submitButton.innerHTML = '<i class="fas fa-save"></i> Save Deposit';
      alert("Verified deposit and Fund inflow saved exactly once.");
      await loadMembers();
      await loadDeposits();
      window.dispatchEvent(new CustomEvent("fund-data-changed"));
    }catch(error){
      console.error("Deposit save failed:", error);
      alert(error.message || "Deposit Save Failed");
    }finally{
      depositBusy = false;
      submitButton.disabled = false;
    }
  });
}

// ==========================
// LOAD DEPOSITS
// ==========================

function ensureCashDepositReference(){
  if(!trxId || !paymentMethod) return;
  if(paymentMethod.value !== "Cash"){
    if(trxId.dataset.autoCash === "true"){
      trxId.value = "";
      delete trxId.dataset.autoCash;
    }
    return;
  }
  if(trxId.value.trim()) return;
  const stamp = localDateInputValue().replaceAll("-","");
  trxId.value = `CASH-${stamp}-${crypto.randomUUID().slice(0,8).toUpperCase()}`;
  trxId.dataset.autoCash = "true";
}

function renderSelectedMemberContext(){
  const target = document.getElementById("memberDepositContext");
  if(!target) return;
  const member = depositMembers.find(item=>item.id === memberName?.value);
  if(!member){target.textContent="Select a member to view current due, advance and room. Enter only the amount actually received.";return;}
  const due=Number(member.due||0),advance=Number(member.advance||0),room=member.roomNumber??member.roomNo??member.room??"Not set";
  target.textContent=`Room: ${room} · Current due: ${due.toFixed(2)} ৳ · Advance: ${advance.toFixed(2)} ৳. Payment amount must match money actually received.`;
}
function currentDepositFilters(){
  return {memberId:document.getElementById("depositFilterMember")?.value||"",from:document.getElementById("depositFilterFrom")?.value||"",to:document.getElementById("depositFilterTo")?.value||"",method:document.getElementById("depositFilterMethod")?.value||"",status:document.getElementById("depositFilterStatus")?.value||"",search:String(searchPayment?.value||"").trim().toLowerCase()};
}
function depositMatchesFilters(deposit,filters){
  const member=depositMembers.find(item=>item.id===deposit.memberId);
  const name=String(deposit.member||member?.name||"").toLowerCase(),receipt=String(deposit.receiptNo||"").toLowerCase(),reference=String(deposit.trxId||"").toLowerCase(),date=String(deposit.date||"").slice(0,10),method=String(deposit.method||"Cash");
  const paid=Boolean(deposit.fundTransactionId)||String(deposit.status||"").toUpperCase()==="PAID";
  if(filters.memberId&&deposit.memberId!==filters.memberId&&member?.id!==filters.memberId)return false;
  if(filters.from&&date<filters.from)return false;if(filters.to&&date>filters.to)return false;
  if(filters.method&&method!==filters.method)return false;if(filters.status==="PAID"&&!paid)return false;if(filters.status==="legacy"&&paid)return false;
  if(filters.search&&![name,receipt,reference].some(value=>value.includes(filters.search)))return false;
  return true;
}
function updateDepositFilterSummary(rows){
  const target=document.getElementById("depositFilterSummary");if(!target)return;
  const active=Object.values(currentDepositFilters()).some(Boolean),total=rows.reduce((sum,item)=>sum+Number(item.amount||0),0);
  target.textContent=`${rows.length} matching records · ${total.toFixed(2)} ৳ · ${active?"Filters applied":"All deposits"}`;
}
function buildDepositReportText(){
  const rows=filteredDepositRows,lines=["Smart Mess BD — Deposit Report",`Generated: ${new Date().toLocaleString("en-GB")}`,`Records: ${rows.length}`,`Total: ${rows.reduce((sum,item)=>sum+Number(item.amount||0),0).toFixed(2)} ৳`,"","Date | Member | Method | Reference | Amount | Status"];
  rows.forEach(item=>lines.push([item.date||"-",item.member||"-",item.method||"Cash",item.receiptNo||item.trxId||"-",`${Number(item.amount||0).toFixed(2)} ৳`,item.fundTransactionId?"Paid":(item.status||"Legacy / Unverified")].join(" | ")));
  return lines.join("\n");
}
function printFilteredDepositReport(){
  const popup=window.open("","_blank","width=900,height=700");if(!popup){alert("Allow pop-ups to print the deposit report.");return;}
  const safe=buildDepositReportText().replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Deposit Report</title><style>body{font:14px Arial;padding:28px;color:#172033}pre{white-space:pre-wrap;line-height:1.6}</style></head><body><h1>Smart Mess BD — Deposit Report</h1><pre>${safe}</pre></body></html>`);
  popup.document.close();
  popup.focus();
  popup.print();
}
async function shareFilteredDepositReport(){
  const report=buildDepositReportText();if(navigator.share){try{await navigator.share({title:"Smart Mess BD Deposit Report",text:report});return;}catch(error){if(error.name==="AbortError")return;}}
  try{await navigator.clipboard.writeText(report);alert("Deposit report copied. You can paste and share it.");}catch{alert("Sharing is unavailable in this browser. Use Print filtered report instead.");}
}
async function loadDeposits(){

if(!depositTable){

return;

}

depositTable.innerHTML = '';

let total = 0;

let today = 0;

let paymentCount = 0;

let advanceTotal = 0;

const todayDateAlt =
new Date()
.toLocaleDateString("en-CA");


const todayDate =

new Date()

.toISOString()

.split('T')[0];

const filters = currentDepositFilters();

try{

const snapshot =

await getDocs(

collection(
db,
'deposits'
)

);

const settingsSnapshot = await getDoc(doc(db, "settings", "mess_settings"));
const messSettings = settingsSnapshot.exists() ? settingsSnapshot.data() : {};
const displayPeriodId = messSettings.activeCurrencyPeriodId ||
  messSettings.lastClosedCurrencyPeriodId || null;
const currencySymbol = typeof messSettings.currency === "string" ? messSettings.currency : "৳";

let payments = [];

snapshot.forEach(

(item)=>{

payments.push({

id:
item.id,

...item.data()

});

}

);

payments.sort(

(a,b)=>

new Date(
b.createdAt || 0
)

-

new Date(
a.createdAt || 0
)

);
filteredDepositRows=payments.filter(deposit=>depositMatchesFilters(deposit,filters));
updateDepositFilterSummary(filteredDepositRows);

payments.forEach(

(deposit)=>{

if(!depositMatchesFilters(deposit,filters)) return;

const belongsToDisplayedPeriod = displayPeriodId
  ? deposit.currencyPeriodId === displayPeriodId
  : !deposit.currencyPeriodId;
if(belongsToDisplayedPeriod){
  total += Number(deposit.amount || 0);
  paymentCount++;
  const parsedDate = new Date(deposit.date);
  const depositDay = Number.isNaN(parsedDate.getTime())
    ? ""
    : parsedDate.toISOString().slice(0, 10);
  if(depositDay === todayDate || deposit.date === todayDateAlt || deposit.date === todayDate){
    today += Number(deposit.amount || 0);
  }
}

depositTable.innerHTML +=

`

<tr>

<td>

${deposit.date}

</td>

<td>

${deposit.member}

</td>

<td>

${deposit.method || 'Cash'}

</td>

<td>

${deposit.trxId || '-'}

</td>

<td>

${deposit.receiptNo || '-'}

</td>

<td>

${deposit.amount} ${deposit.currencySymbol || '৳'}

</td>

<td>

<span class="badge bg-success">

${deposit.fundTransactionId ? 'Paid · Fund verified' : (deposit.status || 'Legacy / unverified')}

</span>

</td>

<td>

<button
class="btn btn-primary btn-sm"
onclick="viewReceipt('${deposit.receiptNo}')"
title="Receipt">

<i class="fas fa-file-invoice"></i>

</button>

<button
class="btn btn-success btn-sm"
onclick="printReceipt('${deposit.receiptNo}')"
title="Print">

<i class="fas fa-print"></i>

</button>

${

userRole !== "viewer" && !deposit.fundTransactionId

?

`

<button
class="btn btn-warning btn-sm"
onclick="editDeposit('${deposit.id}')"
title="Edit">

<i class="fas fa-edit"></i>

</button>



`

:

""

}

</td>
</tr>

`;

}

);


// ==========================
// LOAD ADVANCE
// ==========================

const memberSnapshot =

await getDocs(

collection(
db,
'members'
)

);

memberSnapshot.forEach(

(memberDoc)=>{

const member =

memberDoc.data();

advanceTotal =
advanceTotal +
Number(member.advance || 0);

}

);


// ==========================
// UPDATE CARDS
// ==========================

setText(

totalCollection,

total.toFixed(2)

+ ' ' + currencySymbol

);

setText(cashBalance, "Loading Fund ledger…");

setText(

todayCollection,

today.toFixed(2)

+ ' ' + currencySymbol

);

}catch(error){

console.error(
error
);

alert(
'Deposit Load Failed'
);

}

}


// ==========================
// SEARCH
// ==========================

if(searchPayment)searchPayment.addEventListener("input",loadDeposits);
depositFilterIds.forEach(id=>document.getElementById(id)?.addEventListener("change",loadDeposits));
document.getElementById("clearDepositFilters")?.addEventListener("click",()=>{depositFilterIds.forEach(id=>{const field=document.getElementById(id);if(field)field.value="";});if(searchPayment)searchPayment.value="";loadDeposits();});
document.getElementById("printDepositReport")?.addEventListener("click",printFilteredDepositReport);
document.getElementById("shareDepositReport")?.addEventListener("click",shareFilteredDepositReport);
memberName?.addEventListener("change",renderSelectedMemberContext);
trxId?.addEventListener("input",()=>{delete trxId.dataset.autoCash;});
paymentMethod?.addEventListener("change",ensureCashDepositReference);
ensureCashDepositReference();

// ==========================
// VIEW RECEIPT
// ==========================
function viewReceipt(receiptNo){

window.open(
`../reports/receipt.html?receipt=${receiptNo}`,
"_blank"
);

}

function printReceipt(receiptNo){

window.open(
`../reports/receipt.html?receipt=${receiptNo}&print=true`,
"_blank"
);

}


// ==========================
// GLOBAL
// ==========================

window.viewReceipt =
viewReceipt;

window.printReceipt =
printReceipt;

window.editDeposit = editDeposit;


// ==========================
// AUTO DATE
// ==========================

if(depositDate){ depositDate.value = localDateInputValue(); }


// ==========================
// INIT
// ==========================

let stopDepositRealtime = null;
authReady.then((user)=>{
  if(!user) return;
  loadMembers();
  if(!stopDepositRealtime){
    stopDepositRealtime = onSnapshot(collection(db,"deposits"),()=>{
      loadDeposits().catch((error)=>console.error("Realtime deposit refresh failed:",error));
    },(error)=>console.error("Deposit realtime listener failed:",error));
  }
});

console.log(

"Smart Mess BD ERP Deposit Enterprise v5.2 Loaded"

);


async function editDeposit(id){
try{
if(depositBusy) return;
await requireFundManager();

const depositRef =
doc(db,"deposits",id);

const depositSnap =
await getDoc(depositRef);

if(!depositSnap.exists()){

alert("Deposit Not Found");

return;

}

const data =
depositSnap.data();
if(Object.hasOwn(data, "fundTransactionId")){
  throw new Error("Fund-linked deposits cannot be edited.");
}

editDepositId = id;
editedDeposit = data;

memberName.value = resolveLegacyMember(data)?.id || "";

depositAmount.value =
data.amount;

depositDate.value =
data.date;

paymentMethod.value =
data.method || "Cash";

trxId.value =
data.trxId || "";

paymentNote.value =
data.note || "";
document.getElementById("depositActualConfirmation").hidden = true;
document.getElementById("depositActualConfirmed").required = false;

document.querySelector(
"#depositForm button[type='submit']"
).innerHTML =

'<i class="fas fa-save"></i> Update Deposit';

}catch(error){

console.error(error);

alert(error.message || "Edit Load Failed");

}

}

// ==========================
// VIEWER UI LOCK
// ==========================

if(
userRole === "viewer"
){

    document.querySelector(
    "#depositForm"
    ).style.display = "none";
    const bulkPanel = document.getElementById("bulkDepositPanel");
    if(bulkPanel) bulkPanel.hidden = true;

}
