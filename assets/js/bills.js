import {

db

}

from '../../firebase/firebase-config.js';

import {

collection,
getDocs

}

from "../../firebase/tenant-data.js";
import {
moneyToCents,
sumMoneyInCents
}
from "./report-helpers.mjs";
import {
  calculateAllTimeMealSummary
} from "./meal-helpers.mjs";
import {
  getMemberFixedExpenseAllocationCents
} from "./expense-helpers.mjs";

/* ELEMENTS */

const billTable =
document.getElementById('billTable');

const totalMealsCard =
document.getElementById('totalMealsCard');

const mealRateCard =
document.getElementById('mealRateCard');

const foodExpenseCard =
document.getElementById('foodExpenseCard');

const fixedExpenseCard =
document.getElementById('fixedExpenseCard');

const totalAdvanceCard =
document.getElementById('totalAdvanceCard');

const totalDueCard =
document.getElementById('totalDueCard');

const totalDepositsCard =
document.getElementById('totalDepositsCard');

const searchBill =
document.getElementById('searchBill');
function saveActivity(icon,text){

const activities =
JSON.parse(
localStorage.getItem('activities')
) || [];

activities.unshift({
icon,
text,
time:new Date().toLocaleString()
});

localStorage.setItem(
'activities',
JSON.stringify(
activities.slice(0,100)
)
);

}

/* LOAD */

async function loadBills(){

try{

billTable.innerHTML='';

const memberSnapshot =
await getDocs(
collection(db,'members')
);

const mealSnapshot =
await getDocs(
collection(db,'meals')
);

const expenseSnapshot =
await getDocs(
collection(db,'expenses')
);

const depositSnapshot =
await getDocs(
collection(db,'deposits')
);

const settingsSnapshot =
await getDocs(
collection(db,'settings')
);

let buaSalary = 600;

settingsSnapshot.forEach((doc)=>{

const data = doc.data();

buaSalary =
Number(data.buaSalary || 600);

});

const mealSummary = calculateAllTimeMealSummary(
  mealSnapshot.docs.map((mealDoc)=>({
    id: mealDoc.id,
    ...mealDoc.data()
  }))
);
let totalMeals = mealSummary.mealUnits;

let totalFoodExpense = 0;

let totalFixedExpense = 0;

const foodCategories = [

'Bazaar',
'Fish',
'Meat',
'Rice',
'Oil',
'Vegetables'

];
const fixedExpenses = expenseSnapshot.docs
  .map((expenseDoc)=>expenseDoc.data())
  .filter((expense)=>!foodCategories.includes(expense.category));

/* EXPENSE */

expenseSnapshot.forEach((expenseDoc)=>{

const expense = expenseDoc.data();

if(expense.status === 'void'){
  return;
}

if(

foodCategories.includes(
expense.category
)

){

totalFoodExpense += Number(
expense.amount || 0
);

}else{

totalFixedExpense += Number(
expense.amount || 0
);

}

});

/* SUMMARY */

totalMealsCard.innerText =
totalMeals.toFixed(1);

mealRateCard.innerText =
'Unavailable';

foodExpenseCard.innerText =
totalFoodExpense.toFixed(2) + ' ৳';

fixedExpenseCard.innerText =
totalFixedExpense.toFixed(2) + ' ৳';

/* SEARCH */

const searchValue =
searchBill.value.toLowerCase();

const totalDepositsCents = sumMoneyInCents(
depositSnapshot.docs.map((depositDoc)=>depositDoc.data().amount),
depositSnapshot.docs.map((depositDoc)=>`Deposit ${depositDoc.id} amount`)
);

/* LOOP */

let totalAdvanceCents = 0;
memberSnapshot.forEach((memberDoc)=>{

const member = memberDoc.data();
const fixedShareCents = getMemberFixedExpenseAllocationCents(
  fixedExpenses,
  memberDoc.id
);
const fixedShare =
  fixedShareCents === null
    ? 'Unavailable'
    : `${(fixedShareCents / 100).toFixed(2)} ৳`;

const memberMealSummary = mealSummary.members.find((item)=>
  item.memberId === memberDoc.id ||
  (!item.memberId &&
    item.member.toLocaleLowerCase() ===
      String(member.name || '').trim().toLocaleLowerCase())
);
const memberMeals = memberMealSummary?.mealUnits || 0;

let expensePaid = 0;

/* PERSONAL EXPENSE */

expenseSnapshot.forEach((expenseDoc)=>{

const expense = expenseDoc.data();

if(expense.status === 'void'){
  return;
}

if(

expense.member === member.name

){

expensePaid += Number(
expense.amount || 0
);

}

});

/* FINAL */

const foodBill = null;

const rent =
Number(member.rent || 0);

const advance =
Number(member.advance || 0);

const previousDue =
Number(member.due || 0);
const memberBuaBill =

member.cookBill === 'yes'

? buaSalary

: 0;

const finalBill = null;

totalAdvanceCents += moneyToCents(
advance,
`Member ${memberDoc.id} advance`
);

if(
searchValue &&
!String(member.name || "").toLowerCase().includes(searchValue)
){
return;
}

/* STATUS */

const status =
'<span class="badge bg-secondary">Unavailable</span>';

/* COLOR */

const finalColor = 'text-muted';

/* TABLE */

billTable.innerHTML += `

<tr>

<td>

<div class="d-flex align-items-center gap-2">

<div style="width:40px;height:40px;border-radius:50%;background:#008f4c;color:white;display:flex;justify-content:center;align-items:center;font-weight:bold;">

${member.name.charAt(0)}

</div>

${member.name}

</div>

</td>

<td>

${memberMeals.toFixed(1)}

</td>

<td>

${foodBill === null ? 'Unavailable' : foodBill.toFixed(2) + ' ৳'}

</td>

<td>

${fixedShare}

</td>

<td>

${memberBuaBill.toFixed(2)} ৳

</td>

<td>

${rent.toFixed(2)} ৳

</td>

<td>

${advance.toFixed(2)} ৳

</td>

<td>

${expensePaid.toFixed(2)} ৳

</td>

<td>

${previousDue.toFixed(2)} ৳

</td>

<td class="${finalColor} fw-bold">

${finalBill === null ? 'Unavailable' : finalBill.toFixed(2) + ' ৳'}

</td>

<td>

${status}

</td>

</tr>

`;

});

totalAdvanceCard.innerText =
(totalAdvanceCents / 100).toFixed(2) + ' ৳';
totalDueCard.innerText =
'Unavailable';
totalDepositsCard.innerText =
(totalDepositsCents / 100).toFixed(2) + ' ৳';

}catch(error){
console.error('Unable to load bills report:', error);
if(typeof window.showToast === 'function'){
window.showToast(error.message, 'error');
}else{
window.alert(`Unable to load bills report: ${error.message}`);
}
}

}

/* SEARCH */

searchBill.addEventListener(
'keyup',
loadBills
);

/* PRINT */

window.printBills = function(){

window.print();

}

/* PDF */

window.downloadBillPDF = function(){

const { jsPDF } = window.jspdf;

const doc = new jsPDF();

doc.text(
'Smart Mess BD Monthly Bills',
20,
20
);

let y = 40;

document.querySelectorAll('#billTable tr')
.forEach((row)=>{

doc.text(
row.innerText,
20,
y
);

y += 20;

});

doc.save(
'Smart-Mess-Bills.pdf'
);

}

/* WHATSAPP */

window.shareBillsWhatsApp = function(){

let message =
'*Smart Mess BD Monthly Bills*%0A%0A';

document.querySelectorAll('#billTable tr')
.forEach((row)=>{

message += row.innerText + '%0A%0A';

});

window.open(

`https://wa.me/?text=${message}`,

'_blank'

);

}
window.generateMonthlyBill = function(){

saveActivity(
'📄',
'Monthly Bill Generated'
);

showToast(
'Monthly Bill Generated Successfully'
);

loadBills();

}

/* INIT */

loadBills();
/* EXPORT CSV */

window.exportBillsCSV = function(){

let csv = [];

const rows =
document.querySelectorAll('table tr');

rows.forEach((row)=>{

const cols =
row.querySelectorAll('td, th');

let rowData = [];

cols.forEach((col)=>{

rowData.push(
`"${col.innerText}"`
);

});

csv.push(
rowData.join(',')
);

});

/* FILE */

const csvFile =
new Blob(

[csv.join('\n')],

{

type:'text/csv'

}

);

/* DOWNLOAD */

const downloadLink =
document.createElement('a');

downloadLink.download =
'Smart-Mess-Bills.csv';

downloadLink.href =
window.URL.createObjectURL(
csvFile
);

downloadLink.style.display='none';

document.body.appendChild(
downloadLink
);

downloadLink.click();

}