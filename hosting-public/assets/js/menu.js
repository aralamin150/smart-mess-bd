import {

db

}

from '../../firebase/firebase-config.js';

import {

collection,
addDoc,
getDocs,
deleteDoc,
doc

}

from "../../firebase/tenant-data.js";

/* ELEMENTS */

const menuForm =
document.getElementById('menuForm');

const menuTable =
document.getElementById('menuTable');

const searchMenu =
document.getElementById('searchMenu');

/* TODAY */

const todayName = new Date()
.toLocaleDateString(
'en-US',
{ weekday:'long' }
);

/* SAVE MENU */

menuForm.addEventListener(

'submit',

async(e)=>{

e.preventDefault();

/* INPUTS */

const day =
document.getElementById('menuDay').value;

const breakfast =
document.getElementById('breakfast').value;

const lunch =
document.getElementById('lunch').value;

const dinner =
document.getElementById('dinner').value;

/* VALIDATION */

if(!day){

showToast(
'Select Day',
'error'
);

return;

}

if(!breakfast){

showToast(
'Enter Breakfast Menu',
'error'
);

return;

}

if(!lunch){

showToast(
'Enter Lunch Menu',
'error'
);

return;

}

if(!dinner){

showToast(
'Enter Dinner Menu',
'error'
);

return;

}

/* DATA */

const menuData = {

day,
breakfast,
lunch,
dinner

};

try{

/* SAVE */

await addDoc(

collection(db,'menus'),

menuData

);

/* SUCCESS */

showToast(
'Menu Saved Successfully'
);

/* RESET */

menuForm.reset();

/* RELOAD */

loadMenus();

}catch(error){

console.error(error);

/* ERROR */

showToast(
'Failed To Save Menu',
'error'
);

}

});

/* LOAD MENUS */

async function loadMenus(){

try{

menuTable.innerHTML='';

/* GET */

const querySnapshot = await getDocs(

collection(db,'menus')

);

let menuArray = [];

/* ARRAY */

querySnapshot.forEach((menuDoc)=>{

menuArray.push({

id:menuDoc.id,

...menuDoc.data()

});

});

/* DAY ORDER */

const dayOrder = [

'Saturday',
'Sunday',
'Monday',
'Tuesday',
'Wednesday',
'Thursday',
'Friday'

];

/* SORT */

menuArray.sort((a,b)=>

dayOrder.indexOf(a.day) -
dayOrder.indexOf(b.day)

);

/* SEARCH */

const searchValue =

searchMenu
?

searchMenu.value.toLowerCase()

:

'';

/* LOOP */

menuArray.forEach((menu)=>{

/* FILTER */

if(

searchValue &&

!menu.day
.toLowerCase()
.includes(searchValue)

){

return;

}

/* TODAY */

const todayBadge =

menu.day === todayName

?

'<span class="badge bg-success">Today</span>'

:

'';

/* RENDER */

menuTable.innerHTML += `

<tr>

<td>

${menu.day}

<br>

${todayBadge}

</td>

<td>

🍳 ${menu.breakfast}

</td>

<td>

🍛 ${menu.lunch}

</td>

<td>

🍽️ ${menu.dinner}

</td>

<td>

<button
class="btn btn-danger btn-sm"
onclick="deleteMenu('${menu.id}')">

Delete

</button>

</td>

</tr>

`;

});

}catch(error){

console.error(error);

showToast(
'Failed To Load Menus',
'error'
);

}

}

/* SEARCH */

if(searchMenu){

searchMenu.addEventListener(
'keyup',
loadMenus
);

}

/* DELETE */

window.deleteMenu = async(id)=>{

const confirmDelete = confirm(
'Delete this menu?'
);

if(confirmDelete){

try{

await deleteDoc(

doc(db,'menus',id)

);

showToast(
'Menu Deleted Successfully'
);

loadMenus();

}catch(error){

console.error(error);

showToast(
'Failed To Delete Menu',
'error'
);

}

}

}

/* INIT */

loadMenus();