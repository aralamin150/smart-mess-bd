import { db }
from '../../firebase/firebase-config.js';

import {
collection,
getDocs
}
from "../../firebase/tenant-data.js";
import {
  mealUnitsFromRecord
} from "./meal-helpers.mjs";

const mealTable =
document.getElementById(
'mealTable'
);

const totalMeal =
document.getElementById(
'totalMeal'
);

async function loadMealReport(){

mealTable.innerHTML = '';

let grandTotal = 0;

const snapshot =
await getDocs(
collection(
db,
'meals'
)
);

let mealArray = [];

snapshot.forEach((doc)=>{

mealArray.push(
{
  id: doc.id,
  ...doc.data()
}
);

});

mealArray.sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')));

mealArray.forEach((meal)=>{

let total = '—';
try{
total = mealUnitsFromRecord(meal) / 1000;
grandTotal += total;
}catch(error){
console.warn(`Meal report omitted invalid total for ${meal.id}:`, error.message);
}

mealTable.innerHTML += `

<tr>

<td>
${escapeHtml(meal.date || '-')}
</td>

<td>
${escapeHtml(meal.member || '-')}
</td>

<td>
${escapeHtml(meal.breakfast ?? 0)}
</td>

<td>
${escapeHtml(meal.lunch ?? 0)}
</td>

<td>
${escapeHtml(meal.dinner ?? 0)}
</td>

<td>
${escapeHtml(meal.guestMeals ?? meal.guestMeal ?? 0)}
</td>

<td class="fw-bold text-success">
${escapeHtml(total)}
</td>

</tr>

`;

});

totalMeal.innerText =
grandTotal;

}

loadMealReport();

function escapeHtml(value){
return String(value ?? '')
.replaceAll('&','&amp;')
.replaceAll('"','&quot;')
.replaceAll("'","&#39;")
.replaceAll('<','&lt;')
.replaceAll('>','&gt;');
}

const searchBox =
document.getElementById(
'searchMember'
);

const filterDate =
document.getElementById(
'filterDate'
);

if(searchBox){

searchBox.addEventListener(

'keyup',

()=>{

const value =

searchBox.value
.toLowerCase();

const rows =

document.querySelectorAll(
'#mealTable tr'
);

rows.forEach((row)=>{

row.style.display =

row.innerText
.toLowerCase()
.includes(value)

?

''

:

'none';

});

}

);

}

if(filterDate){

filterDate.addEventListener(

'change',

()=>{

const value =

filterDate.value;

const rows =

document.querySelectorAll(
'#mealTable tr'
);

rows.forEach((row)=>{

row.style.display =

row.innerText
.includes(value)

?

''

:

'none';

});

}

);

}