import { db }
from '../../firebase/firebase-config.js';

import {

collection,
getDocs

}

from "../../firebase/tenant-data.js";
import {
  calculateMonthlyMealSummary,
  currentMonthKey
} from "./meal-helpers.mjs";

/* ===================================

SMART MESS BD
INVOICE ENGINE V2.6.3

=================================== */

/* ELEMENTS */

const invoiceLogo =
document.getElementById(
'invoiceLogo'
);

const invoiceMessName =
document.getElementById(
'invoiceMessName'
);

const invoiceAddress =
document.getElementById(
'invoiceAddress'
);

const invoiceMessInfo =
document.getElementById(
'invoiceMessInfo'
);

const invoiceBuaBill =
document.getElementById(
'invoiceBuaBill'
);

const memberName =
document.getElementById(
'memberName'
);

const memberMobile =
document.getElementById(
'memberMobile'
);

const memberRoom =
document.getElementById(
'memberRoom'
);

const invoiceNumber =
document.getElementById(
'invoiceNumber'
);

const billingMonth =
document.getElementById(
'billingMonth'
);

const totalCharges =
document.getElementById(
'totalCharges'
);

const invoiceMeals =
document.getElementById(
'invoiceMeals'
);

const invoiceMealRate =
document.getElementById(
'invoiceMealRate'
);

const invoiceFoodBill =
document.getElementById(
'invoiceFoodBill'
);

const invoiceFixedBill =
document.getElementById(
'invoiceFixedBill'
);

const invoiceRent =
document.getElementById(
'invoiceRent'
);

const invoiceAdvance =
document.getElementById(
'invoiceAdvance'
);

const invoiceDue =
document.getElementById(
'invoiceDue'
);

const invoiceFinal =
document.getElementById(
'invoiceFinal'
);

const invoiceStatus =
document.getElementById(
'invoiceStatus'
);

const invoiceDate =
document.getElementById(
'invoiceDate'
);

/* NEW V2.6.3 */

const paidAmount =
document.getElementById(
'paidAmount'
);

const currentDue =
document.getElementById(
'currentDue'
);

const transactionId =
document.getElementById(
'transactionId'
);

const receiptNumber =
document.getElementById(
'receiptNumber'
);



/* DATE */

invoiceDate.innerText =
new Date().toLocaleDateString();

billingMonth.innerText =
new Date().toLocaleString(

'en-US',

{

month:'long',

year:'numeric'

}

);

/* URL */

const urlParams =
new URLSearchParams(
window.location.search
);

const selectedMember =
urlParams.get(
'member'
);

/* INVOICE NUMBER */

function generateInvoiceNumber(){
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const serial = Math.floor(1000 + Math.random() * 9000);
  return `INV-${now.getFullYear()}${month}${day}-${serial}`;
}

invoiceNumber.innerText =
generateInvoiceNumber();

/* GLOBAL */

let messSettings = {};

let buaSalary = 0;

let totalMeals = 0;

let totalPaid = 0;

let memberData = {};

let previousDue = 0;

let lastReceiptNo = '-';

let lastTransactionId = '-';

/* ===================================

UTILITY

=================================== */

function money(value){

return Number(

value || 0

).toLocaleString(

'en-BD'

) + ' ৳';

}

function generateReceiptNumber(){
  return 'RCT-' + Date.now();
}

function setTransaction(

trxId,

receiptNo

){

if(

transactionId

){

transactionId.innerText =

trxId || '-';

}

lastReceiptNo =

receiptNo || '-';

}

/* ===================================

MEMBER LOADER

=================================== */

async function loadMember(){

if(

!selectedMember

){

return;

}

const memberSnapshot =

await getDocs(

collection(

db,

'members'

)

);

memberSnapshot.forEach(

(doc)=>{

const data =

doc.data();

if(

data.name ===

selectedMember

){

memberData = {
  id: doc.id,
  ...data
};

}

}

);

}

/* ===================================

MESS SETTINGS

=================================== */

async function loadMessSettings(){

const snapshot =

await getDocs(

collection(

db,

'settings'

)

);

snapshot.forEach(

(doc)=>{

messSettings =

doc.data();

}

);
buaSalary =

Number(

messSettings.buaSalary || 600

);

}

/* ===================================

LOAD BASE DATA

=================================== */

async function initializeInvoice(){

await loadMessSettings();

await loadMember();

await loadMealsData();

await loadDeposits();

updateInvoice();

}
initializeInvoice();

/* ===================================

DEPOSIT LOADER

=================================== */

async function loadDeposits(){

const depositSnapshot =

await getDocs(

collection(

db,

'deposits'

)

);

totalPaid = 0;

lastTransactionId = '-';

lastReceiptNo = '-';

depositSnapshot.forEach(

(doc)=>{

const data =

doc.data();

if(

data.member ===

selectedMember

){

totalPaid +=

Number(

data.amount || 0

);

setTransaction(

data.trxId,

data.receiptNo

);

}

});

}

/* ===================================

MEAL LOADER

=================================== */

async function loadMealsData(){

if(!selectedMember || !memberData.id){
  totalMeals = 0;
  return;
}

const mealSnapshot =
await getDocs(collection(db, 'meals'));

const mealSummary = calculateMonthlyMealSummary(
  mealSnapshot.docs.map((mealDoc)=>({
    id: mealDoc.id,
    ...mealDoc.data()
  })),
  currentMonthKey()
);
const memberSummary = mealSummary.members.find((item)=>
  item.memberId === memberData.id ||
  (!item.memberId &&
    item.member.toLocaleLowerCase() ===
      selectedMember.toLocaleLowerCase())
);
totalMeals = memberSummary?.mealUnits || 0;

}

/* ===================================

UPDATE INVOICE

=================================== */

function updateInvoice(){

if(

paidAmount

){

paidAmount.innerText =

money(

totalPaid

);

}

if(

transactionId

){

transactionId.innerText =

lastTransactionId;

}



if(

currentDue

){

currentDue.innerText = 'Unavailable';

}

if(

invoiceFinal

){

invoiceFinal.innerText = 'Unavailable';

}


if(

totalCharges

){

totalCharges.innerText = 'Unavailable';

}

if(

invoiceMeals

){

invoiceMeals.innerText =
totalMeals;

}

if(

memberName

){

memberName.innerText =

memberData.name || '';

}

if(

memberMobile

){

memberMobile.innerText =

memberData.mobile || '';

}

if(

memberRoom

){

memberRoom.innerText =

memberData.room || '';

}

if(

invoiceRent

){

invoiceRent.innerText =

money(

memberData.rent || 0

);

}

if(

invoiceAdvance

){

invoiceAdvance.innerText =

money(

memberData.advance || 0

);

}

if(

invoiceDue

){

invoiceDue.innerText =

money(

memberData.due || 0

);

}
if(

invoiceMealRate

){

invoiceMealRate.innerText = 'Unavailable';

}
if(

invoiceFoodBill

){

invoiceFoodBill.innerText = 'Unavailable';

}
if(

invoiceFixedBill

){

invoiceFixedBill.innerText = 'Unavailable';

}
const buaBill =

memberData.cookBill ===

'yes'

?

buaSalary

:

0;

if(

invoiceBuaBill

){

invoiceBuaBill.innerText =

money(

buaBill

);

}
previousDue =

Number(

memberData.due || 0

);

if(

currentDue

){

currentDue.innerText = 'Unavailable';

}

if(

invoiceFinal

){

invoiceFinal.innerText = 'Unavailable';

}

if(

totalCharges

){

totalCharges.innerText = 'Unavailable';

}

if(

invoiceMessName

){

invoiceMessName.innerText =

messSettings.messName ||

'Smart Mess BD';

}

if(

invoiceAddress

){

invoiceAddress.innerText =

messSettings.address ||

'';

}

if(

invoiceMessInfo

){

invoiceMessInfo.innerText =

messSettings.contactNumber ||

'';

}
const receiptNo =

lastReceiptNo ||

generateReceiptNumber();

if(

receiptNumber

){

receiptNumber.innerText =

receiptNo;

}

invoiceStatus.textContent = 'Unavailable';

}
