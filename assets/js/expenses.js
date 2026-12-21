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
getCurrentMessActor,
runTransaction,
serverTimestamp,
currentMessId
}
from "../../firebase/tenant-data.js";
import { onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  assertVoidReason,
  canManageExpenses,
  normalizeExpenseDate,
  parseAmountToCents
} from "./expense-helpers.mjs";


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

let lastFilteredBazaarBills = [];
let stopBazaarRealtime = null;
let editBillId = null;
let editedBill = null;
let savingBill = false;
let canWriteMarket = false;
let marketRole = null;
const marketPaymentFields = [
  "fundPaymentStatus", "fundTransactionId", "fundPaidAt",
  "fundPaidBy", "fundPaidAmountCents"
];

async function requireMarketManager(){
  await auth.authStateReady();
  const user = auth.currentUser;
  const messId = currentMessId();
  const profile = user?.emailVerified
    ? await getCurrentMessActor(db, user.uid)
    : null;
  if(!canManageExpenses(profile, messId)){
    throw new Error("Only an active Manager/Admin in this mess can manage Bazaar bills.");
  }
  marketRole = profile.role;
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

const snapshot =

await getDocs(

collection(
db,
"members"
)

);

snapshot.forEach(

(memberDoc)=>{

const member =
memberDoc.data();

if(typeof member.name === "string" && member.name.trim()){
  expenseBy.add(new Option(member.name, member.name));
}

}

);

}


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

${escapeMarketText(item.amount)} ${escapeMarketText(bill.currencySymbol || localStorage.getItem("messCurrencySymbol") || "৳")}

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
  }catch(error){
    if(canWriteMarket) console.error("Bazaar member list failed", error);
  }
  if(!stopBazaarRealtime){
    stopBazaarRealtime = onSnapshot(collection(db,"expenses"),()=>{
      loadExpenses().catch((error)=>console.error("Realtime Bazaar refresh failed:",error));
    },(error)=>console.error("Bazaar realtime listener failed:",error));
  }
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
    await requireMarketManager();
    if(!bazaarItems.length) throw new Error("Add at least one item.");
    if(!expenseBy.value || expenseBy.selectedIndex < 1) throw new Error("Select a member.");
    const { date, billingMonth } = normalizeExpenseDate(
      expenseDate.value, expenseDate.value.slice(0, 7)
    );
    const totalCents = bazaarItems.reduce((sum,item)=>sum + parseAmountToCents(String(item.amount)),0);
    if(!Number.isSafeInteger(totalCents)){
      throw new Error("The bill total exceeds the supported amount.");
    }
    const settingsSnapshot = await getDoc(doc(db,"settings","mess_settings"));
    const settings = settingsSnapshot.exists() ? settingsSnapshot.data() : {};
    let activePeriod = null;
    if(!editBillId){
      const activePeriodId = settings.activeCurrencyPeriodId;
      if(typeof activePeriodId !== "string" || !activePeriodId){
        throw new Error("Open a Currency Period before recording a new Bazaar bill.");
      }
      const periodSnapshot = await getDoc(doc(db, "currencyPeriods", activePeriodId));
      activePeriod = periodSnapshot.exists() ? periodSnapshot.data() : null;
      if(!activePeriod || activePeriod.status !== "open" || activePeriod.messId !== currentMessId()){
        throw new Error("The active Currency Period is unavailable or closed. Contact the Mess Admin.");
      }
    }
    const currencySnapshot = editBillId
      ? {
          currencyCode:editedBill.currencyCode || "BDT",
          currencySymbol:editedBill.currencySymbol || "৳",
          currencyVersion:editedBill.currencyVersion || 1,
          ...(editedBill.currencyPeriodId ? {currencyPeriodId:editedBill.currencyPeriodId} : {})
        }
      : {
          currencyCode:activePeriod.currencyCode,
          currencySymbol:activePeriod.currencySymbol,
          currencyVersion:activePeriod.sequence,
          currencyPeriodId:activePeriod.periodId
        };
    const items = bazaarItems.map((item)=>({ ...item }));
    const bill = {
      ...currencySnapshot,
      member:expenseBy.value,
      date,
      month:billingMonth,
      category:"Bazaar",
      items,
      amount:totalCents / 100,
      note:"Multi Item Bazaar"
    };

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
            return;
          }
        }
        throw new Error("Could not reserve a Bazaar voucher. Refresh and try again.");
      });
      alert("Bazaar Bill Saved");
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

lastFilteredBazaarBills = bills.filter((expense)=>{
  const matchesSearch = !search || [
    expense.member,expense.title,expense.category,
    ...(Array.isArray(expense.items) ? expense.items.map((item)=>item.name) : [])
  ].some((value)=>String(value || "").toLowerCase().includes(search));
  const matchesDate = !filter || expense.date === filter;
  return matchesSearch && matchesDate && expense.category === "Bazaar";
});

bills.forEach(

(expense)=>{

if(

search &&

![expense.member, expense.title, expense.category,
    ...(Array.isArray(expense.items) ? expense.items.map((item)=>item.name) : [])]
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

${escapeMarketText(expense.amount)} ${escapeMarketText(expense.currencySymbol || "৳")}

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
canWriteMarket && marketRole === "admin" && marketBillCanBeChanged(expense)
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
      alertBox.textContent = `Bazaar spending alert: this month's active Bazaar expenses are ${settings.currency || "৳"}${monthSpend.toFixed(2)}, at or above the ${settings.currency || "৳"}${limit.toFixed(2)} limit.`;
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

${bill.amount} ${escapeMarketText(bill.currencySymbol || localStorage.getItem("messCurrencySymbol") || "৳")}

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

document.getElementById("bazaarQuickItems")?.addEventListener("click",(event)=>{
  const button = event.target.closest("[data-quick-item]");
  if(!button) return;
  const item = button.dataset.quickItem;
  if(!Array.from(itemName.options).some((option)=>option.value === item)){
    itemName.add(new Option(item,item));
  }
  itemName.value = item;
  customItem.value = "";
});

document.getElementById("exportBazaarPdf")?.addEventListener("click",()=>{
  if(!lastFilteredBazaarBills.length){
    alert("No Bazaar records match the selected filters.");
    return;
  }
  const rows = lastFilteredBazaarBills.map((bill)=>`<tr>
    <td>${escapeMarketText(bill.date)}</td>
    <td>${escapeMarketText(bill.voucherNo || bill.id)}</td>
    <td>${escapeMarketText(bill.member)}</td>
    <td>${(bill.items || []).map((item)=>escapeMarketText(item.name)).join(", ")}</td>
    <td>${Number(bill.amount || 0).toFixed(2)} ${escapeMarketText(bill.currencySymbol || "৳")}</td>
    <td>${bill.status === "void" ? "Voided" : "Active"}</td>
  </tr>`).join("");
  const total = lastFilteredBazaarBills.filter((bill)=>bill.status !== "void")
    .reduce((sum,bill)=>sum + (Number(bill.amount) || 0),0);
  const printWindow = window.open("","_blank","width=1000,height=750");
  if(!printWindow){ alert("Allow pop-ups to export the PDF."); return; }
  printWindow.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Bazaar Accounts</title>
    <style>body{font:14px Arial;padding:24px}h1{margin-bottom:4px}table{width:100%;border-collapse:collapse;margin-top:20px}th,td{border:1px solid #999;padding:8px;text-align:left}th{background:#eee}.total{text-align:right;font-weight:bold;margin-top:16px}@media print{button{display:none}}</style>
    </head><body><h1>Smart Mess BD — Bazaar Accounts</h1><p>Generated: ${new Date().toLocaleString()}</p>
    <table><thead><tr><th>Date</th><th>Voucher</th><th>Member</th><th>Items</th><th>Amount</th><th>Status</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="total">Active Bazaar Total: ${total.toFixed(2)} ${localStorage.getItem("messCurrencySymbol") || "৳"}</p><script>window.onload=()=>window.print();</script></body></html>`);
  printWindow.document.close();
});

window.removeItem =
removeItem;
