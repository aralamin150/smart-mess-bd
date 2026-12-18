import {
  collection,
  getDocs
}
from "../../firebase/tenant-data.js";

import { db }
from "../../firebase/firebase-config.js";
import {
  calculateMonthlyMealSummary,
  isValidMealDate
} from "./meal-helpers.mjs";


const historyList =
document.getElementById('historyList');
const historyDetails =
document.getElementById('historyDetails');

async function loadHistory(){

try{

const mealSnapshot =
await getDocs(
collection(db,'meals')
);

const months = [];

mealSnapshot.forEach((doc)=>{

const meal = doc.data();
// console.log(
//  'CHECK',
//  meal.member,
//  meal.month,
//  meal.total
// );
const mealMonth = isValidMealDate(meal.date)
  ? meal.date.substring(0, 7)
  : '';

if(
mealMonth &&
!months.includes(mealMonth)
){
months.push(mealMonth);
}

});

months.sort().reverse();

let html = '';

months.forEach((month)=>{

html += `
<div class="month-card"
onclick="openMonth('${month}')">

📅 ${month}

</div>
`;

});

historyList.innerHTML =
html || 'No History Found';

}catch(error){

console.error(error);

historyList.innerHTML =
'History Load Failed';

}

}

window.openMonth =
async function(month){

try{

let foodExpense = 0;
let fixedExpense = 0;
let totalMembers = 0;
let memberDeposits = {};

const memberSnapshot =
await getDocs(
collection(db,'members')
);

totalMembers =
memberSnapshot.size;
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

const mealSummary = calculateMonthlyMealSummary(
  mealSnapshot.docs.map((mealDoc)=>({
    id: mealDoc.id,
    ...mealDoc.data()
  })),
  month
);
const memberMeals = mealSummary.members;

depositSnapshot.forEach((doc)=>{
  const deposit = doc.data();
  if((deposit.month || deposit.date?.slice(0, 7)) !== month){
    return;
  }

  const member = deposit.member;
  const amount = Number(deposit.amount || 0);

  if(!memberDeposits[member]){
    memberDeposits[member] = 0;
  }

  memberDeposits[member] += amount;
});
expenseSnapshot.forEach((doc)=>{

const expense = doc.data();

if(expense.status === "void"){
  return;
}

const expenseMonth =
expense.month ||
expense.date?.substring(0,7);

if(expenseMonth !== month){
return;
}

const foodCategories = [
'Fish',
'Meat',
'Rice',
'Vegetable',
'Oil',
'Spices',
'Egg',
'Food'
];

if(
foodCategories.includes(
expense.category
)
){

foodExpense += Number(
expense.amount || 0
);

}else{

fixedExpense += Number(
expense.amount || 0
);

}

});

historyDetails.innerHTML = `
<div style="
background:#fff;
padding:20px;
margin-top:20px;
border-radius:10px;
">


<div style="
background:#fff;
padding:20px;
margin-top:20px;
border-radius:10px;
">

<button onclick="window.print()"
style="
background:#16a34a;
font-size:16px;
font-weight:bold;
padding:12px 25px;
border-radius:6px;
cursor:pointer;
margin-bottom:15px;
">
🖨️ Print Monthly Report
</button>

<h2>📅 ${month}</h2>
<p class="alert alert-warning">Meal cost is unavailable because verified consumed-food cost is not recorded.</p>
<div class="summary-grid">

<div class="summary-card">
<h4>Total Meals</h4>
<h2>${mealSummary.mealUnits.toFixed(3)}</h2>
</div>

<div class="summary-card">
<h4>Food Purchases</h4>
<h2>${foodExpense.toFixed(2)} ৳</h2>
</div>

<div class="summary-card">
<h4>Fixed Expense</h4>
<h2>${fixedExpense.toFixed(2)} ৳</h2>
</div>

<div class="summary-card">
<h4>Meal Rate</h4>
<h2>Unavailable</h2>
</div>

<div class="summary-card">
<h4>Total Members</h4>
<h2>${totalMembers}</h2>
</div>

<div class="summary-card">
<h4>Total Expense</h4>
<h2>${(foodExpense+fixedExpense).toFixed(2)} ৳</h2>
</div>

</div>

<h3>
🍽️ Total Meals:
${mealSummary.mealUnits.toFixed(3)}
</h3>
<h3>
💰 Food Purchases:
${foodExpense.toFixed(2)} ৳
</h3>

<h3>
🏠 Fixed Expense:
${fixedExpense.toFixed(2)} ৳
</h3>

<h3>
📊 Meal Rate:
Unavailable
</h3>
<h3>
👥 Total Members:
${totalMembers}
</h3>

<h3>
💰 Total Expense:
${(foodExpense + fixedExpense).toFixed(2)} ৳

</h3>

<h3 style="
margin-top:25px;
margin-bottom:15px;
">
👥 Member Wise Meals
</h3>
<table style="
width:100%;
border-collapse:collapse;
background:#fff;
border-radius:10px;
overflow:hidden;
box-shadow:0 2px 8px rgba(0,0,0,0.1);
margin-bottom:25px;
">

<thead>
<tr style="
background:#059669;
color:white;
">
<th style="padding:12px;text-align:left;">
Member Name
</th>

<th style="padding:12px;text-align:center;">
Total Meals
</th>
</tr>
</thead>

<tbody>

${memberMeals
.map((item) => `
<tr style="
border-bottom:1px solid #e5e7eb;
">

<td style="padding:12px;">
${escapeHtml(item.member)}
</td>

<td style="
padding:12px;
text-align:center;
font-weight:bold;
">
${item.mealUnits.toFixed(3)}
</td>

</tr>
`)
.join('')}

</tbody>

</table>

<h3 style="
margin-top:30px;
margin-bottom:15px;
">
💳 Member Due Report
</h3>

<table style="
width:100%;
border-collapse:collapse;
background:#fff;
border-radius:10px;
overflow:hidden;
box-shadow:0 2px 8px rgba(0,0,0,0.1);
">

<thead>
<tr style="
background:#2563eb;
color:white;
">
<th style="padding:12px;text-align:left;">Member</th>
<th style="padding:12px;text-align:center;">Meal</th>
<th style="padding:12px;text-align:right;">Meal Cost</th>
<th style="padding:12px;text-align:right;">Deposit</th>
<th style="padding:12px;text-align:right;">Due / Advance</th>
</tr>
</thead>

<tbody>

${memberMeals
.map((item) => {

const deposit =
memberDeposits[item.member] || 0;

return `
<tr style="
border-bottom:1px solid #e5e7eb;
">

<td style="padding:12px;">
${escapeHtml(item.member)}
</td>

<td style="
padding:12px;
text-align:center;
">
${item.mealUnits.toFixed(3)}
</td>

<td style="
padding:12px;
text-align:right;
">
Unavailable
</td>

<td style="
padding:12px;
text-align:right;
">
${deposit.toFixed(2)} ৳
</td>

<td style="
padding:12px;
text-align:right;
font-weight:bold;
color:gray;
">
Unavailable
</td>

</tr>
`;
})
.join('')}

</tbody>

</table>
</div>
`;

}catch(error){
 console.error(error);
 historyDetails.innerHTML =
 '<h3 style="color:red">Report Load Failed</h3>';
}

};

loadHistory();

function escapeHtml(value){
return String(value ?? '')
.replaceAll('&','&amp;')
.replaceAll('"','&quot;')
.replaceAll("'","&#39;")
.replaceAll('<','&lt;')
.replaceAll('>','&gt;');
}