/* ===========================================
   Smart Mess BD ERP
   Enterprise Bazaar Module v6.0
   expenses.js  (PART-1)
   Replace file header + DOM Section
=========================================== */

import {
auth,
db
}
from "../../firebase/firebase-config.js";

import {
collection,
getDocs,
getDocsFromServer,
getDoc,
doc,
runTransaction,
serverTimestamp,
currentMessId
}
from "../../firebase/tenant-data.js";
import {
  assertVoidReason,
  canManageExpenses,
  normalizeExpenseDate,
  parseAmountToCents
} from "./expense-helpers.mjs";
import { publishMessNotification } from "./notifications.js";
import { queueBazaarBill, listPendingBazaarBills, removePendingBazaarBill, markPendingBazaarConflict } from "./offline-queue.js";


/* ===========================================
   ELEMENTS
=========================================== */

const expenseBy =
document.getElementById(
"expenseBy"
);

const expenseDate =
document.getElementById(
"expenseDate"
);

const itemName =
document.getElementById(
"itemName"
);

const customItem =
document.getElementById(
"customItem"
);

const itemQty =
document.getElementById(
"itemQty"
);

const itemUnit =
document.getElementById(
"itemUnit"
);

const itemAmount =
document.getElementById(
"itemAmount"
);

const addItemBtn =
document.getElementById(
"addItemBtn"
);

const billItems =
document.getElementById(
"billItems"
);

const saveBillBtn =
document.getElementById(
"saveBillBtn"
);

const expenseTable =
document.getElementById(
"expenseTable"
);

const searchExpense =
document.getElementById(
"searchExpense"
);

const filterExpenseDate =
document.getElementById(
"filterExpenseDate"
);

const foodExpenseText =
document.getElementById(
"foodExpense"
);

const fixedExpenseText =
document.getElementById(
"fixedExpense"
);

const grandTotal =
document.getElementById(
"grandTotal"
);


/* ===========================================
   GLOBAL
=========================================== */

let bazaarItems = [];
let marketMembers = [];
let syncingPendingBazaarBills = false;

let editBillId = null;
let editedBill = null;
let savingBill = false;
let canWriteMarket = false;
const marketPaymentFields = [
  "fundPaymentStatus", "fundTransactionId", "fundPaidAt",
  "fundPaidBy", "fundPaidAmountCents"
];

async function requireMarketManager(){
  await auth.authStateReady();
  const user = auth.currentUser;
  const messId = currentMessId();
  const profile = user?.emailVerified
    ? (await getDoc(doc(db, "users", user.uid))).data()
    : null;
  if(!canManageExpenses(profile, messId)){
    throw new Error("Only an active Manager/Admin in this mess can manage Bazaar bills.");
  }
  return { user, messId, profile };
}

function marketBillCanBeChanged(record){
  return record && [undefined, "bazaar"].includes(record.expenseType) && record.status !== "void" &&
    !marketPaymentFields.some((field)=>Object.hasOwn(record, field));
}

function escapeMarketText(value){
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

const foodCategories = [

"Bazaar",
"Fish",
"Meat",
"Rice",
"Oil",
"Vegetables"

];


/* ===========================================
   LOAD MEMBERS
=========================================== */

async function loadMembers(){

if(
!expenseBy
){
return;
}

expenseBy.replaceChildren(new Option("Select Member", ""));

const snapshot = await getDocs(collection(db, "members"));
marketMembers = snapshot.docs.map(memberDoc => ({
  id: memberDoc.id,
  ...memberDoc.data()
}));
marketMembers.forEach(member => {
  if(typeof member.name === "string" && member.name.trim()){
    expenseBy.add(new Option(member.name, member.name));
  }
});

}



async function refreshPendingBazaarPanel() {
  const panel = document.getElementById("pendingBazaarPanel");
  const list = document.getElementById("pendingBazaarList");
  const count = document.getElementById("pendingBazaarCount");
  if (!panel || !list) return;
  const user = auth.currentUser;
  if (!user?.uid) return;
  try {
    const pending = await listPendingBazaarBills(currentMessId(), user.uid);
    panel.hidden = pending.length === 0;
    if (count) count.textContent = String(pending.length);
    list.replaceChildren();
    for (const entry of pending) {
      const row = document.createElement("div");
      row.className = "d-flex justify-content-between align-items-start gap-2 border-top py-2";
      const details = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = (entry.bill.member || "Member") + " • " + entry.bill.date + " • " + Number(entry.bill.amount || 0).toFixed(2) + " ৳";
      const state = document.createElement("p");
      state.className = "small mb-0";
      state.textContent = entry.status === "conflict"
        ? "যাচাই প্রয়োজন: " + (entry.lastError || "Conflict")
        : "Sync-এর অপেক্ষায়";
      details.append(title, state);
      const discard = document.createElement("button");
      discard.type = "button";
      discard.className = "btn btn-sm btn-outline-danger";
      discard.textContent = "Discard";
      discard.addEventListener("click", async () => {
        if (!confirm("এই Pending বাজারের বিল বাতিল করবেন?")) return;
        await removePendingBazaarBill(entry.operationId);
        await refreshPendingBazaarPanel();
      });
      row.append(details, discard);
      list.append(row);
    }
  } catch (error) {
    console.error("Pending Bazar Queue display failed:", error);
  }
}

async function syncPendingBazaarBills() {
  const user = auth.currentUser;
  if (syncingPendingBazaarBills || !navigator.onLine || !canWriteMarket || !user?.uid) return;
  syncingPendingBazaarBills = true;
  try {
    await requireMarketManager();
    const pending = await listPendingBazaarBills(currentMessId(), user.uid);
    for (const entry of pending) {
      if (entry.status === "conflict") continue;
      if (auth.currentUser?.uid !== user.uid) break;
      try {
        const voucherNo = "BZ-" + entry.bill.date.replaceAll("-", "") + "-O" +
          entry.operationId.replaceAll("-", "").slice(0, 16).toUpperCase();
        const reference = doc(db, "expenses", voucherNo);
        await runTransaction(db, async transaction => {
          const existing = await transaction.get(reference);
          if (existing.exists()) {
            if (existing.data().offlineOperationId === entry.operationId) return;
            throw new Error("OFFLINE_CONFLICT: Voucher ID already belongs to another bill.");
          }
          transaction.set(reference, {
            ...entry.bill,
            voucherNo,
            offlineOperationId: entry.operationId,
            createdAt: new Date().toISOString()
          });
        });
        const linkedMembers = marketMembers.filter(member =>
          member.name === entry.bill.member && typeof member.authUid === "string"
        );
        if (linkedMembers.length === 1) {
          await publishMessNotification({
            recipientUid: linkedMembers[0].authUid,
            type: "bazar_expense",
            priority: "normal",
            title: "বাজারের বিল সংরক্ষিত হয়েছে",
            message: voucherNo + " নম্বর বাজারের বিল সংরক্ষণ করা হয়েছে।",
            sourceId: "bill_" + voucherNo
          }).catch(error => console.error("Offline bazar notification failed:", error));
        }
        await removePendingBazaarBill(entry.operationId);
      } catch (error) {
        if (error.code === "permission-denied" || /OFFLINE_CONFLICT|accounting period|already exists/i.test(error.message || "")) {
          await markPendingBazaarConflict(entry.operationId, error.message);
        } else {
          console.warn("Bazar bill remains queued for retry:", error);
          break;
        }
      }
    }
    await refreshPendingBazaarPanel();
    await loadExpenses();
  } catch (error) {
    console.error("Pending Bazar Sync failed:", error);
  } finally {
    syncingPendingBazaarBills = false;
  }
}

window.addEventListener("online", syncPendingBazaarBills);
window.addEventListener("pageshow", () => { if (navigator.onLine) void syncPendingBazaarBills(); });
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && navigator.onLine) void syncPendingBazaarBills();
});
document.getElementById("retryPendingBazaar")?.addEventListener("click", syncPendingBazaarBills);

/* ===========================================
   REFRESH BILL TABLE
=========================================== */

function refreshBillTable(){

billItems.innerHTML = "";

let total = 0;

bazaarItems.forEach(

(item,index)=>{

total +=
Number(
item.amount
);

billItems.innerHTML +=

`

<tr>

<td>

${escapeMarketText(item.name)}

</td>

<td>

${escapeMarketText(item.qty)}

</td>

<td>

${escapeMarketText(item.unit)}

</td>

<td>

${escapeMarketText(item.amount)} ৳

</td>

<td>

<button

type="button"

class="btn btn-danger btn-sm"

onclick="removeItem(${index})"

>

Delete

</button>

</td>

</tr>

`;

}

);

grandTotal.value =
total;

}


/* ===========================================
   REMOVE ITEM
=========================================== */

window.removeItem =

(index)=>{

bazaarItems.splice(
index,
1
);

refreshBillTable();

};


/* ===========================================
   ADD ITEM
=========================================== */

addItemBtn.addEventListener(

"click",

()=>{

if(!canWriteMarket || savingBill) return;
let product =

itemName.value;

if(

product ===
"Other"

){

product =

customItem.value;

}

product = product.trim();
const qty = itemQty.value;

const unit =
itemUnit.value;

const amount =
itemAmount.value;

try{
  if(!product || !Number.isFinite(Number(qty)) || Number(qty) <= 0 || !unit){
    throw new Error("Enter an item, a positive quantity, and a unit.");
  }
  bazaarItems.push({ name:product, qty, unit, amount:parseAmountToCents(amount) / 100 });
}catch(error){
  alert(error.message);
  return;
}

refreshBillTable();

itemName.selectedIndex = 0;

customItem.value = "";

itemQty.value = "";

itemAmount.value = "";

}

);


/* ===========================================
   AUTO DATE
=========================================== */

expenseDate.value =

new Date()

.toISOString()

.split("T")[0];


/* ===========================================
   SEARCH
=========================================== */

searchExpense.addEventListener(

"keyup",

()=>{

loadExpenses();

}

);

filterExpenseDate.addEventListener(

"change",

()=>{

loadExpenses();

}

);


/* ===========================================
   INIT
=========================================== */

const marketForm = document.getElementById("expenseForm");
marketForm.hidden = true;
void (async()=>{
  try{
    await requireMarketManager();
    canWriteMarket = true;
    marketForm.hidden = false;
    await loadMembers();
    await refreshPendingBazaarPanel();
    await syncPendingBazaarBills();
  }catch(error){
    if(canWriteMarket) console.error("Bazaar member list failed", error);
  }
  await loadExpenses();
})();

/* ===========================================
   Smart Mess BD ERP
   Enterprise Bazaar Module v6.0
   expenses.js (PART-2)
   Firebase Save + History Load
=========================================== */


/* ===========================================
   SAVE BAZAAR BILL
=========================================== */

saveBillBtn.addEventListener("click", async()=>{
  if(savingBill || !canWriteMarket) return;
  savingBill = true;
  saveBillBtn.disabled = true;
  try{
    if (navigator.onLine) {
      await requireMarketManager();
    } else if (!canWriteMarket || !auth.currentUser?.emailVerified) {
      throw new Error("Offline entry requires a previously verified Manager/Admin session.");
    } else {
      currentMessId();
    }
    if(!bazaarItems.length) throw new Error("Add at least one item.");
    if(!expenseBy.value || expenseBy.selectedIndex < 1) throw new Error("Select a member.");
    const { date, billingMonth } = normalizeExpenseDate(
      expenseDate.value, expenseDate.value.slice(0, 7)
    );
    const totalCents = bazaarItems.reduce((sum,item)=>sum + parseAmountToCents(String(item.amount)),0);
    if(!Number.isSafeInteger(totalCents)){
      throw new Error("The bill total exceeds the supported amount.");
    }
    const items = bazaarItems.map((item)=>({ ...item }));
    const bill = {
      member:expenseBy.value,
      date,
      month:billingMonth,
      category:"Bazaar",
      items,
      amount:totalCents / 100,
      note:"Multi Item Bazaar"
    };

    if (!navigator.onLine) {
      if (editBillId) throw new Error("অফলাইনে পুরোনো বাজারের বিল পরিবর্তন করা যাবে না।");
      const currentUser = auth.currentUser;
      if (!currentUser?.uid) throw new Error("Sign in before queuing an offline Bazar Bill.");
      await queueBazaarBill({
        messId: currentMessId(),
        uid: currentUser.uid,
        operationId: crypto.randomUUID(),
        bill
      });
      alert("বাজারের বিল এই ডিভাইসে রাখা হয়েছে। ইন্টারনেট ফিরলে Sync হবে।");
      resetBazaarForm();
      await refreshPendingBazaarPanel();
      return;
    }

    let createdVoucherId = null;
    if(editBillId){
      const ref = doc(db, "expenses", editBillId);
      const original = editedBill;
      await runTransaction(db, async(transaction)=>{
        const live = (await transaction.get(ref)).data();
        if(!marketBillCanBeChanged(live)){
          throw new Error("This bill was removed, voided, or linked to a Fund payment.");
        }
        if(["amount","member","date","voucherNo","note"].some((field)=>live[field] !== original[field]) ||
          JSON.stringify(live.items) !== JSON.stringify(original.items)){
          throw new Error("The Bazaar bill changed elsewhere. Open it again before editing.");
        }
        transaction.update(ref, {
          ...bill,
          ...(Object.hasOwn(live, "billingMonth") && { billingMonth }),
          updatedAt:serverTimestamp()
        });
      });
      alert("Bazaar Bill Updated");
    }else{
      const prefix = "BZ-" + date.replaceAll("-", "") + "-";
      const snapshot = await getDocsFromServer(collection(db, "expenses"));
      let highest = 0;
      for(const record of snapshot.docs){
        const voucher = record.data().voucherNo;
        if(typeof voucher === "string" && voucher.startsWith(prefix)){
          const suffix = voucher.slice(prefix.length);
          const serial = Number(suffix);
          if(/^\d+$/.test(suffix) && Number.isSafeInteger(serial)){
            highest = Math.max(highest, serial);
          }
        }
      }
      await runTransaction(db, async(transaction)=>{
        for(let offset = 1; offset <= 8; offset++){
          const serial = highest + offset;
          if(!Number.isSafeInteger(serial)) break;
          const voucherNo = prefix + String(serial).padStart(3, "0");
          const ref = doc(db, "expenses", voucherNo);
          if(!(await transaction.get(ref)).exists()){
            transaction.set(ref, { ...bill, voucherNo, createdAt:new Date().toISOString() });
            createdVoucherId = voucherNo;
            return;
          }
        }
        throw new Error("Could not reserve a Bazaar voucher. Refresh and try again.");
      });
      alert("Bazaar Bill Saved");
    }
    if(createdVoucherId){
      const shopper = marketMembers.find(member => member.name === expenseBy.value);
      if(shopper?.authUid){
        await publishMessNotification({
          recipientUid: shopper.authUid,
          type: "bazar_expense",
          priority: "normal",
          title: "বাজারের বিল সংরক্ষিত হয়েছে",
          message: `${createdVoucherId} নম্বর বাজারের বিল সংরক্ষণ করা হয়েছে।`,
          sourceId: `bill_${createdVoucherId}`
        }).catch(error => console.error("Bazaar bill notification failed after save:", error));
      }
    }
    resetBazaarForm();
    await loadExpenses();
  }catch(error){
    console.error("Bazaar bill save failed",error);
    alert(error.code === "permission-denied"
      ? "The bill could not be saved. Check your Mess permissions and whether the accounting period is open."
      : error.message || "Bazaar bill save failed.");
  }finally{
    savingBill = false;
    saveBillBtn.disabled = false;
  }
});


/* ===========================================
   LOAD HISTORY
=========================================== */

async function loadExpenses(){

expenseTable.innerHTML = "";

let foodTotal = 0;

let fixedTotal = 0;

const snapshot =

await getDocs(

collection(
db,
"expenses"
)

);
const settingsSnapshot = await getDoc(doc(db, "settings", "mess_settings"));

let bills = [];

snapshot.forEach(

(docItem)=>{

bills.push({

id:
docItem.id,

...docItem.data()

});

}

);

bills.sort(

(a,b)=>

new Date(
b.date
)

-

new Date(
a.date
)

);

const search =

searchExpense.value
.toLowerCase();

const filter =

filterExpenseDate.value;

bills.forEach(

(expense)=>{

if(

search &&

![expense.member, expense.title, expense.category]
.some((value)=>String(value || "").toLowerCase().includes(
search
))

){

return;

}

if(expense.expenseType === "fixed"){
  if(expense.status !== "void"){
    fixedTotal += Number(expense.amount || 0);
  }
  return;
}

if(

filter &&

expense.date
!=
filter

){

return;

}

if(
  expense.status !== "void" &&
  foodCategories.includes(expense.category)
){

foodTotal +=
Number(
expense.amount || 0
);

}else if(expense.status !== "void"){

fixedTotal +=
Number(
expense.amount || 0
);

}

expenseTable.innerHTML += `


<tr>

<td>

${escapeMarketText(expense.date)}
${expense.voucherNo ? `<small class="d-block text-muted">${escapeMarketText(expense.voucherNo)}</small>` : ""}

</td>

<td>

${escapeMarketText(expense.member)}

</td>

<td>

${

expense.items

?

expense.items.length
+
" Items"

:

escapeMarketText(expense.category)

}

</td>

<td>

${escapeMarketText(expense.amount)} ৳

</td>

<td>

${

expense.items

?

expense.items
.map(
i=>escapeMarketText(i.name)
)
.join(", ")

:

escapeMarketText(expense.note)

}

</td>

<td>
${expense.status === "void" ? `Voided: ${escapeMarketText(expense.voidReason || "—")}` : "Active"}
</td>

<td>
${
canWriteMarket && marketBillCanBeChanged(expense)
?

`

${expense.category === "Bazaar" ? `<button
type="button"
class="btn btn-primary btn-sm"
data-market-action="edit" data-expense-id="${escapeMarketText(expense.id)}">
Edit</button>` : ""}

<button
type="button"
class="btn btn-danger btn-sm"
data-market-action="void" data-expense-id="${escapeMarketText(expense.id)}">

Void

</button>

`

:

""

}

<button
type="button"
class="btn btn-success btn-sm"
data-market-action="print" data-expense-id="${escapeMarketText(expense.id)}">

Print

</button>

</td>

</tr>

`;

}

);

foodExpenseText.innerText =

foodTotal.toFixed(2);

fixedExpenseText.innerText =

fixedTotal.toFixed(2);

const alertBox = document.getElementById("bazaarBudgetAlert");
if(alertBox){
  alertBox.hidden = true;
  const settings = settingsSnapshot.exists() ? settingsSnapshot.data() : {};
  const limit = Number(settings.bazaarMonthlyLimit || 0);
  if(settings.bazaarAlertEnabled === true && Number.isFinite(limit) && limit > 0){
    const today = new Date();
    const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
    const monthSpend = bills
      .filter((bill)=>bill.status !== "void" && bill.category === "Bazaar"
        && String(bill.month || bill.date || "").slice(0, 7) === month)
      .reduce((sum, bill)=>sum + Math.max(0, Number(bill.amount) || 0), 0);
    if(monthSpend >= limit){
      alertBox.className = "alert alert-danger";
      alertBox.textContent = `Bazaar spending alert: this month's active Bazaar expenses are ৳${monthSpend.toFixed(2)}, at or above the ৳${limit.toFixed(2)} limit.`;
      alertBox.hidden = false;
    }
  }
}

}

/* ===========================================
   Smart Mess BD ERP
   Enterprise Bazaar Module v6.0
   expenses.js (PART-3)
   Edit + Delete + Final Logic
=========================================== */


/* ===========================================
   EDIT BILL
=========================================== */

window.editBill = async(id)=>{

try{
if(savingBill) return;
await requireMarketManager();

const docRef =

await getDoc(

doc(
db,
"expenses",
id
)

);

if(
!docRef.exists()
){

alert(
"Bill Not Found"
);

return;

}

const data =
docRef.data();
if(!marketBillCanBeChanged(data) || data.category !== "Bazaar"){
  throw new Error("Only an active Bazaar bill without a Fund payment can be edited here.");
}

editBillId = id;
editedBill = data;

expenseBy.value =
data.member;

expenseDate.value =
data.date;

bazaarItems =

(data.items || []).map((item)=>({ ...item }));

refreshBillTable();

window.scrollTo({

top:0,

behavior:"smooth"

});

saveBillBtn.innerText =
"Update Bazaar Bill";

}catch(error){

console.log(
error
);

alert(error.message || "Edit Load Failed");

}

};

window.printBill = async(id)=>{

const docSnap =

await getDoc(

doc(
db,
"expenses",
id
)

);

if(
!docSnap.exists()
){

alert(
"Bill Not Found"
);

return;

}

const bill =
docSnap.data();

let messName = "Smart Mess BD";
let messMobile = "";
let messAddress = "";
let messLogo = "assets/images/default-logo.png";


const settingSnapshot =
await getDocs(
collection(db,"settings")
);

settingSnapshot.forEach((doc)=>{

const setting = doc.data();

messName =
setting.messName || messName;

messMobile =
setting.mobile || "";

messAddress =
setting.address || "";

if(setting.logo){
    messLogo =
    setting.logo;
}

});

let memberMobile = "";

const memberSnapshot =
await getDocs(
collection(db,"members")
);

memberSnapshot.forEach((doc)=>{

const member = doc.data();

if(member.name === bill.member){

memberMobile =
member.mobile || "";

}

});

let html = "";

html +=

`

<center>

<img
src="${messLogo}"
style="
width:80px;
height:80px;
border-radius:50%;
"
>

<h2>
${messName}
</h2>

<div>
${messAddress}
</div>

<div>
Mobile : ${messMobile}
</div>

<h4>
Bazaar Expense Bill
</h4>

</center>

<hr>

<b>

<b>Bazaar By :</b>
${bill.member}

<br>

<b>Mobile :</b>
${memberMobile}

<br>

<b>Voucher No :</b>

${bill.voucherNo || "-"}

<br><br>

<b>

Date :

</b>

${bill.date}

<br><br>

<table
border="1"
width="100%"
cellpadding="8"
style="border-collapse:collapse;">

<tr>

<th>

Item

</th>

<th>

Qty

</th>

<th>

Unit

</th>

<th>

Amount

</th>

</tr>

`;

bill.items.forEach(

(item)=>{

html +=

`

<tr>

<td>

${item.name}

</td>

<td>

${item.qty}

</td>

<td>

${item.unit}

</td>

<td>

${item.amount}

</td>

</tr>

`;

}

);

html +=

`

</table>

<br>

<h3>

Total :

${bill.amount} ৳

</h3>

<br><br>

<table width="100%">

<tr>

<td>
Bazaar Man Signature

<br><br>

__________________
</td>

<td align="right">
Manager Signature

<br><br>

__________________
</td>

</tr>

</table>

`;

const printWindow =

window.open(
"",
"",
"width=900,height=700"
);

printWindow.document.write(

html

);

printWindow.document.close();

printWindow.focus();

setTimeout(()=>{
    printWindow.print();
    printWindow.close();
},500);
};
/* ===========================================
   DELETE BILL
=========================================== */

window.deleteBill = async(id)=>{

try{
if(savingBill) return;
const reason = prompt("Enter the reason for voiding this expense:");
if(reason === null) return;
const voidReason = assertVoidReason(reason);
const { user, profile, messId } = await requireMarketManager();
const recordRef = doc(db, "expenses", id);
const auditId = crypto.randomUUID();
const auditRef = doc(db, "membershipAudit", auditId);
await runTransaction(db, async(transaction)=>{
  const recordSnapshot = await transaction.get(recordRef);
  if(!recordSnapshot.exists()) throw new Error("Expense record no longer exists.");
  const before = recordSnapshot.data();
  if(!marketBillCanBeChanged(before)){
    throw new Error("This expense is already void or is linked to a Fund payment.");
  }
  transaction.update(recordRef, {
    status:"void",
    voidReason,
    updatedAt:serverTimestamp(),
    lastAuditId:auditId
  });
  transaction.set(auditRef, {
    recordType:"expense",
    messId,
    actorUid:user.uid,
    actorRole:profile.role,
    recordId:id,
    action:"legacy_expense_voided",
    before:{
      category:before.category || null,
      amount:before.amount || null,
      status:before.status || "active"
    },
    after:{
      category:before.category || null,
      amount:before.amount || null,
      status:"void"
    },
    reason:voidReason,
    createdAt:serverTimestamp()
  });
});
loadExpenses();
alert("Expense voided. The historical record was preserved.");

}catch(error){

console.error("Expense void failed:", error);
alert(error.message || "Unable to void expense.");

}

};


/* ===========================================
   RESET FORM
=========================================== */

function resetBazaarForm(){

bazaarItems = [];

editBillId = null;
editedBill = null;

refreshBillTable();

expenseBy.selectedIndex = 0;

expenseDate.value =

new Date()

.toISOString()

.split("T")[0];

itemName.selectedIndex = 0;

customItem.value = "";

itemQty.value = "";

itemAmount.value = "";

saveBillBtn.innerText =

"💾 Save Bazaar Bill";

}


/* ===========================================
   UPDATE SAVE SECTION
=========================================== */

function calculateFoodExpense(){

let total = 0;

bazaarItems.forEach(

(item)=>{

total +=
Number(
item.amount
);

}

);

return total;

}


/* ===========================================
   WINDOW EXPORT
=========================================== */

expenseTable.addEventListener("click", (event)=>{
  const button = event.target.closest("[data-market-action]");
  if(!button || !expenseTable.contains(button)) return;
  const { marketAction, expenseId } = button.dataset;
  if(marketAction === "edit") window.editBill(expenseId);
  if(marketAction === "void") window.deleteBill(expenseId);
  if(marketAction === "print") window.printBill(expenseId);
});

window.editBill =
editBill;

window.deleteBill =
deleteBill;

window.printBill =
printBill;

window.removeItem =
removeItem;
