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
  calculateMonthlyMealSummary,
  currentMonthKey
} from "./meal-helpers.mjs";
import {
  getMemberFixedExpenseAllocationCents
} from "./expense-helpers.mjs";

/* ELEMENTS */

const reportTable =
document.getElementById('reportTable');

const reportMeals =
document.getElementById('reportMeals');

const reportFood =
document.getElementById('reportFood');

const reportFixed =
document.getElementById('reportFixed');

const reportRate =
document.getElementById('reportRate');

const searchReport =
document.getElementById('searchReport');

const filterReportDate =
document.getElementById('filterReportDate');

const filterReportStatus =
document.getElementById('filterReportStatus');

const totalMembersCard =
document.getElementById('totalMembers');

const totalAdvanceCard =
document.getElementById('totalAdvance');

const totalDueCard =
document.getElementById('totalDue');

const totalDepositsCard =
document.getElementById('totalDeposits');

/* FOOD CATEGORY */

const foodCategories = [

'Bazaar',
'Fish',
'Meat',
'Rice',
'Oil',
'Vegetables'

];

/* LOAD REPORTS */

async function loadReports(){

try{

reportTable.innerHTML='';

/* GET DATA */

const memberSnapshot = await getDocs(
collection(db,'members')
);

const mealSnapshot = await getDocs(
collection(db,'meals')
);

const expenseSnapshot = await getDocs(
collection(db,'expenses')
);

const depositSnapshot = await getDocs(
collection(db,'deposits')
);

const settingsSnapshot =
await getDocs(
collection(db,'settings')
);

let buaSalary = 600;
let messSettings = {};

settingsSnapshot.forEach((doc)=>{

const data = doc.data();
messSettings = data;

buaSalary =
Number(data.buaSalary || 600);

});

const reportPeriodId = messSettings.activeCurrencyPeriodId ||
  messSettings.lastClosedCurrencyPeriodId || null;
const currencySymbol = typeof messSettings.currency === "string"
  ? messSettings.currency
  : "৳";
const belongsToReportPeriod = (record) => reportPeriodId
  ? record.currencyPeriodId === reportPeriodId
  : !record.currencyPeriodId;
const periodDeposits = depositSnapshot.docs.filter((item)=>
  belongsToReportPeriod(item.data())
);

/* TOTALS */

const filterValue = filterReportDate.value;
const reportMonth = filterValue ? filterValue.slice(0, 7) : currentMonthKey();
const mealsArray = mealSnapshot.docs.map((mealDoc)=>({
  id: mealDoc.id,
  ...mealDoc.data()
})).filter((meal)=>meal.date?.slice(0, 7) === reportMonth);
const selectedMeals = filterValue
  ? mealsArray.filter((meal)=>meal.date === filterValue)
  : mealsArray;
const mealSummary = calculateMonthlyMealSummary(selectedMeals, reportMonth);
const totalMeals = mealSummary.mealUnits;
let totalFood = 0;
let totalFixed = 0;
const reportFixedExpenses = [];

/* EXPENSE */

expenseSnapshot.forEach((expenseDoc)=>{

const expense = expenseDoc.data();

if(
 expense.status === "void" ||
 !belongsToReportPeriod(expense) ||
 (expense.month || expense.date?.slice(0, 7)) !== reportMonth ||
 (filterValue && expense.date !== filterValue)
){
  return;
}

if(

foodCategories.includes(
expense.category
)

){

totalFood += Number(
expense.amount || 0
);

}else{

totalFixed += Number(
expense.amount || 0
);

reportFixedExpenses.push(expense);

}

});

/* SHOW SUMMARY */

reportMeals.innerText =
totalMeals.toFixed(3);

reportFood.innerText =
totalFood.toFixed(2) + ` ${currencySymbol}`;

reportFixed.innerText =
totalFixed.toFixed(2) + ` ${currencySymbol}`;

reportRate.innerText =
'Unavailable';

totalMembersCard.innerText =
String(memberSnapshot.size);

const depositCents = sumMoneyInCents(
periodDeposits.map((depositDoc)=>{
  const record = depositDoc.data();
  return Number.isSafeInteger(record.amountCents) ? record.amountCents / 100 : record.amount;
}),
periodDeposits.map((depositDoc)=>`Deposit ${depositDoc.id} amount`)
);

totalDepositsCard.innerText =
(depositCents / 100).toFixed(2) + ` ${currencySymbol}`;

const advanceByMemberId = new Map();
if(reportPeriodId){
  for(const depositDoc of periodDeposits){
    const record = depositDoc.data();
    if(typeof record.memberId !== "string") continue;
    const amountCents = Number.isSafeInteger(record.amountCents)
      ? record.amountCents
      : moneyToCents(record.amount, `Deposit ${depositDoc.id} amount`);
    const next = (advanceByMemberId.get(record.memberId) || 0) + amountCents;
    if(!Number.isSafeInteger(next)) throw new Error("Member advance exceeds the supported financial range.");
    advanceByMemberId.set(record.memberId, next);
  }
}

/* FILTER */

const searchValue =

searchReport.value
.toLowerCase();

/* MEMBERS */

let totalAdvanceCents = 0;

memberSnapshot.forEach((memberDoc)=>{

const member = memberDoc.data();
const fixedShareCents = getMemberFixedExpenseAllocationCents(
  reportFixedExpenses,
  memberDoc.id
);
const fixedShare =
  fixedShareCents === null
    ? 'Unavailable'
    : `${(fixedShareCents / 100).toFixed(2)} ${currencySymbol}`;

const memberMealSummary = mealSummary.members.find((item)=>
  item.memberId === memberDoc.id ||
  (!item.memberId &&
    item.member.toLocaleLowerCase() ===
      String(member.name || '').trim().toLocaleLowerCase())
);
const ownMeals = memberMealSummary?.ownMealUnitsMilli / 1000 || 0;
const guestMeals = memberMealSummary?.guestMealUnitsMilli / 1000 || 0;
const memberMeals = memberMealSummary?.mealUnits || 0;
const foodBill = null;

const rent =
reportPeriodId ? null : Number(member.rent || 0);

const advanceCents = reportPeriodId
  ? (advanceByMemberId.get(memberDoc.id) || 0)
  : moneyToCents(Number(member.advance || 0), `Member ${memberDoc.id} legacy advance`);
const advance = advanceCents / 100;

const previousDue =
reportPeriodId ? null : Number(member.due || 0);

const memberBuaBill =

member.cookBill === 'yes'

? buaSalary

: 0;

/* FINAL */

const finalDue = null;

totalAdvanceCents += advanceCents;

/* STATUS */

const statusValue = 'unavailable';

const status =
'<span class="badge bg-secondary">Unavailable</span>';

if(
(searchValue && !(member.name || '').toLowerCase().includes(searchValue)) ||
(filterReportStatus.value !== 'all' &&
statusValue !== filterReportStatus.value)
){
return;
}

/* RENDER */

reportTable.innerHTML += `

<tr>

<td>

<div class="d-flex align-items-center gap-2">

<div style="width:40px;height:40px;border-radius:50%;background:#008f4c;color:white;display:flex;justify-content:center;align-items:center;font-weight:bold;">

${(member.name || 'U').charAt(0)}

</div>

${member.name}

</td>

<td>
${ownMeals.toFixed(3)}
</td>

<td>
${guestMeals.toFixed(3)}
</td>

<td>
${memberMeals.toFixed(3)}
</td>

<td>

${foodBill === null ? 'Unavailable' : foodBill.toFixed(2) + ` ${currencySymbol}`}

</td>

<td>

${fixedShare}

</td>

<td>

${memberBuaBill.toFixed(2)} ${currencySymbol}

</td>

<td>

${rent === null ? 'Unavailable' : rent.toFixed(2) + ' ' + currencySymbol}

</td>

<td>

${advance.toFixed(2)} ${currencySymbol}

</td>

<td>

${previousDue === null ? 'Unavailable' : previousDue.toFixed(2) + ' ' + currencySymbol}

</td>

<td class="fw-bold text-danger">

${finalDue === null ? 'Unavailable' : finalDue.toFixed(2) + ' ৳'}

</td>

<td>

${status}

</td>

<td>

<a
href="invoice.html?member=${member.name}"
class="btn btn-sm btn-primary">

🧾 Invoice

</a>

</td>

</tr>

`;

});

totalAdvanceCard.innerText =
(totalAdvanceCents / 100).toFixed(2) + ` ${currencySymbol}`;
totalDueCard.innerText =
'Unavailable';

}

catch(error){

console.error('Unable to load monthly report:', error);
if(typeof window.showToast === 'function'){
window.showToast(error.message, 'error');
}else{
window.alert(`Unable to load monthly report: ${error.message}`);
}

}

}
/* FILTER */

searchReport.addEventListener(
'keyup',
loadReports
);

filterReportDate.addEventListener(
'change',
loadReports
);

filterReportStatus.addEventListener(
'change',
loadReports
);

/* INIT */

loadReports();