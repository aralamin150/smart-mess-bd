import { auth, db }
from "../../firebase/firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

import {
collection,
getDoc,
getDocs,
doc,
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
  reverseLegacyDepositAdvance,
  validateFundDepositMember
} from "./fund-helpers.mjs";
import { normalizeExpenseDate } from "./expense-helpers.mjs";
import { publishMessNotification, makeNotificationSourceId } from "./notifications.js";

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
  ...item.data(),
  id:item.id
}));
depositMembers.forEach((member)=>{
    const option = document.createElement("option");
    option.value = member.id;
    option.textContent = member.name || "Unnamed member";
    option.disabled = !["Active", "active"].includes(member.status);
    memberName.appendChild(option);
  });

}catch(error){

console.error(
error
);

alert(
'Member Load Failed'
);

}

}

// ==========================
// SAVE DEPOSIT
// ==========================

async function requireFundManager(){
  const user = auth.currentUser || await authReady;
  if(!user?.emailVerified) throw new Error("Sign in with a verified email before recording a deposit.");
  const messId = currentMessId();
  const profileSnapshot = await getDoc(doc(db, "users", user.uid));
  if(!profileSnapshot.exists() || !canManageFund(profileSnapshot.data(), messId)){
    throw new Error("Only an active Manager/Admin in this mess can record deposits.");
  }
  return {
    user,
    messId,
    profile:profileSnapshot.data()
  };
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
        const { user, messId, profile } = await requireFundManager();
        const depositRef = doc(db, "deposits", editDepositId);
        const auditId = crypto.randomUUID();
        const auditRef = doc(db, "membershipAudit", auditId);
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
          const nextOldBalance = reverseLegacyDepositAdvance(oldBalanceCents, oldCents);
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
          transaction.update(depositRef, { ...newDeposit, lastAuditId:auditId });
          transaction.set(auditRef, {
            recordType:"fund",
            messId,
            actorUid:user.uid,
            actorRole:profile.role,
            recordId:editDepositId,
            action:"legacy_deposit_edited",
            before:{
              member:live.member || "", memberId:live.memberId || null,
              amountCents:oldCents, method:live.method || "Cash",
              trxId:live.trxId || "", note:live.note || "",
              date:live.date || "", month:live.month || "",
              billingMonth:live.billingMonth || null
            },
            after:{
              member:newMember.name, memberId:newMember.id,
              amountCents, method:newDeposit.method,
              trxId:newDeposit.trxId, note:newDeposit.note,
              date:newDeposit.date, month:newDeposit.month,
              billingMonth:newDeposit.billingMonth || null
            },
            reason:"Manager edited a legacy deposit; member advance adjusted atomically. No Fund transaction was created.",
            createdAt:serverTimestamp()
          });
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

      const { user, messId, profile } = await requireFundManager();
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
        createdBy:user.uid,
        createdAt:serverTimestamp()
      };
      const fundTransaction = buildFundTransaction({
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
          transaction.get(doc(db, "fundTransactions", "opening_balance")),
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
        const advanceCents = parseFundAmountToCents(
          String(memberDoc.data().advance || 0),
          { allowZero:true }
        );
        const nextAdvanceCents = advanceCents + amountCents;
        if(!Number.isSafeInteger(nextAdvanceCents)){
          throw new Error("Member advance exceeds the supported financial range.");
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
        transaction.update(memberRef, {
          advance:nextAdvanceCents / 100
        });
      });
      if (memberSnapshot.authUid) {
        await publishMessNotification({
          recipientUid: memberSnapshot.authUid,
          type: "fund_deposit",
          priority: "normal",
          title: "মেস ফান্ডে জমা নিশ্চিত হয়েছে",
          message: `${member.name} এর নামে ${(amountCents / 100).toFixed(2)} টাকা জমা রেকর্ড হয়েছে।`,
          sourceId: makeNotificationSourceId("deposit", transactionId)
        }).catch(error => console.error("Deposit notification failed after committed transaction:", error));
      }
      depositForm.reset();
      depositDate.value = new Date().toISOString().split("T")[0];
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

const search =

searchPayment

?

searchPayment.value.toLowerCase()

:

'';

try{

const snapshot =

await getDocs(

collection(
db,
'deposits'
)

);

let payments = [];

snapshot.forEach(

(item)=>{

payments.push({

...item.data(),

id:item.id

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

payments.forEach(

(deposit)=>{

if(

search &&

!String(deposit.member || "")

.toLowerCase()

.includes(

search

)

){

return;

}

total +=

Number(
deposit.amount || 0
);

paymentCount++;

const parsedDate = new Date(deposit.date);
const depositDay = Number.isNaN(parsedDate.getTime())
  ? ""
  : parsedDate.toISOString().slice(0, 10);

if(

depositDay === todayDate ||

deposit.date === todayDateAlt ||

deposit.date === todayDate

){

today +=
Number(
deposit.amount || 0
);

}

const row = document.createElement("tr");
const appendCell = (value) => {
  const cell = document.createElement("td");
  cell.textContent = String(value ?? "");
  row.appendChild(cell);
};
appendCell(deposit.date);
appendCell(deposit.member);
appendCell(deposit.method || "Cash");
appendCell(deposit.trxId || "-");
appendCell(deposit.receiptNo || "-");
appendCell(`${deposit.amount} ৳`);

const statusCell = document.createElement("td");
const statusBadge = document.createElement("span");
statusBadge.className = "badge bg-success";
statusBadge.textContent = deposit.fundTransactionId
  ? "Paid · Fund verified"
  : (deposit.status || "Legacy / unverified");
statusCell.appendChild(statusBadge);
row.appendChild(statusCell);

const actionCell = document.createElement("td");
const addAction = (label, className, handler) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.addEventListener("click", handler);
  actionCell.appendChild(button);
};
addAction("Receipt", "btn btn-primary btn-sm", () => viewReceipt(deposit.receiptNo));
addAction("Print", "btn btn-success btn-sm", () => printReceipt(deposit.receiptNo));
if (userRole !== "viewer" && !deposit.fundTransactionId) {
  addAction("Edit", "btn btn-warning btn-sm", () => editDeposit(deposit.id));
  addAction("Delete", "btn btn-danger btn-sm", () => deletePayment(deposit.id));
}
row.appendChild(actionCell);
depositTable.appendChild(row);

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

+ ' ৳'

);

setText(cashBalance, "Loading Fund ledger…");

setText(

todayCollection,

today.toFixed(2)

+ ' ৳'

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

if(searchPayment){

searchPayment.addEventListener(

'keyup',

loadDeposits

);

}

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
// DELETE PAYMENT
// ==========================
async function deletePayment(id){
  if(depositBusy) return;
  if(!confirm("Delete this legacy deposit? Fund-linked deposits cannot be deleted.")) return;
  try{
    const { user, messId, profile } = await requireFundManager();
    const depositRef = doc(db, "deposits", id);
    const auditId = `legacy-deposit-delete-${id}`;
    const auditRef = doc(db, "membershipAudit", auditId);
    await runTransaction(db, async(transaction)=>{
      const depositSnapshot = await transaction.get(depositRef);
      if(!depositSnapshot.exists()) throw new Error("Deposit record not found.");
      const deposit = depositSnapshot.data();
      if(Object.hasOwn(deposit, "fundTransactionId")){
        throw new Error("A Fund-linked deposit is immutable. Use an audited adjustment instead.");
      }
      const member = resolveLegacyMember(deposit);
      if(!member) throw new Error("The member for this legacy deposit could not be resolved.");
      const memberRef = doc(db, "members", member.id);
      const memberSnapshot = await transaction.get(memberRef);
      if(!memberSnapshot.exists()) throw new Error("Member record no longer exists.");
      const balanceCents = parseFundAmountToCents(
        String(memberSnapshot.data().advance || 0),
        { allowZero:true }
      );
      const amountCents = parseFundAmountToCents(
        String(deposit.amount),
        { allowZero:true }
      );
      transaction.update(memberRef, {
        advance:reverseLegacyDepositAdvance(balanceCents, amountCents) / 100
      });
      transaction.delete(depositRef);
      transaction.set(auditRef, {
        recordType:"fund",
        messId,
        actorUid:user.uid,
        actorRole:profile.role,
        recordId:id,
        action:"legacy_deposit_deleted",
        before:{
          member:deposit.member || "", memberId:deposit.memberId || null,
          amountCents, method:deposit.method || "Cash",
          trxId:deposit.trxId || "", note:deposit.note || "",
          date:deposit.date || "", month:deposit.month || "",
          billingMonth:deposit.billingMonth || null
        },
        after:null,
        reason:"Manager deleted a legacy deposit; member advance reversed atomically. No Fund transaction was changed.",
        createdAt:serverTimestamp()
      });
    });
    alert("Legacy deposit deleted. No Fund transaction was changed.");
    if(editDepositId === id){
      editDepositId = null;
      editedDeposit = null;
      depositForm.reset();
      document.getElementById("depositActualConfirmation").hidden = false;
      document.getElementById("depositActualConfirmed").required = true;
      depositForm.querySelector('button[type="submit"]').textContent = "Save Deposit";
    }
    await loadDeposits();
  }catch(error){
    console.error("Deposit deletion failed:", error);
    alert(error.message || "Delete Failed");
  }
}

// ==========================
// GLOBAL
// ==========================

window.viewReceipt =
viewReceipt;

window.printReceipt =
printReceipt;

window.deletePayment =
deletePayment;
window.editDeposit = editDeposit;


// ==========================
// AUTO DATE
// ==========================

if(depositDate){

depositDate.value =

new Date()

.toISOString()

.split("T")[0];

}


// ==========================
// INIT
// ==========================

authReady.then((user)=>{
  if(!user) return;
  loadMembers();
  loadDeposits();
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

}
